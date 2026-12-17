import { config as _config } from '@apad/setting-panel'
import {
  STTEngine,
  STTLoadingPlatform,
  STTLocalEngineSavePosition,
  STTUseType,
} from '@root/shared/STT'
import STTLocalStatus from './STTLocalStatus'

const category = 'STT'
const config: typeof _config = (props) => ({ ...props, category })

export { STTLocalEngineSavePosition, STTUseType }

const configLocal: typeof _config = (props) => ({
  ...props,
  category,
  relateBy: 'stt_useType',
  relateByValue: STTUseType.local,
})
const config_STTLocal = {
  stt_local_engine: configLocal<STTEngine>({
    defaultValue: STTEngine['qwen3-asr-06b'],
    label: 'Engine',
    type: 'group',
    group: [
      { value: STTEngine['qwen3-asr-06b'], label: 'Qwen3 ASR 0.6B' },
      { value: STTEngine['qwen3-asr-17b'], label: 'Qwen3 ASR 1.7B' },
    ],
  }),
  // localFS picks a real directory via showDirectoryPicker. OPFS has no folder picker.
  // The handle is stored in IndexedDB; storage.local only keeps the folder name.
  stt_local_enginSavePosition: configLocal<STTLocalEngineSavePosition>({
    defaultValue: STTLocalEngineSavePosition.cache,
    label: 'Engine Files Save Position',
    desc: 'Cache keeps files in the extension. Local Folder is a directory you pick on disk.',
    type: 'group',
    group: [
      { value: STTLocalEngineSavePosition.cache, label: 'Cache' },
      { value: STTLocalEngineSavePosition.localFS, label: 'Local Folder' },
    ],
  }),
  stt_loading_platform: configLocal<STTLoadingPlatform>({
    defaultValue: STTLoadingPlatform.hfMirror,
    label: 'Loading Platform',
    desc: 'HF Mirror (hf-mirror.com) serves the same files as Huggingface and is reachable from mainland China.',
    type: 'group',
    group: [
      { value: STTLoadingPlatform.hfMirror, label: 'HF Mirror' },
      { value: STTLoadingPlatform.huggingface, label: 'Huggingface' },
    ],
  }),
  stt_local_status: configLocal({
    label: 'Status',
    render(val, onChange) {
      return <STTLocalStatus />
    },
  }),
}

const config_STT = {
  stt_useType: config<STTUseType>({
    defaultValue: STTUseType.none,
    label: 'STT Use Type',
    type: 'group',
    group: [
      { value: STTUseType.none, label: 'None' },
      { value: STTUseType.local, label: 'Local' },
      { value: STTUseType.api, label: 'API' },
    ],
  }),
  ...config_STTLocal,
}

export default config_STT
