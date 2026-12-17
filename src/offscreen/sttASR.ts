import { decodeToMono16k, splitAudio } from '@root/core/ASR/audio'
import { Qwen3ForcedAligner } from '@root/core/ASR/forcedAligner'
import {
  ASR_MSG_SCOPE,
  base64ToBytes,
  isASRMessage,
  type ASREvent,
  type ASRRelayRequest,
} from '@root/core/ASR/protocol'
import { resolveAsrLanguages, type AsrLanguage } from '@root/core/ASR/language'
import { Qwen3AsrModel } from '@root/core/ASR/qwen3Asr'
import {
  buildRows,
  estimateWordTimes,
  splitAlignWords,
} from '@root/core/ASR/text'
import type { STTCommandResult } from '@root/core/STT/protocol'
import { openModelStore } from '@root/core/STT/modelStore'
import type { STTModelLocation } from '@root/shared/STT'
import { tryCatch } from '@root/utils'

type Task = {
  tabId: number
  location: STTModelLocation
  language?: string[]
  slices: Uint8Array[]
  abort: AbortController
}

/** Models take GBs of memory, so only one transcription runs at a time. */
let active: { taskId: string; task: Task } | null = null

function emit(taskId: string, tabId: number, event: ASREvent) {
  void chrome.runtime
    .sendMessage({ scope: ASR_MSG_SCOPE, type: 'event', taskId, tabId, event })
    .catch(() => undefined)
}

function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
}

function joinSlices(slices: Uint8Array[]) {
  const total = slices.reduce((sum, s) => sum + s.byteLength, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const slice of slices) {
    out.set(slice, offset)
    offset += slice.byteLength
  }
  return out.buffer
}

async function runTask(taskId: string, task: Task) {
  const { tabId, location, abort } = task
  const signal = abort.signal
  const send = (event: ASREvent) => {
    if (!signal.aborted) emit(taskId, tabId, event)
  }

  send({ kind: 'progress', progress: { stage: 'decoding' } })
  const samples = await decodeToMono16k(joinSlices(task.slices))
  task.slices.length = 0
  const chunks = splitAudio(samples)
  throwIfAborted(signal)

  const store = await openModelStore(location)
  const onLoading = (file: string) =>
    send({ kind: 'progress', progress: { stage: 'loadingModel', file } })

  const asr = await Qwen3AsrModel.load(store, location.engine, onLoading)
  const forced = resolveAsrLanguages(task.language)
  // One audio, so each selected language is its own forced pass. None means auto-detect.
  const passLanguages: (AsrLanguage | undefined)[] = forced.length
    ? forced
    : [undefined]
  const texts = new Map<string, string[]>()
  const total = chunks.length * passLanguages.length
  try {
    let done = 0
    for (const language of passLanguages) {
      const key = language ?? ''
      const list: string[] = []
      texts.set(key, list)
      for (let i = 0; i < chunks.length; i++) {
        throwIfAborted(signal)
        const chunk = chunks[i]
        const { text } = await asr.transcribe(chunk.samples, {
          language,
          signal,
        })
        list[i] = text
        if (text) {
          const words = estimateWordTimes(
            splitAlignWords(text),
            chunk.offset,
            chunk.offset + chunk.duration,
          )
          send({
            kind: 'chunkRows',
            chunk: i,
            language,
            rows: buildRows(text, words, `asr-${key || 'auto'}-${i}`),
          })
        }
        done += 1
        send({
          kind: 'progress',
          progress: { stage: 'transcribing', done, total },
        })
      }
    }
  } finally {
    await asr.release()
  }

  // Estimated timings are already on screen; alignment only refines them.
  let aligner: Qwen3ForcedAligner
  try {
    aligner = await Qwen3ForcedAligner.load(store, asr.tokenizer, onLoading)
  } catch (error) {
    send({
      kind: 'done',
      warning: error instanceof Error ? error.message : 'ALIGNER_FAILED',
    })
    return
  }
  try {
    let done = 0
    for (const language of passLanguages) {
      const list = texts.get(language ?? '') ?? []
      for (let i = 0; i < chunks.length; i++) {
        throwIfAborted(signal)
        const chunk = chunks[i]
        const text = list[i]
        if (text) {
          const end = chunk.offset + chunk.duration
          const words = (await aligner.align(chunk.samples, text)).map((w) => ({
            text: w.text,
            start: Math.min(chunk.offset + w.start, end),
            end: Math.min(chunk.offset + w.end, end),
          }))
          send({
            kind: 'chunkRows',
            chunk: i,
            language,
            rows: buildRows(text, words, `asr-${language ?? 'auto'}-${i}`),
          })
        }
        done += 1
        send({
          kind: 'progress',
          progress: { stage: 'aligning', done, total },
        })
      }
    }
  } finally {
    await aligner.release()
  }
  send({ kind: 'done' })
}

function start(taskId: string) {
  if (active?.taskId !== taskId) throw new Error('ASR_TASK_MISSING')
  const { task } = active
  void runTask(taskId, task)
    .catch((error: unknown) => {
      if (task.abort.signal.aborted) return
      emit(taskId, task.tabId, {
        kind: 'error',
        error: error instanceof Error ? error.message : 'ASR_FAILED',
      })
    })
    .finally(() => {
      if (active?.taskId === taskId) active = null
    })
}

function handle(msg: ASRRelayRequest) {
  switch (msg.type) {
    case 'run-begin': {
      active?.task.abort.abort()
      active = {
        taskId: msg.taskId,
        task: {
          tabId: msg.tabId,
          location: msg.location,
          language: msg.language,
          slices: [],
          abort: new AbortController(),
        },
      }
      return
    }
    case 'run-audio': {
      if (active?.taskId !== msg.taskId) throw new Error('ASR_TASK_MISSING')
      active.task.slices[msg.index] = base64ToBytes(msg.data)
      return
    }
    case 'run-start':
      start(msg.taskId)
      return
    case 'run-cancel': {
      if (active?.taskId !== msg.taskId) return
      active.task.abort.abort()
      active = null
      return
    }
  }
}

function onMessage(
  msg: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (result: STTCommandResult) => void,
) {
  if (!isASRMessage(msg) || !msg.type.startsWith('run-')) return
  try {
    handle(msg as ASRRelayRequest)
    sendResponse({ ok: true })
  } catch (error) {
    sendResponse({
      ok: false,
      error: error instanceof Error ? error.message : 'ASR_FAILED',
    })
  }
}

tryCatch(() => chrome.runtime.onMessage.addListener(onMessage))
