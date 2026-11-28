import DanmakuSender from '@root/core/danmaku/DanmakuSender'
import { HtmlDanmakuProvider } from '@root/core/WebProvider'
import BilibiliLiveBarrageClient from '@root/danmaku/bilibili/liveBarrageClient'
import onRouteChange from '@root/inject/csUtils/onRouteChange'
import configStore, { saveConfig, updateConfig } from '@root/store/config'
import { BiliDanmakuMode } from '@root/store/config/specialWebsites'
import { dq1, dq1Adv, wait } from '@root/utils'
import { autorun } from 'mobx'
import {
  toastBiliDanmakuLoadError,
  toastBiliDanmakuMode,
} from './danmakuLoadToast'

export default class BilibiliLiveProvider extends HtmlDanmakuProvider {
  override isLive = true
  private htmlModeInited = false
  private originDanmakuMode = BiliDanmakuMode.api

  override onInit(): void {
    this.originDanmakuMode = configStore.biliLiveDanmakuMode
    this.danmakuSender = new DanmakuSender()

    this.danmakuSender.send = async function () {
      // copy from https://github.com/WhiteTeal55/Bilibili-Evolved/blob/6656a1dda51716469b2c57ca33491ed08cf38413/registry/lib/components/live/live-danmaku-helper/sender.ts

      const setNativeValue = (text: string) => {
        const input = this.webTextInput
        input.focus()
        input.dispatchEvent(new Event('focus', { bubbles: true }))
        if (
          input instanceof HTMLTextAreaElement ||
          input instanceof HTMLInputElement
        ) {
          const proto = (
            input instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement
              : HTMLInputElement
          ).prototype
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
          if (setter) {
            setter.call(input, text)
          } else {
            input.value = text
          }
        }
        input.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text,
          }),
        )
        input.dispatchEvent(new Event('change', { bubbles: true }))
      }

      setNativeValue(this.textInput.value)
      await wait(100)
      this.webSendButton.click()
    }

    this.danmakuSender.setData(this.getDanmakuSenderConfig())
  }

  override async onPlayerInitd() {
    this.update()

    this.addOnUnloadFn(
      onRouteChange(() => {
        this.update()
      }),
    )
  }

  private clearUpdateAutorun = () => {}
  update() {
    this.clearUpdateAutorun()
    this.onUnload()

    this.clearUpdateAutorun = autorun(() => {
      const mode = configStore.biliLiveDanmakuMode
      if (mode !== this.originDanmakuMode) {
        this.originDanmakuMode = mode
        toastBiliDanmakuMode(mode)
      }
      this.initDanmakus()
    })
  }

  initDanmakus() {
    this.danmakuWs?.close()
    this.danmakuWs = undefined
    this.stopObserveHtmlDanmaku()

    switch (configStore.biliLiveDanmakuMode) {
      case BiliDanmakuMode.api:
        this.connectDanmakuWs()
        break
      case BiliDanmakuMode.html:
        this.enterHtmlMode()
        break
    }
  }

  danmakuWs?: BilibiliLiveBarrageClient
  connectDanmakuWs() {
    const id = +(location.pathname.split('/').pop() ?? 0)

    if (!id) {
      throw Error(`不存在的id号 ${id}`)
    }

    const danmakuWs = new BilibiliLiveBarrageClient(id)
    this.danmakuWs = danmakuWs

    this.addOnUnloadFn(
      danmakuWs.on2('danmu', (danmaku) => {
        this.danmakuEngine?.addDanmakus([
          {
            ...danmaku,
            type: 'right',
          },
        ])
      }),
    )

    danmakuWs.ready.then(([err]) => {
      if (!err) return
      toastBiliDanmakuLoadError(() => this.switchToHtmlDanmaku())
    })
  }

  private switchToHtmlDanmaku() {
    updateConfig({ biliLiveDanmakuMode: BiliDanmakuMode.html })
    saveConfig()
  }

  private enterHtmlMode() {
    if (!this.htmlModeInited) {
      this.htmlModeInited = true
      super.onInit()
      return
    }
    this.stopObserveHtmlDanmaku()
    this.startObserveHtmlDanmaku(this.getObserveHtmlDanmakuConfig())
  }

  override getObserveHtmlDanmakuConfig(): Parameters<
    (typeof this)['startObserveHtmlDanmaku']
  >[0] {
    const container =
      dq1<HTMLElement>('#chat-history-list .chat-items') ||
      dq1<HTMLElement>('#chat-items')
    return {
      container: container!,
      child: '.chat-item.danmaku-item',
      text: (node) =>
        dq1('.danmaku-content', node) ||
        dq1('.danmaku-item-right', node) ||
        node,
    }
  }

  override getDanmakuSenderConfig() {
    return {
      webSendButton: [
        // 最新的
        '.chat-input-ctnr .send-btn-wrapper',
        '.control-panel-ctnr .chat-input-ctnr ~ .bottom-actions .bl-button--primary',
        '.control-panel-ctnr-new .right-actions .right-action-btn',
        '.bottom-actions .bl-button--primary',
        '.chat-input-ctnr ~ .bottom-actions button',
        '.control-panel-ctnr button[class*="send"]',
        '.chat-input-ctnr button',
      ],
      webTextInput: [
        '.control-panel-ctnr .chat-input-ctnr .chat-input',
        '.control-panel-ctnr-new .chat-input-ctnr-new .textarea-panel',
        '.chat-input-ctnr .chat-input',
        '.chat-input',
        '[class*="chat-input"] textarea',
        '[class*="chat-input"] input',
      ],
    }
  }

  override onUnload(): void {
    this.danmakuWs?.close()
    this.danmakuWs = undefined
    this.clearUpdateAutorun()
  }
}
