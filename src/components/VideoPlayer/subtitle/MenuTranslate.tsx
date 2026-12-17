import vpContext from '@root/components/VideoPlayerV2/context'
import { TranslateService } from '@root/core/SubtitleManager'
import { t } from '@root/utils/i18n'
import classNames from 'classnames'
import { observer } from 'mobx-react'
import { FC, useContext, useState, useEffect } from 'react'

const MenuTranslate: FC = observer((props) => {
  const { subtitleManager } = useContext(vpContext)
  const [isOpen, setOpen] = useState(false)
  const [isShowOriginalLang, setShowOriginalLang] = useState(false)

  useEffect(() => {
    if (!isOpen) {
      subtitleManager.translateMode = 'none'
      return
    }
    if (isShowOriginalLang) {
      subtitleManager.translateMode = 'double'
    } else {
      subtitleManager.translateMode = 'single'
    }
  }, [isOpen, isShowOriginalLang])

  return (
    <div className="flex-col px-2 py-1 gap-2 text-xs [&_.label]:mb-1 [&_.label-switch]:f-i-center [&_.label-switch]:justify-between [&_.label-switch]:gap-4">
      <div className="label-switch">
        {t('subtitleTranslate.enable')}{' '}
        <input
          type="checkbox"
          checked={isOpen}
          onChange={(e) => setOpen(e.target.checked)}
        />
      </div>
      <div
        className={classNames(
          'flex-col gap-2',
          !isOpen && 'opacity-60 pointer-events-none',
        )}
      >
        <div className="label-switch">
          {t('subtitleTranslate.bilingual')}
          <input
            type="checkbox"
            checked={isShowOriginalLang}
            onChange={(e) => setShowOriginalLang(e.target.checked)}
          />
        </div>
        <div className="label">{t('subtitleTranslate.service')}</div>
        <select
          className="w-full bg-transparent border-[1px] border-gray-300 rounded-[4px]"
          name="translateService"
          value={subtitleManager.translateService}
          onChange={(e) => {
            subtitleManager.translateService = e.target
              .value as keyof typeof TranslateService
          }}
        >
          {Object.values(TranslateService).map((v) => {
            return (
              <option key={v} value={v} className="bg-transparent text-black">
                {v}
              </option>
            )
          })}
        </select>
      </div>
    </div>
  )
})

export default MenuTranslate
