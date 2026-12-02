import type { SubtitleRow } from '@root/core/SubtitleManager/types'
import type { STTModelLocation } from '@root/shared/STT'

export const ASR_MSG_SCOPE = 'stt-asr'

/** Runtime messages are JSON-serialized, so audio crosses in base64 slices. */
export const ASR_AUDIO_SLICE_BYTES = 2 * 1024 * 1024

export type ASRProgress =
  | { stage: 'decoding' }
  | { stage: 'loadingModel'; file: string }
  | { stage: 'transcribing'; done: number; total: number }
  | { stage: 'aligning'; done: number; total: number }

export type ASREvent =
  | { kind: 'progress'; progress: ASRProgress }
  /**
   * Rows for one audio chunk. A later event for the same chunk and language replaces them.
   * `language` is set when that pass forced a language.
   */
  | { kind: 'chunkRows'; chunk: number; language?: string; rows: SubtitleRow[] }
  | { kind: 'done'; warning?: string }
  | { kind: 'error'; error: string }

type Scoped<T> = T & { scope: typeof ASR_MSG_SCOPE; taskId: string }

/** Sent by the content script to the background. */
export type ASRTabRequest = Scoped<
  | { type: 'begin'; location: STTModelLocation; language?: string[] }
  | { type: 'audio'; index: number; data: string }
  | { type: 'start' }
  | { type: 'cancel' }
>

/** Relayed by the background to the offscreen document. */
export type ASRRelayRequest = Scoped<
  | {
      type: 'run-begin'
      tabId: number
      location: STTModelLocation
      language?: string[]
    }
  | { type: 'run-audio'; index: number; data: string }
  | { type: 'run-start' }
  | { type: 'run-cancel' }
>

/** Sent by the offscreen document, forwarded to the tab by the background. */
export type ASREventMessage = Scoped<{
  type: 'event'
  tabId?: number
  event: ASREvent
}>

export type ASRMessage = ASRTabRequest | ASRRelayRequest | ASREventMessage

export function isASRMessage(msg: unknown): msg is ASRMessage {
  return (
    !!msg &&
    typeof msg === 'object' &&
    (msg as ASRMessage).scope === ASR_MSG_SCOPE &&
    typeof (msg as ASRMessage).type === 'string'
  )
}

const BASE64_CHUNK = 0x8000

export function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK))
  }
  return btoa(binary)
}

export function base64ToBytes(data: string) {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
