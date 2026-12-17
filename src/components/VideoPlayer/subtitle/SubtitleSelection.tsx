import { TranslationOutlined } from '@ant-design/icons'
import Dropdown from '@root/components/Dropdown'
import Iconfont from '@root/components/Iconfont'
import Tabs from '@root/components/Tabs'
import ActionButton from '@root/components/VideoPlayerV2/bottomPanel/ActionButton'
import vpContext from '@root/components/VideoPlayerV2/context'
import { PlayerEvent } from '@root/core/event'
import { useOnce } from '@root/hook'
import { GET_WEB_QUERY_SUBTITLE_CONFIG } from '@root/shared/storeKey'
import { getBrowserSyncStorage } from '@root/utils/storage'
import { useMemoizedFn } from 'ahooks'
import classNames from 'classnames'
import { runInAction } from 'mobx'
import { observer } from 'mobx-react'
import { type FC, useContext, useEffect } from 'react'
import MenuSubtitle from './MenuSubtitle'
import MenuTranslate from './MenuTranslate'
import MenuSTT from './MenuSTT'

const Menu: FC = observer(() => {
  // @tailwind
  const labelButtonClass = [
    'flex-1 h-[24px] rounded-[4px] f-center cursor-pointer transition-colors',
    '[&.active]:bg-gray-800 [&.active]:text-main',
    '[&:not(.active)]:hover:bg-gray-800 [&:not(.active)]:bg-transparent',
  ]

  return (
    <div className="w-[200px]">
      <Tabs
        className=" bg-[#000] rounded-[4px] p-[4px] text-[14px] text-white max-h-[calc(100vh-var(--area-height)-10px)] custom-scrollbar overflow-auto max-w-[200px]"
        tabs={[
          {
            label: (
              <button className={classNames(labelButtonClass)}>
                <Iconfont type="subtitle" size={14} />
              </button>
            ),
            value: 'subtitle',
            content: <MenuSubtitle />,
          },
          {
            label: (
              <button className={classNames(labelButtonClass, 'text-[14px]')}>
                STT
              </button>
            ),
            value: 'STT',
            content: <MenuSTT />,
          },
          {
            label: (
              <button className={classNames(labelButtonClass)}>
                <TranslationOutlined className="text-[14px]" />
              </button>
            ),
            value: 'translate',
            content: <MenuTranslate />,
          },
        ]}
        adjustContent="bottom"
      ></Tabs>
    </div>
  )
})

const SubtitleSelection: FC = () => {
  const { eventBus, videoPlayerRef, subtitleManager } = useContext(vpContext)

  useEffect(() => {
    const unListenInit = subtitleManager.on2('initd', async () => {
      const config = await getBrowserSyncStorage(
        GET_WEB_QUERY_SUBTITLE_CONFIG(),
      )
      if (!config) return
      subtitleManager.addWebQuerySubtitle({
        selector: config.selector,
      })
    })
    return () => {
      unListenInit()
    }
  }, [subtitleManager])

  const handleChangeVisible = useMemoizedFn(() => {
    runInAction(() => {
      if (!subtitleManager.activeSubtitleLabel) {
        if (subtitleManager.subtitleItems.length) {
          subtitleManager.useSubtitle(subtitleManager.subtitleItems[0])
          subtitleManager.showSubtitle = true
        } else {
          return console.log('No subtitle')
        }
      } else {
        subtitleManager.showSubtitle = !subtitleManager.showSubtitle
      }
    })
  })

  useOnce(() =>
    eventBus.on2(PlayerEvent.command_subtitleVisible, () => {
      handleChangeVisible()
    }),
  )

  return (
    <Dropdown
      menuRender={() => <Menu />}
      getPopupContainer={(node) =>
        videoPlayerRef.current || node.ownerDocument.body!
      }
    >
      <ActionButton
        isUnActive={!subtitleManager.showSubtitle}
        onClick={handleChangeVisible}
      >
        <Iconfont type="subtitle" size={18} />
      </ActionButton>
    </Dropdown>
  )
}

export default SubtitleSelection
