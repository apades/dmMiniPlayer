import type { openSettingPanel } from '@root/store/config'
import { WebProvider } from './core/WebProvider'
import { Language } from './utils/i18n'

declare module 'react' {
  interface CSSProperties {
    [CSSCustomPropertiesKey: `--${string}`]: string | number
  }
}

declare global {
  interface CropTarget {}

  interface RestrictionTarget {}
  interface Window {
    documentPictureInPicture: {
      window: Window
      requestWindow: (options?: {
        width: number
        height: number
      }) => Promise<Window>
      onenter: () => void
    }
    videoPlayers: {
      add(index: string | number, val: any): void
      remove(index: string | number): void
      play(index: string | number): void
      list: Map<string | number, any>
      /**被focus过的视频 */
      focusIndex: string | number
    }
    openSettingPanel: typeof openSettingPanel
    __LOCALE: Language
    provider?: WebProvider

    SpeechRecognition: {
      prototype: SpeechRecognition
      new (): SpeechRecognition
    }
    webkitSpeechRecognition: {
      prototype: SpeechRecognition
      new (): SpeechRecognition
    }

    // RestrictionTarget: {
    //   fromElement: (el: HTMLElement) => RestrictionTarget
    // }
    [k: string]: any
  }

  const RestrictionTarget: {
    fromElement: (el: HTMLElement) => Promise<RestrictionTarget>
  }
  const CropTarget: {
    fromElement: (el: HTMLElement) => Promise<CropTarget>
  }
  interface SpeechRecognition {
    continuous: boolean
    interimResults: boolean
    lang: string
    start: (track?: MediaStreamTrack) => void
    stop: () => void
    onresult: (event: SpeechRecognitionEvent) => void
    onerror: (event: SpeechRecognitionErrorEvent) => void
    onnomatch: (event: SpeechRecognitionErrorEvent) => void
    onend: (event: SpeechRecognitionEvent) => void
    onstart: (event: SpeechRecognitionEvent) => void
    onspeechend: (event: SpeechRecognitionEvent) => void
  }
}

export {}
