import vpContext from '@root/components/VideoPlayerV2/context'
import type { ASRTaskState } from '@root/core/ASR/ASRAudioProvider'
import {
  STT_DOWNLOAD_SNAPSHOT,
  sttJobKey,
  STTUseType,
  type STTDownloadSnapshot,
  type STTEngine,
  type STTLocalEngineSavePosition,
  type STTModelLocation,
} from '@root/shared/STT'
import configStore from '@root/store/config'
import { sttErrorText } from '@root/store/config/STT/sttErrorText'
import { t } from '@root/utils/i18n'
import classNames from 'classnames'
import { observer } from 'mobx-react'
import { FC, useContext, useEffect, useMemo, useState } from 'react'

const PLACEHOLDER = /\{(\w+)\}/g

function fill(template: string, values: Record<string, string | number>) {
  return template.replace(PLACEHOLDER, (_, key: string) =>
    String(values[key] ?? ''),
  )
}

function stateText(state: ASRTaskState) {
  switch (state.status) {
    case 'downloadingAudio':
      return fill(t('stt.asrDownloadingAudio'), { percent: state.percent })
    case 'uploadingAudio':
      return fill(t('stt.asrUploadingAudio'), { percent: state.percent })
    case 'running': {
      const progress = state.progress
      if (!progress || progress.stage === 'decoding')
        return t('stt.asrDecoding')
      if (progress.stage === 'loadingModel') {
        return fill(t('stt.asrLoadingModel'), { file: progress.file })
      }
      const key =
        progress.stage === 'transcribing'
          ? 'stt.asrTranscribing'
          : 'stt.asrAligning'
      return fill(t(key), progress)
    }
    case 'done':
      return state.warning ? t('stt.asrAlignFailed') : t('stt.asrDone')
    case 'error':
      return sttErrorText(state.error)
    default:
      return ''
  }
}

/** Reads the last download snapshot only; checking the repo would need the network. */
function useModelDownloaded(location: STTModelLocation) {
  const key = sttJobKey(location)
  const [downloaded, setDownloaded] = useState(true)
  useEffect(() => {
    const apply = (snapshot?: STTDownloadSnapshot) => {
      if (snapshot?.key === key) setDownloaded(snapshot.phase === 'done')
    }
    void chrome.storage.session
      .get(STT_DOWNLOAD_SNAPSHOT)
      .then((data) =>
        apply(data[STT_DOWNLOAD_SNAPSHOT] as STTDownloadSnapshot | undefined),
      )
      .catch(() => undefined)
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'session' || !(STT_DOWNLOAD_SNAPSHOT in changes)) return
      apply(
        changes[STT_DOWNLOAD_SNAPSHOT].newValue as
          STTDownloadSnapshot | undefined,
      )
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => chrome.storage.onChanged.removeListener(onChanged)
  }, [key])
  return downloaded
}

// @tailwind
const rowClass =
  'h-6 px-1 rounded-sm text-center cursor-pointer hover:bg-gray-800 w-full transition-colors whitespace-nowrap overflow-hidden text-ellipsis leading-6 text-xs'

const MenuSTT: FC = observer(() => {
  const { asrAudioProvider, subtitleManager } = useContext(vpContext)
  const engine = configStore.stt_local_engine as STTEngine
  const position =
    configStore.stt_local_enginSavePosition as STTLocalEngineSavePosition
  const location = useMemo(() => ({ engine, position }), [engine, position])
  const downloaded = useModelDownloaded(location)

  if (!asrAudioProvider) {
    return (
      <div className="px-2 py-1 text-xs opacity-70">
        {t('stt.asrUnsupported')}
      </div>
    )
  }
  if (configStore.stt_useType !== STTUseType.local) {
    return (
      <div className="px-2 py-1 text-xs opacity-70">
        {t('stt.asrNeedLocal')}
      </div>
    )
  }

  const { state } = asrAudioProvider
  const busy = asrAudioProvider.isBusy
  const status = stateText(state)

  return (
    <div className="flex-col gap-1 py-1">
      {busy ? (
        <div className={rowClass} onClick={() => asrAudioProvider.cancel()}>
          {t('stt.asrCancel')}
        </div>
      ) : (
        <div
          className={rowClass}
          onClick={() =>
            void asrAudioProvider.start({
              subtitleManager,
              location,
              label: t('stt.asrSubtitleLabel'),
            })
          }
        >
          {t('stt.asrStart')}
        </div>
      )}
      {!downloaded && !busy && (
        <div className="px-2 text-xs opacity-70 whitespace-normal">
          {t('stt.asrModelNotReady')}
        </div>
      )}
      {status && (
        <div
          className={classNames(
            'px-2 text-xs whitespace-normal break-all',
            state.status === 'error' ? 'text-red-400' : 'opacity-80',
          )}
        >
          {status}
        </div>
      )}
    </div>
  )
})

export default MenuSTT
