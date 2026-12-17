import type SubtitleManager from '@root/core/SubtitleManager'
import type {
  SubtitleItem,
  SubtitleRow,
} from '@root/core/SubtitleManager/types'
import type { STTCommandResult } from '@root/core/STT/protocol'
import type { STTModelLocation } from '@root/shared/STT'
import { makeObservable, observable, runInAction } from 'mobx'
import { v4 as uuid } from 'uuid'
import {
  ASR_AUDIO_SLICE_BYTES,
  ASR_MSG_SCOPE,
  bytesToBase64,
  isASRMessage,
  type ASREvent,
  type ASRProgress,
  type ASRTabRequest,
} from './protocol'

export type ASRTaskState =
  | { status: 'idle' }
  | { status: 'downloadingAudio'; percent: number }
  | { status: 'uploadingAudio'; percent: number }
  | { status: 'running'; progress?: ASRProgress }
  | { status: 'done'; warning?: string }
  | { status: 'error'; error: string }

type ASRRequestBody = ASRTabRequest extends infer R
  ? R extends ASRTabRequest
    ? Omit<R, 'scope' | 'taskId'>
    : never
  : never

/**
 * Site entry for "download the audio and transcribe it locally".
 * Subclasses only fetch the audio; transcription runs in the extension's offscreen document.
 */
export default abstract class ASRAudioProvider {
  state: ASRTaskState = { status: 'idle' }

  private taskId = ''
  private abort: AbortController | null = null
  private unListen = () => {}

  constructor() {
    makeObservable(this, { state: observable.ref })
  }

  /** Encoded audio of the current video in any container the browser can decode. */
  protected abstract fetchAudio(
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ): Promise<ArrayBuffer>

  get isBusy() {
    const { status } = this.state
    return (
      status === 'downloadingAudio' ||
      status === 'uploadingAudio' ||
      status === 'running'
    )
  }

  private setState(state: ASRTaskState) {
    runInAction(() => {
      this.state = state
    })
  }

  private send(taskId: string, body: ASRRequestBody) {
    const msg = { ...body, scope: ASR_MSG_SCOPE, taskId } as ASRTabRequest
    return chrome.runtime
      .sendMessage(msg)
      .then((res: STTCommandResult | undefined) => {
        if (res && res.ok === false) throw new Error(res.error)
      })
  }

  async start(props: {
    subtitleManager: SubtitleManager
    location: STTModelLocation
    label: string
    /** Forced languages. Omit or leave empty to let the model detect the language. */
    language?: string[]
  }) {
    this.cancel()
    const taskId = uuid()
    const abort = new AbortController()
    this.taskId = taskId
    this.abort = abort

    try {
      this.setState({ status: 'downloadingAudio', percent: 0 })
      const audio = new Uint8Array(
        await this.fetchAudio(abort.signal, (percent) => {
          if (this.taskId === taskId)
            this.setState({ status: 'downloadingAudio', percent })
        }),
      )
      if (abort.signal.aborted) return

      this.listen(taskId, props.subtitleManager, props.label)
      await this.send(taskId, {
        type: 'begin',
        location: props.location,
        language: props.language,
      })
      const slices = Math.ceil(audio.byteLength / ASR_AUDIO_SLICE_BYTES)
      for (let i = 0; i < slices; i++) {
        if (abort.signal.aborted) return
        this.setState({
          status: 'uploadingAudio',
          percent: Math.floor((i / slices) * 100),
        })
        const slice = audio.subarray(
          i * ASR_AUDIO_SLICE_BYTES,
          (i + 1) * ASR_AUDIO_SLICE_BYTES,
        )
        await this.send(taskId, {
          type: 'audio',
          index: i,
          data: bytesToBase64(slice),
        })
      }
      await this.send(taskId, { type: 'start' })
      this.setState({ status: 'running' })
    } catch (error) {
      if (abort.signal.aborted || this.taskId !== taskId) return
      this.unListen()
      this.setState({
        status: 'error',
        error: error instanceof Error ? error.message : 'ASR_FAILED',
      })
    }
  }

  private listen(
    taskId: string,
    subtitleManager: SubtitleManager,
    label: string,
  ) {
    this.unListen()
    const tracks = new Map<
      string,
      { item: SubtitleItem | null; chunks: Map<number, SubtitleRow[]> }
    >()

    const onEvent = (event: ASREvent) => {
      switch (event.kind) {
        case 'progress':
          this.setState({ status: 'running', progress: event.progress })
          return
        case 'chunkRows': {
          const key = event.language ?? ''
          const track = tracks.get(key) ?? {
            item: null,
            chunks: new Map<number, SubtitleRow[]>(),
          }
          tracks.set(key, track)
          track.chunks.set(event.chunk, event.rows)
          const rows = [...track.chunks.entries()]
            .sort(([a], [b]) => a - b)
            .flatMap(([, list]) => list)
          const trackLabel = event.language
            ? `${label} ${event.language}`
            : label
          if (!track.item) {
            track.item = subtitleManager.addASRSubtitle(trackLabel)
            subtitleManager.setASRRows(track.item, rows)
            if (tracks.size === 1) {
              subtitleManager.useSubtitle(track.item)
              runInAction(() => {
                subtitleManager.showSubtitle = true
              })
            }
          } else {
            subtitleManager.setASRRows(track.item, rows)
          }
          return
        }
        case 'done':
          this.unListen()
          this.setState({ status: 'done', warning: event.warning })
          return
        case 'error':
          this.unListen()
          this.setState({ status: 'error', error: event.error })
          return
      }
    }

    const onMessage = (msg: unknown) => {
      if (!isASRMessage(msg) || msg.type !== 'event' || msg.taskId !== taskId)
        return
      onEvent(msg.event)
    }
    chrome.runtime.onMessage.addListener(onMessage)
    this.unListen = () => {
      chrome.runtime.onMessage.removeListener(onMessage)
      this.unListen = () => {}
    }
  }

  cancel() {
    const taskId = this.taskId
    const wasBusy = this.isBusy
    this.abort?.abort()
    this.abort = null
    this.taskId = ''
    this.unListen()
    if (taskId && wasBusy) {
      void this.send(taskId, { type: 'cancel' }).catch(() => undefined)
    }
    if (wasBusy) this.setState({ status: 'idle' })
  }

  /** Download helper with progress, for subclasses whose audio is a plain URL. */
  protected async download(
    url: string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
    init?: RequestInit,
  ) {
    const res = await fetch(url, { ...init, signal })
    if (!res.ok || !res.body) throw new Error(`AUDIO_HTTP_${res.status}`)
    const total = Number(res.headers.get('content-length')) || 0
    const reader = res.body.getReader()
    const parts: Uint8Array[] = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      received += value.byteLength
      if (total) onProgress(Math.min(99, Math.floor((received / total) * 100)))
    }
    const out = new Uint8Array(received)
    let offset = 0
    for (const part of parts) {
      out.set(part, offset)
      offset += part.byteLength
    }
    onProgress(100)
    return out.buffer
  }
}
