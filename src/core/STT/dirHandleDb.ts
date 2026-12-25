const DB_NAME = 'dmMiniPlayer-stt'
const STORE = 'handles'
const DIR_KEY = 'model-dir'

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function requestToPromise<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** FileSystemDirectoryHandle is not JSON, so it cannot live in chrome.storage. */
export async function saveModelDirHandle(handle: FileSystemDirectoryHandle) {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    await requestToPromise(tx.objectStore(STORE).put(handle, DIR_KEY))
  } finally {
    db.close()
  }
}

export async function loadModelDirHandle() {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readonly')
    const handle = await requestToPromise(tx.objectStore(STORE).get(DIR_KEY))
    return (handle as FileSystemDirectoryHandle | undefined) ?? null
  } finally {
    db.close()
  }
}
