import { STTLocalEngineSavePosition, type STTModelJob } from '@root/shared/STT'
import { loadModelDirHandle } from './dirHandleDb'

const CACHE_NAME = 'dm-stt-models'

export type ModelFileStore = {
  /** Byte size already stored, or -1 when missing. */
  storedSize(path: string): Promise<number>
  write(path: string, stream: ReadableStream<Uint8Array>): Promise<void>
  /** Record a finished file. Cache mode keeps this beside the body. */
  commit(path: string, size: number): Promise<void>
  drop(path: string): Promise<void>
}

function cacheUrls(job: STTModelJob, path: string) {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const base = `https://stt.local/${job.engine}/${job.platform}/${encoded}`
  return {
    file: new Request(`${base}/file`),
    meta: new Request(`${base}/meta`),
  }
}

function createCacheStore(job: STTModelJob): ModelFileStore {
  const open = () => caches.open(CACHE_NAME)
  return {
    async storedSize(path) {
      const cache = await open()
      const meta = await cache.match(cacheUrls(job, path).meta)
      if (!meta) return -1
      const size = Number(await meta.text())
      return Number.isFinite(size) ? size : -1
    },
    async write(path, stream) {
      const cache = await open()
      await cache.put(cacheUrls(job, path).file, new Response(stream))
    },
    async commit(path, size) {
      const cache = await open()
      await cache.put(cacheUrls(job, path).meta, new Response(String(size)))
    },
    async drop(path) {
      const cache = await open()
      const urls = cacheUrls(job, path)
      await cache.delete(urls.file)
      await cache.delete(urls.meta)
    },
  }
}

async function walkToFile(
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
) {
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop()
  if (!name) throw new Error(`Bad path ${path}`)
  let folder = root
  for (const part of parts) {
    folder = await folder.getDirectoryHandle(part, { create })
  }
  return { folder, name }
}

function createFsStore(root: FileSystemDirectoryHandle): ModelFileStore {
  return {
    async storedSize(path) {
      try {
        const { folder, name } = await walkToFile(root, path, false)
        const handle = await folder.getFileHandle(name)
        const file = await handle.getFile()
        return file.size
      } catch {
        return -1
      }
    },
    async write(path, stream) {
      const { folder, name } = await walkToFile(root, path, true)
      const handle = await folder.getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      try {
        await stream.pipeTo(writable)
      } catch (error) {
        try {
          await writable.abort()
        } catch {
          // already closed
        }
        await this.drop(path)
        throw error
      }
    },
    async commit(path, size) {
      const stored = await this.storedSize(path)
      if (stored !== size) throw new Error(`SIZE_MISMATCH ${path}`)
    },
    async drop(path) {
      try {
        const { folder, name } = await walkToFile(root, path, false)
        await folder.removeEntry(name)
      } catch {
        // already missing
      }
    },
  }
}

export async function openModelStore(job: STTModelJob) {
  if (job.position === STTLocalEngineSavePosition.cache) {
    return createCacheStore(job)
  }
  const handle = await loadModelDirHandle()
  if (!handle) throw new Error('NO_DIR')
  const permission = await (
    handle as FileSystemDirectoryHandle & {
      queryPermission(descriptor: {
        mode: 'readwrite'
      }): Promise<PermissionState>
    }
  ).queryPermission({ mode: 'readwrite' })
  if (permission !== 'granted') throw new Error('NO_DIR_PERMISSION')
  return createFsStore(handle)
}
