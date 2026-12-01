import {
  sttJobKey,
  type STTDownloadSnapshot,
  type STTFileProgress,
  type STTModelJob,
} from '@root/shared/STT'
import { readDownloadSnapshot, writeDownloadSnapshot } from './downloadSnapshot'
import { openModelStore } from './modelStore'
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
    const files = await listModelFiles(job)
    const store = await openModelStore(job)
    const rows: STTFileProgress[] = []
    let doneCount = 0
    for (const file of files) {
      const stored = await store.storedSize(file.path)
      const done = stored === file.size
      if (done) doneCount += 1
      rows.push({
        path: file.path,
        received: done ? file.size : 0,
        total: file.size,
        status: done ? 'done' : 'pending',
      })
    }
    if (!isCurrent()) return
    const allDone = rows.length > 0 && doneCount === rows.length
    await writeDownloadSnapshot({
      key,
      phase: allDone ? 'done' : 'idle',
      files: doneCount > 0 ? rows : [],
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
    snapshot = {
      key,
      phase: 'running',
      files: files.map((file) => ({
        path: file.path,
        received: 0,
        total: file.size,
        status: 'pending',
      })),
    }
    await publish(true)

    for (const file of files) {
      if (signal.aborted) break
      const stored = await store.storedSize(file.path)
      if (stored === file.size) {
        patch(file.path, { received: file.size, status: 'done' })
        await publish(true)
        continue
      }
      patch(file.path, { received: 0, status: 'downloading' })
      await publish(true)
      const received = await writeFile(job, store, file, signal, (loaded) => {
        patch(file.path, { received: loaded, status: 'downloading' })
        publish()
      })
      if (file.size > 0 && received !== file.size) {
        await store.drop(file.path)
        throw new Error(`SIZE_MISMATCH ${file.path}`)
      }
      await store.commit(file.path, received)
      patch(file.path, { received, status: 'done' })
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
  const res = await fetch(fileDownloadUrl(job, file.path), { signal })
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} ${file.path}`)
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
  await store.write(file.path, stream)
  return received
}
