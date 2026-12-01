import {
  filePercent,
  STTLocalEngineSavePosition,
  STTUseType,
  type STTEngine,
  type STTLoadingPlatform,
  type STTModelJob,
} from '@root/shared/STT'
import { t } from '@root/utils/i18n'
import { observer } from 'mobx-react'
import { useMemo, type CSSProperties } from 'react'
import configStore from '..'
import { useSTTLocalModel } from './useSTTLocalModel'

const buttonStyle: CSSProperties = {
  padding: '4px 10px',
  cursor: 'pointer',
}

function errorText(code?: string) {
  if (!code) return ''
  if (code === 'NO_DIR') return t('stt.needFolder')
  if (code === 'NO_DIR_PERMISSION') return t('stt.noDirPermission')
  if (code === 'INTERRUPTED') return t('stt.interrupted')
  return code
}

const STTLocalStatus = observer(() => {
  const position =
    configStore.stt_local_enginSavePosition as STTLocalEngineSavePosition
  const engine = configStore.stt_local_engine as STTEngine
  const platform = configStore.stt_loading_platform as STTLoadingPlatform
  const job = useMemo<STTModelJob>(
    () => ({ position, engine, platform }),
    [position, engine, platform],
  )
  const model = useSTTLocalModel(job)

  if (configStore.stt_useType !== STTUseType.local) return null

  const isFolder = position === STTLocalEngineSavePosition.localFS
  const needFolder = isFolder && !model.dirName
  const phase = model.snapshot?.phase
  const files = model.snapshot?.files ?? []
  const running = phase === 'running'
  const showStart = !running && phase !== 'done'
  const failure =
    phase === 'error' || phase === 'aborted' ? model.snapshot?.error : ''
  const needGrant = isFolder && failure === 'NO_DIR_PERMISSION'
  console.log('status', failure, needFolder, model)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {isFolder ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            style={buttonStyle}
            onClick={() => void model.pickFolder()}
          >
            {t('stt.pickFolder')}
          </button>
          {model.dirName ? (
            <span>
              {t('stt.pickedFolder')}: {model.dirName}
            </span>
          ) : null}
        </div>
      ) : null}

      {needFolder ? <div>{t('stt.needFolder')}</div> : null}
      {needGrant ? (
        <button
          type="button"
          style={buttonStyle}
          onClick={() => void model.grantFolder()}
        >
          {t('stt.grantFolder')}
        </button>
      ) : null}
      {model.checking && !model.snapshot ? (
        <div>{t('stt.checking')}</div>
      ) : null}

      {showStart && !needFolder && !needGrant ? (
        <button
          type="button"
          style={buttonStyle}
          disabled={model.checking || needFolder}
          onClick={() => void model.start()}
        >
          {t('stt.startDownload')}
        </button>
      ) : null}

      {running ? (
        <button
          type="button"
          style={buttonStyle}
          onClick={() => void model.stop()}
        >
          {t('stt.stopDownload')}
        </button>
      ) : null}

      {files.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {files.map((file) => {
            const percent = filePercent(file)
            return (
              <div key={file.path}>
                <div style={{ wordBreak: 'break-all' }}>{file.path}</div>
                <div style={{ marginTop: 4 }}>{percent}%</div>
              </div>
            )
          })}
        </div>
      ) : null}

      {failure && !(needFolder && failure === 'NO_DIR') ? (
        <div style={{ color: '#c0392b' }}>{errorText(failure)}</div>
      ) : null}
      {model.commandError ? (
        <div style={{ color: '#c0392b' }}>{model.commandError}</div>
      ) : null}
    </div>
  )
})

export default STTLocalStatus
