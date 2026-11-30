import {
  PlusSquareOutlined,
  FileOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import Iconfont from '@root/components/Iconfont'
import vpContext from '@root/components/VideoPlayerV2/context'
import { GET_WEB_QUERY_SUBTITLE_CONFIG } from '@root/shared/storeKey'
import { t } from '@root/utils/i18n'
import { setBrowserSyncStorage } from '@root/utils/storage'
import classNames from 'classnames'
import { observer } from 'mobx-react'
import { FC, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSubtitleDomQueryDialog } from './SubtitleDomQueryDialog'
import SubtitleSelectionMenuChild_subtitleSTT from './SubtitleSelectionMenuChild_subtitleSTT'

const MenuSubtitle: FC = observer(() => {
  const { videoPlayerRef, subtitleManager } = useContext(vpContext)
  const activeLabel = subtitleManager.activeSubtitleLabel
  const [domQueryDialog, root] = useSubtitleDomQueryDialog()
  const [isSttTab, setSttTab] = useState(false)

  if (isSttTab)
    return (
      <SubtitleSelectionMenuChild_subtitleSTT
        onClose={() => setSttTab(false)}
      />
    )

  return (
    <>
      {createPortal(root, videoPlayerRef.current!)}
      {[
        // {
        //   key: 'add-from-web-stt',
        //   label: (
        //     <div className="relative w-full h-full f-center cursor-pointer gap-1">
        //       web STT字幕
        //     </div>
        //   ),
        //   onClick: async () => {
        //     setSttTab(true)
        //   },
        //   isActive: false,
        // },
        {
          key: 'add-from-dom-query',
          label: (
            <div className="relative w-full h-full f-center cursor-pointer gap-1">
              <Iconfont type="lasso_add" size={14} />
              {t('vp.captureWebSubtitle')}
            </div>
          ),
          onClick: async () => {
            const selector = await domQueryDialog.openModal()
            if (!selector) return
            const subtitleItem = await subtitleManager.addWebQuerySubtitle({
              selector,
            })
            subtitleManager.useSubtitle(subtitleItem)
            setBrowserSyncStorage(GET_WEB_QUERY_SUBTITLE_CONFIG(), {
              selector,
            })
          },
          isActive: false,
        },
        {
          key: 'add-from-file',
          label: (
            <div className="relative w-full h-full f-center cursor-pointer gap-1">
              <PlusSquareOutlined />
              {t('vp.addNewSubtitle')}
              <input
                className="absolute w-full left-0 top-0 h-full opacity-0 cursor-pointer"
                type="file"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  subtitleManager.addFileSubtitle(file)
                }}
                accept=".srt, .ass"
                title=""
              />
            </div>
          ),
          onClick: async () => {},
          isActive: false,
        },
      ].map((v, i) => (
        <div
          key={i}
          className={classNames(
            'h-6 px-1 rounded-sm text-ellipsis text-center cursor-pointer hover:bg-gray-800 w-full transition-colors whitespace-nowrap overflow-hidden leading-6 text-xs',
            v.isActive && 'text-main',
            i !== 0 && 'mt-1',
          )}
          onClick={v.onClick}
        >
          {v.label}
        </div>
      ))}
      {!!subtitleManager.subtitleItems.length && (
        <div className="h-[1px] bg-gray-800 my-1"></div>
      )}
      {subtitleManager.subtitleItems.map((v, i) => {
        let isActive = activeLabel == v.label
        return (
          <div
            key={i}
            className={classNames(
              'h-6 px-1 rounded-sm text-ellipsis text-center cursor-pointer  w-full transition-colors whitespace-nowrap overflow-hidden leading-6 f-i-center relative',
              i !== 0 && 'mt-1',
            )}
          >
            <div className="f-i-center gap-1 px-0.5 flex-1 hover:bg-gray-800 overflow-hidden">
              {v.from === 'file' && <FileOutlined />}
              {v.from === 'webQuery' && <Iconfont type="lasso" />}
              <p
                className={classNames(
                  'flex-1 text-ellipsis overflow-hidden px-1 whitespace-nowrap ',
                  isActive && 'text-main',
                )}
                onClick={() => {
                  subtitleManager.useSubtitle(v)
                  subtitleManager.showSubtitle = true
                }}
                title={v.label}
              >
                {v.label}
              </p>
            </div>

            {v.from === 'webQuery' && (
              <div className="cursor-pointer h-full f-center px-2 hover:bg-gray-800">
                <SettingOutlined />
              </div>
            )}
          </div>
        )
      })}
    </>
  )
})

export default MenuSubtitle
