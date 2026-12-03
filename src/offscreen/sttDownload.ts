import { downloadModel, inspectModel } from '@root/core/STT/downloadModel'
import {
  readDownloadSnapshot,
  writeDownloadSnapshot,
} from '@root/core/STT/downloadSnapshot'
import { isSTTRequest, type STTRequest } from '@root/core/STT/protocol'
import { sttJobKey, type STTModelJob } from '@root/shared/STT'
import './sttASR'

let abort: AbortController | null = null
let runningKey = ''
let epoch = 0

async function recoverInterrupted() {
  const current = await readDownloadSnapshot()
  if (current?.phase !== 'running') return
  await writeDownloadSnapshot({
    ...current,
    phase: 'aborted',
    error: 'INTERRUPTED',
  })
}

async function runStart(job: STTModelJob) {
  const key = sttJobKey(job)
  if (abort && runningKey === key) return
  const token = ++epoch
  const isCurrent = () => token === epoch
  abort?.abort()
  const controller = new AbortController()
  abort = controller
  runningKey = key
  try {
    await downloadModel(job, controller.signal, isCurrent)
    if (controller.signal.aborted && isCurrent())
      await inspectModel(job, isCurrent)
  } finally {
    if (abort === controller) {
      abort = null
      runningKey = ''
    }
  }
}

function onMessage(
  msg: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (result: { ok: true } | { ok: false; error: string }) => void,
) {
  if (!isSTTRequest(msg) || !msg.type.startsWith('run-')) return
  void handle(msg)
    .then(() => sendResponse({ ok: true }))
    .catch((error: unknown) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : 'STT_FAILED',
      })
    })
  return true
}

async function handle(msg: STTRequest) {
  switch (msg.type) {
    case 'run-start':
      void runStart(msg.job)
      return
    case 'run-stop':
      abort?.abort()
      return
    case 'run-inspect': {
      // Inspecting is triggered by just opening a menu; it must never cancel a download.
      if (abort) return
      const token = ++epoch
      await inspectModel(msg.job, () => token === epoch)
      return
    }
  }
}

// A pthread worker that still loads this bundle has no `chrome`.
if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
  void recoverInterrupted()
  chrome.runtime.onMessage.addListener(onMessage)
}
