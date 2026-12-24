import { createElement, getTextWidth } from '@root/utils'
import { DanmakuBase } from '../'
import type { DanmakuInitProps } from '../DanmakuBase'
import type HtmlDanmakuEngine from './HtmlDanmakuEngine'

const STANDARD_FS = 14
export default class HtmlDanmaku extends DanmakuBase {
  declare danmakuEngine: HtmlDanmakuEngine
  // 弹幕el: text_<s></s>
  // 通过用IntersectionObserver监听<s>是否enter或leave，占领/释放弹幕tunnel
  // TODO 还需要解决缩放后一个tunnel还有2个以上变化到leave，第一个enter并leave，那第二个会跟新danmakus冲突的情况
  el?: HTMLElement
  /**给tunnelManager监听 */
  outTunnelObserveEl?: HTMLSpanElement
  // imageLength = 0
  allImageWidth = 0
  onlyImage = false

  override onInit(props: DanmakuInitProps): void {
    this.tunnel = this.danmakuEngine.tunnelManager.getTunnel(this)
    if (this.tunnel == -1) {
      this.disabled = true
      return
    }

    this.initTime = props.initTime ?? this.time

    let innerHTML = Object.entries(this.imageMap)
      .reduce((resolvedText, [imageKey, imageData]) => {
        return resolvedText.replaceAll(imageKey, (_, matchIndex, matchKey) => {
          // 去除匹配到的图片字符串
          this.text =
            this.text.slice(0, matchIndex) +
            this.text.slice(matchIndex + matchKey.length)

          const imageWidth =
            imageData.width * (this.danmakuEngine.fontSize / STANDARD_FS)
          this.allImageWidth += imageWidth

          return `<div style="height: var(--font-size); width: calc(var(--font-size) * ${imageData.width / imageData.height}); display: inline-block;" ><img src="${imageData.url}" style="height: 100%; width: 100%;" /></div>`
        })
      }, this.text)
      .trim()

    // 只有图片的情况
    if (!this.text.trim()) {
      this.onlyImage = true
    }

    if (this.danmakuEngine.disableOnlyImageDanmaku && this.onlyImage) {
      this.disabled = true
      this.danmakuEngine.tunnelManager.popTunnel(this)
      return
    }

    this.el = createElement('div', {
      className: `danmaku-item ${this.type}`,
    })
    if (!this.updateState()) {
      this.reset()
      return
    }
    this.el.innerHTML = innerHTML
    if (this.type === 'right') {
      this.outTunnelObserveEl = createElement('span')
      this.el.appendChild(this.outTunnelObserveEl)
    }
    this.el.onanimationend = () => {
      if (this.type !== 'right') {
        this.outTunnel = true
        this.danmakuEngine.emit('danmaku-leaveTunnel', this)
        this.danmakuEngine.tunnelManager.popTunnel(this)
      }
      this.danmakuEngine.emit('danmaku-leave', this)
      this.reset()
    }
    this.container.appendChild(this.el)
    this.initd = true
    this.danmakuEngine.runningDanmakus.add(this)
    this.danmakuEngine.emit('danmaku-enter', this)
  }

  override updateState() {
    const imageWidth =
      this.allImageWidth * (this.danmakuEngine.fontSize / STANDARD_FS)
    const w =
      getTextWidth(this.text, {
        fontSize: this.danmakuEngine.fontSize + 'px',
        fontFamily: this.danmakuEngine.fontFamily,
        fontWeight: this.danmakuEngine.fontWeight,
      }) + imageWidth

    this.width = w

    const cw = this.container.clientWidth
    const initTimeOffset = this.initTime - this.time

    let duration = this.danmakuEngine.unmovingDanmakuSaveTime - initTimeOffset,
      offset = cw - initTimeOffset * this.speed,
      translateX = 0
    if (this.type == 'right') {
      duration = (offset + w) / this.speed
      translateX = (offset + w) * -1
    }
    if (!Number.isFinite(duration) || duration <= 0) return false

    // 设置el的property
    const propertyData = {
      color: this.color,
      // 对应的css var
      offset: offset + 'px',
      width: this.width + 'px',
      translateX: translateX + 'px',
      tunnel: this.tunnel,
      duration: duration + 's',
      'font-size': this.danmakuEngine.fontSize + 'px',
      // offsetY:
      //   this.tunnel * this.danmakuManager.fontSize +
      //   this.tunnel * this.danmakuManager.gap,
    }
    Object.entries(propertyData).forEach(([key, val]) => {
      if (!this.el) return
      this.el.style.setProperty(`--${key}`, val + '')
    })
    return true
  }

  override onUnload(): void {
    this.reset()
  }
  override reset() {
    if (!this.el) return
    const { tunnelManager, runningDanmakus } = this.danmakuEngine
    this.danmakuEngine.unobserveMovingDanmakuOutTunnel(this)
    // A newer item may already own this track.
    if (tunnelManager.tunnelsMap[this.type][this.tunnel] === this) {
      tunnelManager.popTunnel(this)
    }
    runningDanmakus.delete(this)
    this.el.onanimationend = null
    this.el.remove()
    this.el = undefined
    this.outTunnelObserveEl = undefined
    this.initd = false
    this.outTunnel = false
    this.disabled = false
  }
}
