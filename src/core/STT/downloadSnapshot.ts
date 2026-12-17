import {
  STT_DOWNLOAD_SNAPSHOT,
  type STTDownloadSnapshot,
} from '@root/shared/STT'
import { STT_MSG_SCOPE, type STTCommandResult } from './protocol'

/**
 * Offscreen documents expose chrome.runtime but not chrome.storage.
 * Read and write session storage in the service worker when it is missing.
 */
function sessionArea() {
  return chrome.storage?.session
}

export async function readDownloadSnapshot() {
  const session = sessionArea()
  if (session) {
    const data = await session.get(STT_DOWNLOAD_SNAPSHOT)
    return data[STT_DOWNLOAD_SNAPSHOT] as STTDownloadSnapshot | undefined
  }
  const res = (await chrome.runtime.sendMessage({
    scope: STT_MSG_SCOPE,
    type: 'snapshot-read',
  })) as STTCommandResult
  return res?.ok ? res.snapshot : undefined
}

export async function writeDownloadSnapshot(snapshot: STTDownloadSnapshot) {
  const session = sessionArea()
  if (session) {
    await session.set({ [STT_DOWNLOAD_SNAPSHOT]: snapshot })
    return
  }
  await chrome.runtime.sendMessage({
    scope: STT_MSG_SCOPE,
    type: 'snapshot-write',
    snapshot,
  })
}
