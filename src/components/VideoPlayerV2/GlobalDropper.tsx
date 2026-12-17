import { t } from '@root/utils/i18n'
import { FC, memo, useContext } from 'react'
import FileDropper from '../FileDropper'
import Iconfont from '../Iconfont'
import vpContext from './context'

const GlobalDropper: FC = memo(() => {
  const { subtitleManager } = useContext(vpContext)

  return (
    <FileDropper
      global
      dragoverRender={
        <div className="f-center w-full h-full gap-6 bg-[#fff3]">
          <Iconfont type="file" size={30} />
          <p className="font-medium">{t('vp.subtitleSupport')}</p>
        </div>
      }
      handleDrop={async (dataTransfer) => {
        const file = dataTransfer.files[0]
        subtitleManager.addFileSubtitle(file)
      }}
      getPopupContainer={() =>
        window?.documentPictureInPicture?.window?.document?.body ??
        document.body
      }
    >
      <div></div>
    </FileDropper>
  )
})

export default GlobalDropper
