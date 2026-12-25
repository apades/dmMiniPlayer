import {
  loadModelDirHandle,
  saveModelDirHandle,
} from '@root/core/STT/dirHandleDb'
import { LOCALE, STT_LOCAL_FS_DIR } from '@root/shared/storeKey'
import { t } from '@root/utils/i18n'
import {
  getBrowserLocalStorage,
  setBrowserLocalStorage,
} from '@root/utils/storage'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

if (window.top !== window) {
  throw new Error('Refusing to run the folder picker in a frame')
}

type PermissionHandle = FileSystemDirectoryHandle & {
  requestPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>
}

const isGrantMode = new URLSearchParams(location.search).get('mode') === 'grant'

async function closePage() {
  const tab = await chrome.tabs.getCurrent()
  if (tab?.id !== undefined) {
    if (tab.openerTabId !== undefined) {
      await chrome.tabs
        .update(tab.openerTabId, { active: true })
        .catch(() => undefined)
    }
    await chrome.tabs.remove(tab.id)
    return
  }
  window.close()
}

function markDirUpdated(name: string) {
  return setBrowserLocalStorage(STT_LOCAL_FS_DIR, {
    name,
    updatedAt: Date.now(),
  })
}

function Picker() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      setError(err instanceof Error ? err.message : t('stt.noDirPicker'))
    } finally {
      setBusy(false)
    }
  }

  const pick = () =>
    run(async () => {
      if (!('showDirectoryPicker' in window)) {
        setError(t('stt.noDirPicker'))
        return
      }
      // mode:readwrite already grants write access when this resolves.
      // requestPermission() after the picker loses the user gesture and returns "prompt".
      const handle = await window.showDirectoryPicker({
        id: 'dm-stt-model',
        mode: 'readwrite',
      })
      await saveModelDirHandle(handle)
      await markDirUpdated(handle.name)
      await closePage()
    })

  // A grant made in the picker dies with this window. Restoring the handle and
  // calling requestPermission() shows Chrome's "Allow on every visit" prompt,
  // which is the only grant the offscreen downloader can use.
  const grant = () =>
    run(async () => {
      const handle = (await loadModelDirHandle()) as PermissionHandle | null
      if (!handle) {
        setError(t('stt.needFolder'))
        return
      }
      const permission = await handle.requestPermission({ mode: 'readwrite' })
      if (permission !== 'granted') {
        setError(t('stt.noDirPermission'))
        return
      }
      await markDirUpdated(handle.name)
      await closePage()
    })

  return (
    <div style={{ font: '14px/1.4 sans-serif', padding: 16 }}>
      <p style={{ margin: '0 0 12px' }}>
        {isGrantMode ? t('stt.grantInWindow') : t('stt.pickInWindow')}
      </p>
      <button
        type="button"
        onClick={() => void (isGrantMode ? grant() : pick())}
        disabled={busy}
      >
        {isGrantMode ? t('stt.grantFolder') : t('stt.pickFolder')}
      </button>
      {error ? (
        <p style={{ color: '#c0392b', margin: '12px 0 0' }}>{error}</p>
      ) : null}
    </div>
  )
}

async function main() {
  const locale = await getBrowserLocalStorage(LOCALE)
  if (locale) (globalThis as { __LOCALE?: string }).__LOCALE = locale
  createRoot(document.getElementById('app')!).render(<Picker />)
}

void main()
