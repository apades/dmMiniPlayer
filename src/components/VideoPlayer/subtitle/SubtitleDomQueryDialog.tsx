import { ElementPicker } from '@apad/element-picker'
import {
  createDialogWithConfirmChildren,
  useDialogWithConfirm,
} from '@root/components/Dialog'
import { Radio } from '@root/components/Radio/Radio'
import { getSubtitleFromAutoDomQuery } from '@root/core/SubtitleManager/getSubtitleFromDomQuery'
import { useOnce } from '@root/hook'
import { entries, enumDataMapWithI18n } from '@root/utils'
import { getDomQueryString } from '@root/utils/dom'
import { t } from '@root/utils/i18n'
import { useMemoizedFn } from 'ahooks'
import { useEffect, useState } from 'react'

function getPageDocument() {
  return window.top?.document ?? document
}

export const SubtitleDomQueryMode = enumDataMapWithI18n({
  auto: {
    i18nKey: 'subtitleDomQueryDialog.mode.auto',
  },
  userInput: {
    i18nKey: 'subtitleDomQueryDialog.mode.userInput',
  },
} as const)

const subtitleDomQueryDialog = createDialogWithConfirmChildren<string>(
  (props) => {
    const [queryMode, setQueryMode] =
      useState<keyof typeof SubtitleDomQueryMode>('userInput')
    const [autoModeOptions, setAutoModeOptions] = useState<
      { value: string; dom: HTMLElement }[]
    >([])
    const [value, setValue] = useState('')
    const pageDoc = getPageDocument()

    const autoCheck = useMemoizedFn(() => {
      const autoGet = getSubtitleFromAutoDomQuery()
      console.log('autoGet', autoGet)
      if (autoGet.length > 0) {
        const options = autoGet.map((dom) => ({
          value: getDomQueryString(dom, { tar: pageDoc }),
          dom,
        }))
        setAutoModeOptions(options)
        setQueryMode('auto')
        setValue(options[0].value)
      }
    })

    useEffect(() => {
      if (queryMode === 'auto') {
        autoCheck()
        return
      }
      setValue('')
    }, [queryMode, autoCheck])

    useOnce(() => {
      autoCheck()
    })

    useEffect(() => {
      if (queryMode !== 'auto' || !value) return
      const selected = autoModeOptions.find((item) => item.value === value)
      const picker = new ElementPicker({
        selector: selected?.dom ?? value,
        document: pageDoc,
        showPanel: false,
      })
      return () => picker.destroy()
    }, [queryMode, value, autoModeOptions, pageDoc])

    useEffect(() => {
      if (queryMode !== 'userInput') return
      const picker = new ElementPicker({
        type: 'single',
        document: pageDoc,
        showPanel: false,
      })
      const syncValue = () => {
        if (picker.cssSelector) setValue(picker.cssSelector)
      }
      picker.on('select', syncValue)
      picker.start()
      return () => picker.destroy()
    }, [queryMode, pageDoc])

    props.onConfirm(value)

    return (
      <div>
        <Radio
          items={entries(SubtitleDomQueryMode).map(([key, mode]) => ({
            label: t(mode.i18nKey),
            value: key,
          }))}
          value={queryMode}
          onChange={(value) => setQueryMode(value)}
        />
        <div className="my-2">
          {queryMode === 'auto' && (
            <select
              onChange={(e) => setValue(e.target.value)}
              value={value}
              className="w-full h-[32px] text-sm rounded-md border border-gray-300 p-0"
            >
              {autoModeOptions.map(({ value, dom }) => (
                <option key={value} value={value} className="text-sm">
                  {value}
                </option>
              ))}
            </select>
          )}
          {queryMode === 'userInput' && (
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-full h-[32px] rounded-md border border-gray-300 p-2"
            />
          )}
        </div>
        <div className="rounded-md bg-green-400 p-2 relative pl-6">
          <div className="absolute top-1 left-1">💡</div>
          {queryMode === 'auto' && (
            <p>- {t('subtitleDomQueryDialog.tips.auto')}</p>
          )}
          {queryMode === 'userInput' && (
            <p>- {t('subtitleDomQueryDialog.tips.userInput')}</p>
          )}
        </div>
      </div>
    )
  },
)

export const useSubtitleDomQueryDialog = () => {
  return useDialogWithConfirm({
    title: t('vp.captureWebSubtitle'),
    children: subtitleDomQueryDialog,
  })
}

const subtitleDomQueryEditDialog = createDialogWithConfirmChildren<string>(
  (props) => {
    return <div>subtitleDomQueryEditDialog</div>
  },
)
