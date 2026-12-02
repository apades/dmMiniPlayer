import {
  STTEngine,
  STTLocalEngineSavePosition,
  sttModelFiles,
  type STTModelFile,
  type STTModelLocation,
} from '@root/shared/STT'
import { loadModelDirHandle } from './dirHandleDb'

const CACHE_NAME = 'dm-stt-models'

export type ModelFileStore = {
  /** Byte size already stored, or -1 when missing. */
  storedSize(path: string): Promise<number>
  write(path: string, stream: ReadableStream<Uint8Array>): Promise<void>
  /** Record a finished file. Cache mode keeps this beside the body. */
  commit(path: string, size: number): Promise<void>
  drop(path: string): Promise<void>
  read(path: string): Promise<Uint8Array>
  /** Move files left at the folder root into each model's subdirectory. */
  adoptLayout?(files: STTModelFile[]): Promise<void>
}

const WASM_PAGE = 65536
const MAX_WASM_PAGES = 65536
/** Blob.arrayBuffer() rejects at 2GiB. Each slice stays under that. */
const READ_CHUNK = 512 * 1024 * 1024
const TWO_GIB = 0x80000000

/**
 * Files at or above 2GiB cannot become one ArrayBuffer. Allocate a wasm memory
 * (up to 4GiB) and fill it from slices so ORT can still subarray the weights.
 */
function allocateBytes(size: number) {
  try {
    return new Uint8Array(size)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
  const pages = Math.ceil(size / WASM_PAGE)
  if (pages > MAX_WASM_PAGES) throw new Error(`MODEL_FILE_TOO_LARGE ${size}`)
  try {
    const memory = new WebAssembly.Memory({ initial: pages, maximum: pages })
    return new Uint8Array(memory.buffer, 0, size)
  } catch (error) {
    if (error instanceof RangeError) throw new Error(`MODEL_FILE_TOO_LARGE ${size}`)
    throw error
  }
}

async function readBlob(blob: Blob) {
  const size = blob.size
  if (size < TWO_GIB) {
    try {
      return new Uint8Array(await blob.arrayBuffer())
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }
  const bytes = allocateBytes(size)
  for (let offset = 0; offset < size; offset += READ_CHUNK) {
    const end = Math.min(size, offset + READ_CHUNK)
    bytes.set(
      new Uint8Array(await blob.slice(offset, end).arrayBuffer()),
      offset,
    )
  }
  return bytes
}

function cacheUrls(path: string) {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const base = `https://stt.local/${encoded}`
  return {
    file: new Request(`${base}/file`),
    meta: new Request(`${base}/meta`),
  }
}

/** Drop cached files that no engine uses any more, e.g. older layouts or removed variants. */
export async function pruneCacheStore() {
  const keep = new Set<string>()
  for (const engine of Object.values(STTEngine)) {
    for (const file of sttModelFiles(engine)) {
      const urls = cacheUrls(file.storePath)
      keep.add(urls.file.url)
      keep.add(urls.meta.url)
    }
  }
  const cache = await caches.open(CACHE_NAME)
  for (const request of await cache.keys()) {
    if (!keep.has(request.url)) await cache.delete(request)
  }
}

function createCacheStore(): ModelFileStore {
  const open = () => caches.open(CACHE_NAME)
  return {
    async storedSize(path) {
      const cache = await open()
      const meta = await cache.match(cacheUrls(path).meta)
      if (!meta) return -1
      const size = Number(await meta.text())
      return Number.isFinite(size) ? size : -1
    },
    async write(path, stream) {
      const cache = await open()
      await cache.put(cacheUrls(path).file, new Response(stream))
    },
    async commit(path, size) {
      const cache = await open()
      await cache.put(cacheUrls(path).meta, new Response(String(size)))
    },
    async drop(path) {
      const cache = await open()
      const urls = cacheUrls(path)
      await cache.delete(urls.file)
      await cache.delete(urls.meta)
    },
    async read(path) {
      const cache = await open()
      const res = await cache.match(cacheUrls(path).file)
      if (!res) throw new Error(`MODEL_FILE_MISSING ${path}`)
      return readBlob(await res.blob())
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

async function getFsFile(root: FileSystemDirectoryHandle, path: string) {
  const { folder, name } = await walkToFile(root, path, false)
  const handle = await folder.getFileHandle(name)
  return handle.getFile()
}

type MovableFile = FileSystemFileHandle & {
  move(dir: FileSystemDirectoryHandle, name?: string): Promise<void>
}

function createFsStore(root: FileSystemDirectoryHandle): ModelFileStore {
  return {
    async adoptLayout(files) {
      for (const file of files) {
        const slash = file.storePath.lastIndexOf('/')
        if (slash <= 0) continue
        try {
          await getFsFile(root, file.storePath)
          continue
        } catch {
          // Not in the model subdirectory yet; try the folder root.
        }
        const flatName = file.storePath.slice(slash + 1)
        let handle: FileSystemFileHandle
        try {
          handle = await root.getFileHandle(flatName)
        } catch {
          continue
        }
        const movable = handle as MovableFile
        if (typeof movable.move !== 'function') return
        const { folder, name } = await walkToFile(root, file.storePath, true)
        try {
          await movable.move(folder, name)
        } catch {
          // Leave the root file in place; the size check will see it is missing.
        }
      }
    },
    async storedSize(path) {
      try {
        return (await getFsFile(root, path)).size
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
    async read(path) {
      let file: File
      try {
        file = await getFsFile(root, path)
      } catch {
        throw new Error(`MODEL_FILE_MISSING ${path}`)
      }
      return readBlob(file)
    },
  }
}

export async function openModelStore(location: STTModelLocation) {
  if (location.position === STTLocalEngineSavePosition.cache) {
    return createCacheStore()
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
