import {
  isSTTRequest,
  type STTCommandResult,
  type STTRequest,
} from '@root/core/STT/protocol'
import {
  STT_DOWNLOAD_SNAPSHOT,
  type STTDownloadSnapshot,
} from '@root/shared/STT'

const OFFSCREEN_URL = 'stt-download.html'
const PICKER_URL = 'stt-dir-picker.html'

let sessionAccess: Promise<void> | null = null

function allowSessionForContentScripts() {
  sessionAccess ??= chrome.storage.session
    .setAccessLevel({
      accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS',
    })
    .then(() => undefined)
  return sessionAccess
}

async function ensureOffscreen() {
  const url = chrome.runtime.getURL(OFFSCREEN_URL)
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  })
  if (existing.length > 0) return
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ['BLOBS'],
      justification: 'Stream ASR model files into extension storage',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!message.includes('single offscreen')) throw error
  }
}

// Use a normal tab: Chrome's file permission prompt anchors to the omnibox,
// and popup windows without one can crash the browser when it shows.
async function openDirPicker(mode: 'pick' | 'grant', from: chrome.tabs.Tab) {
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`${PICKER_URL}?mode=${mode}`),
    active: true,
    windowId: from.windowId,
    index: from.index + 1,
    openerTabId: from.id,
  })
}

async function forward(msg: STTRequest): Promise<STTCommandResult> {
  await ensureOffscreen()
  const type =
    msg.type === 'start'
      ? 'run-start'
      : msg.type === 'stop'
        ? 'run-stop'
        : 'run-inspect'
  const job = 'job' in msg ? msg.job : undefined
  const result = await chrome.runtime.sendMessage({
    scope: msg.scope,
    type,
    ...(job ? { job } : {}),
  })
  if (result && typeof result === 'object' && 'ok' in result) {
    return result as STTCommandResult
  }
  return { ok: true }
}

async function readSnapshot(): Promise<STTCommandResult> {
  const data = await chrome.storage.session.get(STT_DOWNLOAD_SNAPSHOT)
  return {
    ok: true,
    snapshot: data[STT_DOWNLOAD_SNAPSHOT] as STTDownloadSnapshot | undefined,
  }
}

async function writeSnapshot(
  snapshot: STTDownloadSnapshot,
): Promise<STTCommandResult> {
  await chrome.storage.session.set({ [STT_DOWNLOAD_SNAPSHOT]: snapshot })
  return { ok: true }
}

function onMessage(
  msg: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (result: STTCommandResult) => void,
) {
  if (!isSTTRequest(msg) || msg.type.startsWith('run-')) return
  void allowSessionForContentScripts()
    .then(async () => {
      if (msg.type === 'snapshot-read') return readSnapshot()
      if (msg.type === 'snapshot-write') return writeSnapshot(msg.snapshot)
      if (!sender.tab) return { ok: false as const, error: 'NO_TAB' }
      return route(msg, sender.tab)
    })
    .then((result) => sendResponse(result))
    .catch((error: unknown) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : 'STT_FAILED',
      })
    })
  return true
}

async function route(
  msg: STTRequest,
  from: chrome.tabs.Tab,
): Promise<STTCommandResult> {
  if (msg.type === 'pick-dir' || msg.type === 'grant-dir') {
    await openDirPicker(msg.type === 'pick-dir' ? 'pick' : 'grant', from)
    return { ok: true }
  }
  return forward(msg)
}

void allowSessionForContentScripts()
chrome.runtime.onMessage.addListener(onMessage)
