import {
  filePercent,
  normalizePlatform,
  STTLocalEngineSavePosition,
  STTUseType,
  type STTEngine,
  type STTFileProgress,
  type STTModelJob,
} from '@root/shared/STT'
import { t } from '@root/utils/i18n'
import { observer } from 'mobx-react'
import { useMemo, type CSSProperties } from 'react'
import configStore from '..'
import { useSTTLocalModel } from './useSTTLocalModel'
import { sttErrorText } from './sttErrorText'

const buttonStyle: CSSProperties = {
  padding: '4px 10px',
  cursor: 'pointer',
}

function fileGroups(files: STTFileProgress[]) {
  const order: string[] = []
  const byDir = new Map<string, STTFileProgress[]>()
  for (const file of files) {
    const slash = file.path.lastIndexOf('/')
    const dir = slash === -1 ? '' : file.path.slice(0, slash)
    const list = byDir.get(dir)
    if (list) list.push(file)
    else {
      order.push(dir)
      byDir.set(dir, [file])
    }
  }
  return order.map((dir) => ({ dir, files: byDir.get(dir) ?? [] }))
}

const STTLocalStatus = observer(() => {
  const position =
    configStore.stt_local_enginSavePosition as STTLocalEngineSavePosition
  const engine = configStore.stt_local_engine as STTEngine
  const platform = normalizePlatform(configStore.stt_loading_platform)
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
  const ready = phase === 'done'
  const failure =
    phase === 'error' || phase === 'aborted' ? model.snapshot?.error : ''
  const needGrant = isFolder && failure === 'NO_DIR_PERMISSION'
  const showStart =
    !ready && !running && !model.checking && !needFolder && !needGrant
  const storedFiles = files.filter(
    (file) => file.status === 'done' || file.received > 0,
  )
  const showFiles = running || (!ready && storedFiles.length > 0)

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
      {model.checking && !ready ? <div>{t('stt.checking')}</div> : null}
      {ready ? <div>{t('stt.downloaded')}</div> : null}

      {showStart ? (
        <button
          type="button"
          style={buttonStyle}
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

      {showFiles
        ? fileGroups(files).map((group) => (
            <div key={group.dir || 'root'}>
              {group.dir ? <div>{group.dir}</div> : null}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  paddingLeft: group.dir ? 12 : 0,
                }}
              >
                {group.files.map((file) => {
                  const slash = file.path.lastIndexOf('/')
                  const name =
                    slash === -1 ? file.path : file.path.slice(slash + 1)
                  return (
                    <div key={file.path}>
                      <div style={{ wordBreak: 'break-all' }}>{name}</div>
                      <div
                        style={{
                          marginTop: 2,
                          height: 2,
                          width: '100%',
                          position: 'relative',
                          backgroundColor: '#333',
                          borderRadius: 2,
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            backgroundColor: '#007bff',
                            borderRadius: 2,
                            width: `${filePercent(file)}%`,
                          }}
                        ></div>
                        <div
                          style={{
                            fontSize: 12,
                            position: 'absolute',
                            right: 0,
                            bottom: 0,
                          }}
                        >
                          {filePercent(file)}%
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))
        : null}

      {failure && !(needFolder && failure === 'NO_DIR') ? (
        <div style={{ color: '#c0392b' }}>{sttErrorText(failure)}</div>
      ) : null}
      {model.commandError ? (
        <div style={{ color: '#c0392b' }}>{model.commandError}</div>
      ) : null}
    </div>
  )
})

export default STTLocalStatus
