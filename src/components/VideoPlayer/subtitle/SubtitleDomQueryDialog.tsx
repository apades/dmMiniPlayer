import {
  createDialogWithConfirmChildren,
  useDialog,
  useDialogWithConfirm,
} from '@root/components/Dialog'
import { Radio } from '@root/components/Radio/Radio'
import { getSubtitleFromAutoDomQuery } from '@root/core/SubtitleManager/getSubtitleFromDomQuery'
import { useOnce } from '@root/hook'
import { entries, enumArray, enumDataMapWithI18n } from '@root/utils'
import { getDomQueryString } from '@root/utils/dom'
import { t } from '@root/utils/i18n'
import { useMemoizedFn } from 'ahooks'
import { useEffect, useState } from 'react'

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

    const autoCheck = useMemoizedFn(() => {
      const autoGet = getSubtitleFromAutoDomQuery()
      console.log('autoGet', autoGet)
      if (autoGet.length > 0) {
        setQueryMode('auto')
        const options = autoGet.map((dom) => ({
          value: getDomQueryString(dom),
          dom,
        }))
        setAutoModeOptions(options)
        setValue(options[0].value)
      }
    })

    useEffect(() => {
      setValue('')
      if (queryMode === 'auto') {
        autoCheck()
      }
    }, [queryMode])

    useOnce(() => {
      autoCheck()
    })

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
          <p>- 在原网页的播放器中打开字幕，即可让程序尝试自动捕捉字幕元素</p>
          <p>- 可以在原网页中点击字幕元素，由程序生成捕获元素特征字符串</p>
        </div>
      </div>
    )
  },
)

export const useSubtitleDomQueryDialog = () => {
  return useDialogWithConfirm({
    title: '捕获网页字幕',
    children: subtitleDomQueryDialog,
  })
}
