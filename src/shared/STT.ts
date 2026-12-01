export enum STTEngine {
  'qwen3-asr-06b' = 'qwen3-asr-0.6b',
  'qwen3-asr-17b' = 'qwen3-asr-1.7b',
}

export enum STTLoadingPlatform {
  modelscope = 'modelscope',
  huggingface = 'huggingface',
}

export enum STTUseType {
  none = 'none',
  local = 'local',
  api = 'api',
}

/** cache: Cache Storage. localFS: File System Access API, not OPFS. */
export enum STTLocalEngineSavePosition {
  cache = 'cache',
  localFS = 'localFS',
}

export type STTModelJob = {
  engine: STTEngine
  platform: STTLoadingPlatform
  position: STTLocalEngineSavePosition
}

export type STTFileStatus = 'pending' | 'downloading' | 'done' | 'error'

export type STTFileProgress = {
  path: string
  /** -1 means the file is not stored yet */
  received: number
  total: number
  status: STTFileStatus
}

export type STTDownloadPhase = 'idle' | 'running' | 'done' | 'error' | 'aborted'

export type STTDownloadSnapshot = {
  key: string
  phase: STTDownloadPhase
  files: STTFileProgress[]
  error?: string
}

/** chrome.storage.session key. Progress only, cleared when the browser exits. */
export const STT_DOWNLOAD_SNAPSHOT = 'STT_DOWNLOAD_SNAPSHOT'

export function sttJobKey(job: STTModelJob) {
  return `${job.position}:${job.engine}:${job.platform}`
}

export function filePercent(file: STTFileProgress) {
  if (file.status === 'done') return 100
  if (file.total <= 0) return 0
  return Math.min(100, Math.floor((file.received / file.total) * 100))
}

type RepoPreset = {
  repoId: string
  url: string
}

export const STT_PRESETS: Record<
  STTEngine,
  { repos: Record<STTLoadingPlatform, RepoPreset> }
> = {
  [STTEngine['qwen3-asr-06b']]: {
    repos: {
      [STTLoadingPlatform.modelscope]: {
        repoId: 'baicai1145/Qwen3-ASR-0.6B-ONNX',
        url: 'https://www.modelscope.cn/models/baicai1145/Qwen3-ASR-0.6B-ONNX',
      },
      [STTLoadingPlatform.huggingface]: {
        repoId: 'andrewleech/qwen3-asr-0.6b-onnx',
        url: 'https://huggingface.co/andrewleech/qwen3-asr-0.6b-onnx',
      },
    },
  },
  [STTEngine['qwen3-asr-17b']]: {
    repos: {
      [STTLoadingPlatform.modelscope]: {
        repoId: 'baicai1145/Qwen3-ASR-1.7B-ONNX',
        url: 'https://www.modelscope.cn/models/baicai1145/Qwen3-ASR-1.7B-ONNX',
      },
      [STTLoadingPlatform.huggingface]: {
        repoId: 'andrewleech/qwen3-asr-1.7b-onnx',
        url: 'https://huggingface.co/andrewleech/qwen3-asr-1.7b-onnx',
      },
    },
  },
}
