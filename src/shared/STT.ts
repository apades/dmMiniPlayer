export enum STTEngine {
  'qwen3-asr-06b' = 'qwen3-asr-0.6b',
  'qwen3-asr-17b' = 'qwen3-asr-1.7b',
}

export enum STTLoadingPlatform {
  huggingface = 'huggingface',
  /** hf-mirror.com serves the same API and files as huggingface.co */
  hfMirror = 'hfMirror',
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

/** Where the model files live. The download platform does not change them. */
export type STTModelLocation = {
  engine: STTEngine
  position: STTLocalEngineSavePosition
}

export type STTModelJob = STTModelLocation & {
  platform: STTLoadingPlatform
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

export function sttJobKey(location: STTModelLocation) {
  return `${location.position}:${location.engine}`
}

/** Saved configs may still hold the removed "modelscope" value. */
export function normalizePlatform(platform: string): STTLoadingPlatform {
  return platform === STTLoadingPlatform.huggingface
    ? STTLoadingPlatform.huggingface
    : STTLoadingPlatform.hfMirror
}

export function filePercent(file: STTFileProgress) {
  if (file.status === 'done') return 100
  if (file.total <= 0) return 0
  return Math.min(100, Math.floor((file.received / file.total) * 100))
}

/** Local file counts as complete when its size is unknown remotely or matches. */
export function isFileReady(stored: number, remoteSize: number) {
  if (stored <= 0) return false
  if (remoteSize <= 0) return true
  return stored === remoteSize
}

export type STTModelFile = {
  repoId: string
  /** Path inside the repo */
  repoPath: string
  /** Path inside the local store, unique across engines */
  storePath: string
}

type RepoPreset = {
  repoId: string
  /** Local folder for this repo's files */
  dir: string
  files: string[]
}

/** Only the int4 variant is downloaded; the FP32 files are several GB larger. */
export const ASR_FILE = {
  config: 'config.json',
  tokenizer: 'tokenizer.json',
  embedTokens: 'embed_tokens.bin',
  encoder: 'encoder.int4.onnx',
  decoderInit: 'decoder_init.int4.onnx',
  decoderStep: 'decoder_step.int4.onnx',
  decoderWeights: 'decoder_weights.int4.data',
} as const

export const ALIGNER_FILE = {
  model: 'qwen3-forced-aligner-0.6b-q4.onnx',
} as const

const ALIGNER_PRESET: RepoPreset = {
  repoId: 'Chris-Kode/qwen3-forced-aligner-0.6b-onnx',
  dir: 'qwen3-forced-aligner-0.6b',
  files: Object.values(ALIGNER_FILE),
}

export const STT_PRESETS: Record<STTEngine, RepoPreset> = {
  [STTEngine['qwen3-asr-06b']]: {
    repoId: 'andrewleech/qwen3-asr-0.6b-onnx',
    dir: STTEngine['qwen3-asr-06b'],
    files: Object.values(ASR_FILE),
  },
  [STTEngine['qwen3-asr-17b']]: {
    repoId: 'andrewleech/qwen3-asr-1.7b-onnx',
    dir: STTEngine['qwen3-asr-17b'],
    files: Object.values(ASR_FILE),
  },
}

function presetFiles(preset: RepoPreset): STTModelFile[] {
  return preset.files.map((repoPath) => ({
    repoId: preset.repoId,
    repoPath,
    storePath: `${preset.dir}/${repoPath}`,
  }))
}

/** Every file the engine needs, including the forced aligner for timestamps. */
export function sttModelFiles(engine: STTEngine): STTModelFile[] {
  return [...presetFiles(STT_PRESETS[engine]), ...presetFiles(ALIGNER_PRESET)]
}

export function asrStorePath(engine: STTEngine, file: string) {
  return `${STT_PRESETS[engine].dir}/${file}`
}

export function alignerStorePath(file: string) {
  return `${ALIGNER_PRESET.dir}/${file}`
}
