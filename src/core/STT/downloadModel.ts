import {
  isFileReady,
  STTLocalEngineSavePosition,
  sttJobKey,
  sttModelFiles,
  type STTDownloadSnapshot,
  type STTFileProgress,
  type STTModelJob,
} from '@root/shared/STT'
import { readDownloadSnapshot, writeDownloadSnapshot } from './downloadSnapshot'
import { openModelStore, pruneCacheStore } from './modelStore'
import { fileDownloadUrl, listModelFiles, type RepoFile } from './repoFiles'

const PUBLISH_INTERVAL = 200

function isAbort(error: unknown) {
  return error instanceof Error && error.name === 'AbortError'
}

function errorText(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  return 'DOWNLOAD_FAILED'
}

export async function inspectModel(
  job: STTModelJob,
  isCurrent: () => boolean = () => true,
) {
  const key = sttJobKey(job)
  const current = await readDownloadSnapshot()
  if (current?.key === key && current.phase === 'running') return

  try {
    const store = await openModelStore(job)
    // Files live in <folder>/<model>/…, including ones saved before subfolders.
    await store.adoptLayout?.(sttModelFiles(job.engine))
    const listed = await listModelFiles(job).catch(() => null)
    const files =
      listed ?? sttModelFiles(job.engine).map((file) => ({ ...file, size: 0 }))
    const rows: STTFileProgress[] = []
    let doneCount = 0
    for (const file of files) {
      const stored = await store.storedSize(file.storePath)
      const done = isFileReady(stored, file.size)
      if (done) doneCount += 1
      rows.push({
        path: file.storePath,
        received: done ? stored : 0,
        total: file.size > 0 ? file.size : stored,
        status: done ? 'done' : 'pending',
      })
    }
    if (!isCurrent()) return
    const allDone = rows.length > 0 && doneCount === rows.length
    await writeDownloadSnapshot({
      key,
      phase: allDone ? 'done' : 'idle',
      files: rows,
    })
  } catch (error) {
    if (!isCurrent()) return
    await writeDownloadSnapshot({
      key,
      phase: 'error',
      files: [],
      error: errorText(error),
    })
  }
}

export async function downloadModel(
  job: STTModelJob,
  signal: AbortSignal,
  isCurrent: () => boolean = () => true,
) {
  const key = sttJobKey(job)
  let snapshot: STTDownloadSnapshot = {
    key,
    phase: 'running',
    files: [],
  }
  let timer = 0
  const publish = (force = false) => {
    if (!isCurrent()) return
    if (force) {
      if (timer) window.clearTimeout(timer)
      timer = 0
      return writeDownloadSnapshot(snapshot)
    }
    if (timer) return
    timer = window.setTimeout(() => {
      timer = 0
      if (!isCurrent()) return
      void writeDownloadSnapshot(snapshot)
    }, PUBLISH_INTERVAL)
  }
  const patch = (path: string, next: Partial<STTFileProgress>) => {
    snapshot = {
      ...snapshot,
      files: snapshot.files.map((file) =>
        file.path === path ? { ...file, ...next } : file,
      ),
    }
  }

  try {
    await publish(true)
    const files = await listModelFiles(job)
    const store = await openModelStore(job)
    await store.adoptLayout?.(sttModelFiles(job.engine))
    if (job.position === STTLocalEngineSavePosition.cache)
      await pruneCacheStore()
    snapshot = {
      key,
      phase: 'running',
      files: files.map((file) => ({
        path: file.storePath,
        received: 0,
        total: file.size,
        status: 'pending',
      })),
    }
    await publish(true)

    for (const file of files) {
      if (signal.aborted) break
      const path = file.storePath
      const stored = await store.storedSize(path)
      if (isFileReady(stored, file.size)) {
        patch(path, {
          received: file.size > 0 ? file.size : stored,
          status: 'done',
        })
        await publish(true)
        continue
      }
      patch(path, { received: 0, status: 'downloading' })
      await publish(true)
      const received = await writeFile(job, store, file, signal, (loaded) => {
        patch(path, { received: loaded, status: 'downloading' })
        publish()
      })
      if (file.size > 0 && received !== file.size) {
        await store.drop(path)
        throw new Error(`SIZE_MISMATCH ${path}`)
      }
      await store.commit(path, received)
      patch(path, { received, status: 'done' })
      await publish(true)
    }

    if (signal.aborted) {
      snapshot = { ...snapshot, phase: 'aborted' }
      await publish(true)
      return
    }
    snapshot = { ...snapshot, phase: 'done' }
    await publish(true)
  } catch (error) {
    if (signal.aborted || isAbort(error)) {
      snapshot = { ...snapshot, phase: 'aborted' }
      await publish(true)
      return
    }
    snapshot = {
      ...snapshot,
      phase: 'error',
      error: errorText(error),
      files: snapshot.files.map((file) =>
        file.status === 'downloading' ? { ...file, status: 'error' } : file,
      ),
    }
    await publish(true)
  } finally {
    if (timer) window.clearTimeout(timer)
    timer = 0
  }
}

async function writeFile(
  job: STTModelJob,
  store: Awaited<ReturnType<typeof openModelStore>>,
  file: RepoFile,
  signal: AbortSignal,
  onProgress: (received: number) => void,
) {
  const res = await fetch(fileDownloadUrl(job, file), { signal })
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} ${file.repoPath}`)
  }
  let received = 0
  const stream = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength
        onProgress(received)
        controller.enqueue(chunk)
      },
    }),
  )
  await store.write(file.storePath, stream)
  return received
}
