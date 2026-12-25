import { STT_MSG_SCOPE, type STTCommandResult } from '@root/core/STT/protocol'
import { readDownloadSnapshot } from '@root/core/STT/downloadSnapshot'
import {
  STT_DOWNLOAD_SNAPSHOT,
  STTLocalEngineSavePosition,
  sttJobKey,
  type STTDownloadSnapshot,
  type STTModelJob,
} from '@root/shared/STT'
import { STT_LOCAL_FS_DIR } from '@root/shared/storeKey'
import { getBrowserLocalStorage } from '@root/utils/storage'
import { useEffect, useState } from 'react'

function send(message: {
  scope: typeof STT_MSG_SCOPE
  type: 'start' | 'stop' | 'inspect' | 'pick-dir' | 'grant-dir'
  job?: STTModelJob
}) {
  return chrome.runtime.sendMessage(message) as Promise<STTCommandResult>
}

export function useSTTLocalModel(job: STTModelJob) {
  const key = sttJobKey(job)
  const [dirName, setDirName] = useState('')
  const [dirStamp, setDirStamp] = useState(0)
  const [dirReady, setDirReady] = useState(false)
  const [snapshot, setSnapshot] = useState<STTDownloadSnapshot | null>(null)
  const [checking, setChecking] = useState(true)
  const [commandError, setCommandError] = useState('')

  useEffect(() => {
    let alive = true
    void getBrowserLocalStorage(STT_LOCAL_FS_DIR).then((val) => {
      if (!alive) return
      setDirName(val?.name ?? '')
      setDirReady(true)
    })
    const onStorage = (
      changes: { [name: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area === 'local' && STT_LOCAL_FS_DIR in changes) {
        const next = changes[STT_LOCAL_FS_DIR].newValue as
          { name?: string; updatedAt?: number } | undefined
        setDirName(next?.name ?? '')
        setDirStamp(next?.updatedAt ?? Date.now())
      }
      if (area === 'session' && STT_DOWNLOAD_SNAPSHOT in changes) {
        const next = changes[STT_DOWNLOAD_SNAPSHOT].newValue as
          STTDownloadSnapshot | undefined
        if (alive && next?.key === key) setSnapshot(next)
      }
    }
    chrome.storage.onChanged.addListener(onStorage)
    return () => {
      alive = false
      chrome.storage.onChanged.removeListener(onStorage)
    }
  }, [key])

  useEffect(() => {
    if (!dirReady) return
    const needFolder =
      job.position === STTLocalEngineSavePosition.localFS && !dirName
    if (needFolder) {
      setSnapshot({ key, phase: 'idle', files: [] })
      setChecking(false)
      return
    }

    let alive = true
    setChecking(true)
    void send({ scope: STT_MSG_SCOPE, type: 'inspect', job })
      .then(() => readDownloadSnapshot())
      .then((next) => {
        if (alive && next?.key === key) setSnapshot(next)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setChecking(false)
      })
    return () => {
      alive = false
    }
  }, [dirReady, job, key, dirName, dirStamp])

  return {
    dirName,
    checking,
    snapshot: snapshot?.key === key ? snapshot : null,
    commandError,
    pickFolder() {
      setCommandError('')
      return send({ scope: STT_MSG_SCOPE, type: 'pick-dir' }).then((res) => {
        if (res?.ok === false) setCommandError(res.error)
      })
    },
    grantFolder() {
      setCommandError('')
      return send({ scope: STT_MSG_SCOPE, type: 'grant-dir' }).then((res) => {
        if (res?.ok === false) setCommandError(res.error)
      })
    },
    start() {
      setCommandError('')
      return send({ scope: STT_MSG_SCOPE, type: 'start', job }).then((res) => {
        if (res?.ok === false) setCommandError(res.error)
      })
    },
    stop() {
      return send({ scope: STT_MSG_SCOPE, type: 'stop' }).then((res) => {
        if (res?.ok === false) setCommandError(res.error)
      })
    },
  }
}
