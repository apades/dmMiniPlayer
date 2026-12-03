import {
  isASRMessage,
  type ASRMessage,
  type ASRRelayRequest,
  type ASRTabRequest,
} from '@root/core/ASR/protocol'
import type { STTCommandResult } from '@root/core/STT/protocol'
import { ensureOffscreen } from './offscreen'

function isRelay(msg: ASRMessage): msg is ASRRelayRequest {
  return msg.type.startsWith('run-')
}

function toRelay(msg: ASRTabRequest, tabId: number): ASRRelayRequest {
  const base = { scope: msg.scope, taskId: msg.taskId }
  switch (msg.type) {
    case 'begin':
      return {
        ...base,
        type: 'run-begin',
        tabId,
        location: msg.location,
        language: msg.language,
      }
    case 'audio':
      return { ...base, type: 'run-audio', index: msg.index, data: msg.data }
    case 'start':
      return { ...base, type: 'run-start' }
    case 'cancel':
      return { ...base, type: 'run-cancel' }
  }
}

async function relay(
  msg: ASRTabRequest,
  tabId: number,
): Promise<STTCommandResult> {
  await ensureOffscreen()
  const result = await chrome.runtime.sendMessage(toRelay(msg, tabId))
  if (result && typeof result === 'object' && 'ok' in result) {
    return result as STTCommandResult
  }
  return { ok: true }
}

function onMessage(
  msg: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (result: STTCommandResult) => void,
) {
  if (!isASRMessage(msg) || isRelay(msg)) return

  if (msg.type === 'event') {
    // Events come from the offscreen document and go to the tab's top frame only.
    if (sender.tab || msg.tabId === undefined) return
    const { tabId, ...forward } = msg
    void chrome.tabs
      .sendMessage(tabId, forward, { frameId: 0 })
      .catch(() => undefined)
    return
  }

  const tabId = sender.tab?.id
  if (tabId === undefined) return
  void relay(msg, tabId)
    .then(sendResponse)
    .catch((error: unknown) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : 'ASR_FAILED',
      })
    })
  return true
}

chrome.runtime.onMessage.addListener(onMessage)
