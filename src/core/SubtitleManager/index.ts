import {
  addEventListener,
  dq1,
  enumArray,
  readTextFromFile,
  tryCatch,
} from '@root/utils'
import Events2 from '@root/utils/Events2'
import { autorun, makeObservable, observable, runInAction } from 'mobx'
import { ERROR_MSG } from '@root/shared/errorMsg'
import toast from 'react-hot-toast'
import { getNowLang, t } from '@root/utils/i18n'
import { bingTranslate, googleTranslate } from '@root/utils/translate'
import { PlayerComponent } from '../types'
import assParser from './subtitleParser/ass'
import srtParser from './subtitleParser/srt'
import type { SubtitleItem, SubtitleManagerEvents, SubtitleRow } from './types'
import { monitorSubtitleChanges } from './getSubtitleFromDomQuery'

export const TranslateMode = enumArray(['none', 'single', 'double'] as const)
export const TranslateService = enumArray([
  'Google',
  'Bing',
  /*  'AI' */
] as const)

type SubtitleData = { rows: SubtitleRow[] }

class SubtitleManager extends Events2<SubtitleManagerEvents> {
  initd = false
  subtitleItems: SubtitleItem[] = []

  video?: HTMLVideoElement
  private subtitleCache = new Map<string, SubtitleData>()
  /**正在使用的字幕rows */
  rows: SubtitleRow[] = []
  rowIndex = 0
  activeRows = new Set<SubtitleRow>()
  activeSubtitleLabel: string = ''
  showSubtitle = false
  translateMode: keyof typeof TranslateMode = TranslateMode.none
  translateService: keyof typeof TranslateService = TranslateService.Google

  nowSubtitleItem: SubtitleItem | null = null

  protected onUnloadFn: (() => void)[] = []
  protected addOnUnloadFn(fn: () => void) {
    this.onUnloadFn.push(fn)
  }

  /**停止监听所有video事件 */
  private videoUnListen = () => {}
  constructor() {
    super()
    // makover(this, { video: false, activeRows: false })
    makeObservable(this, {
      subtitleItems: observable,
      rowIndex: observable,
      // activeRows: observable,
      activeSubtitleLabel: observable,
      showSubtitle: true,
      translateMode: true,
      nowSubtitleItem: true,
      translateService: true,
    })

    this.addOnUnloadFn(
      autorun(() => {
        this.autoloadSubtitle()
      }),
    )
  }

  protected initing = false
  async init(video: HTMLVideoElement) {
    if (this.initing) return
    // console.trace('init subtitleManager')
    this.reset()
    this.video = video

    this.initing = true
    this.emit('initing')
    const [err] = await tryCatch(async () => this.onInit())
    this.initing = false
    if (err) {
      toast.error(t('error.subtitleLoad'))
    }
    this.initd = true
    this.emit('initd')
  }
  onInit() {}
  unload() {
    this.reset()
    this.onUnload()
    this.onUnloadFn.forEach((fn) => fn())
    this.offAll()
  }
  onUnload() {}

  // addSubtitle(label: string, rows: SubtitleRow[]) {
  //   this.subtitleItems.push({ label, value: label })
  //   this.subtitleCache.set(label, { rows })
  // }

  async addFileSubtitle(file: File) {
    const label = file.name

    const subtitleItem: SubtitleItem = { label, value: label, from: 'file' }
    const cache = this.getSubtitleDataCache(subtitleItem)

    // 如果已緩存，直接重新掛載
    if (cache) {
      if (!this.subtitleItems.find((item) => item.label === label)) {
        this.subtitleItems.push(subtitleItem)
      }
      this.useSubtitle(subtitleItem)
      return
    }

    const fileType = (label.split('.').pop() ?? '').toLowerCase()
    let rows: SubtitleRow[] = []
    switch (fileType) {
      case 'srt': {
        const text = await readTextFromFile(file)
        rows = srtParser(text)
        break
      }
      case 'ass': {
        const text = await readTextFromFile(file)
        rows = assParser(text)
        break
      }
      default: {
        toast.error('Unsupported subtitle file. Only support .srt .ass')
        return
      }
    }

    this.subtitleItems.push(subtitleItem)
    this.setSubtitleDataCache(subtitleItem, { rows })
    this.useSubtitle(subtitleItem)
  }

  /** Rows arrive later through `setASRRows`; a re-run replaces the item with the same label. */
  addASRSubtitle(label: string) {
    const existing = this.subtitleItems.findIndex(
      (item) => item.from === 'asr' && item.label === label,
    )
    if (existing !== -1) this.subtitleItems.splice(existing, 1)
    const subtitleItem: SubtitleItem = { label, value: label, from: 'asr' }
    this.subtitleItems.push(subtitleItem)
    this.setSubtitleDataCache(subtitleItem, { rows: [] })
    return subtitleItem
  }

  setASRRows(subtitleItem: SubtitleItem, rows: SubtitleRow[]) {
    this.setSubtitleDataCache(subtitleItem, { rows })
    // MobX stores an observable copy, so compare by identity fields.
    const now = this.nowSubtitleItem
    if (
      !now ||
      now.from !== subtitleItem.from ||
      now.label !== subtitleItem.label
    )
      return
    if (!this.video) return
    // Swap rows in place so the subtitle keeps showing while transcription continues.
    this.videoUnListen()
    this.rows = [...rows]
    this.rowIndex = 0
    this.listenVideoEvents()
    this.video.dispatchEvent(new Event('timeupdate'))
  }

  async addWebQuerySubtitle(config: { selector: string }) {
    const label = config.selector

    // 该模式不能cache
    const subtitleItem: SubtitleItem = { label, value: label, from: 'webQuery' }
    this.subtitleItems.push(subtitleItem)
    // this.useSubtitle(subtitleItem)
    return subtitleItem
  }

  protected listenVideoEvents(video = this.video) {
    if (!video) throw Error(ERROR_MSG.unInitVideoEl)
    // 先清理旧监听，防重复绑定
    this.videoUnListen()
    // webQuery 字幕不監聽視頻事件
    if (this.nowSubtitleItem?.from === 'webQuery') return

    const activeRowEndTimes = new Map<SubtitleRow, number>()

    const handleTimeUpdate = () => {
      const cTime = video.currentTime

      // 檢查已激活的行是否需要離開
      for (const [row, _endTime] of activeRowEndTimes) {
        if (row.endTime <= cTime) {
          this.emit('row-leave', row)
          this.activeRows.delete(row)
          activeRowEndTimes.delete(row)
        }
      }

      // 掃描新的行進入
      while (this.rowIndex < this.rows.length) {
        const row = this.rows[this.rowIndex]
        if (row.endTime <= cTime) {
          this.rowIndex++
          continue
        }
        if (row.startTime > cTime) {
          break
        }
        this.rowIndex++
        // 觸發enter
        this.emit('row-enter', row)
        this.activeRows.add(row)
        activeRowEndTimes.set(row, row.endTime)
      }
    }

    const clearActiveRows = () => {
      for (const [row] of activeRowEndTimes) {
        this.emit('row-leave', row)
        this.activeRows.delete(row)
      }
      activeRowEndTimes.clear()
    }

    const mainUnListen = addEventListener(video, (video) => {
      video.addEventListener('timeupdate', handleTimeUpdate)

      // 跳進度條就重置所有字幕
      video.addEventListener('seeked', () => {
        clearActiveRows()
        this.rowIndex = 0
        handleTimeUpdate()
      })
    })

    this.videoUnListen = () => {
      mainUnListen()
      clearActiveRows()
    }
  }

  protected setSubtitleDataCache(
    subtitleItem: SubtitleItem,
    subtitleData: SubtitleData,
  ) {
    this.subtitleCache.set(
      `${subtitleItem.from}-${subtitleItem.label}`,
      subtitleData,
    )
  }
  protected getSubtitleDataCache(
    subtitleItem: SubtitleItem,
  ): SubtitleData | null {
    return (
      this.subtitleCache.get(`${subtitleItem.from}-${subtitleItem.label}`) ??
      null
    )
  }

  updateVideo(video: HTMLVideoElement) {
    this.videoUnListen()
    this.video = video
    this.listenVideoEvents(video)
  }

  async useSubtitle(subtitleItem: SubtitleItem) {
    runInAction(() => {
      this.nowSubtitleItem = subtitleItem
    })
  }

  protected async autoloadSubtitle() {
    const nowSubtitleItem = this.nowSubtitleItem
    const translateService = this.translateService
    const translateMode = this.translateMode
    if (!nowSubtitleItem) return
    this.resetSubtitleState()
    this.activeSubtitleLabel = nowSubtitleItem.label
    const subtitleItemsValue = nowSubtitleItem.value

    const translateServiceFn = (() => {
      switch (translateService) {
        case TranslateService.Google:
          return (texts: string[]) => googleTranslate(texts, getNowLang())
        case TranslateService.Bing:
          return (texts: string[]) => bingTranslate(texts, getNowLang())
        default:
          return (texts: string[]) => Promise.resolve(texts)
      }
    })()

    switch (nowSubtitleItem.from) {
      case 'webQuery': {
        let lastRows: SubtitleRow[] = []
        const unmonitor = monitorSubtitleChanges(
          dq1(nowSubtitleItem.value, window.top?.document)!,
          (nowTexts) => {
            lastRows.forEach((row) => {
              this.emit('row-leave', row)
            })
            // if (!nowTexts.length) {
            //   lastRows.forEach((row) => {
            //     this.emit('row-leave', row)
            //   })
            //   lastRows.length = 0
            //   return
            // }

            const nowRows: SubtitleRow[] = nowTexts.map((text, i) => {
              const data = {
                startTime: this.video?.currentTime ?? 0,
                endTime: 999999,
                id: new Date().getTime() + '-' + i,
                text,
                translatedText: '...',
              }

              translateServiceFn([text]).then(([translatedText]) => {
                data.translatedText = translatedText
                this.emit('row-update', data)
              })

              return data
            })

            nowRows.forEach((row) => {
              this.emit('row-enter', row)
            })
            lastRows = nowRows
          },
        )
        this.once('reset', () => {
          unmonitor()
        })
        break
      }
      case 'api':
      case 'file':
      case 'asr': {
        const [err, subtitleRows] = await tryCatch(() => {
          const cache = this.getSubtitleDataCache(nowSubtitleItem)
          if (cache) return cache.rows
          return this.loadSubtitle(subtitleItemsValue)
        })

        // ASR rows may still be empty while the first chunk is transcribing.
        const allowEmpty = nowSubtitleItem.from === 'asr'
        if (err || !subtitleRows || (!subtitleRows.length && !allowEmpty)) {
          toast.error(t('error.subtitleLoad'))
          return
        }

        let subtitleData: { rows: SubtitleRow[] } = { rows: subtitleRows }

        if (this.translateMode !== TranslateMode.none) {
          const loadingId = toast.loading(t('subtitleTranslate.translating'))
          const [err, translatedTexts] = await tryCatch(() =>
            translateServiceFn(subtitleRows.map((row) => row.text)),
          )
          toast.dismiss(loadingId)
          if (!err) {
            subtitleData = {
              rows: subtitleRows.map((d, i) => {
                return {
                  ...d,
                  translatedText: translatedTexts[i],
                }
              }),
            }
          } else {
            toast.error(t('error.translateFail'))
            this.emit('error', {
              type: 'translate',
              text: t('error.translateFail'),
            })
          }
        }

        if (subtitleData) {
          this.rows = [...subtitleData.rows]
          this.setSubtitleDataCache(nowSubtitleItem, subtitleData)
        }
        break
      }
    }

    this.listenVideoEvents()
    this.showSubtitle = true
  }

  async loadSubtitle(value: string): Promise<SubtitleRow[]> {
    return []
  }

  reset() {
    this.subtitleItems.length = 0
    this.subtitleCache.clear()
    this.resetSubtitleState()
    this.emit('reset')
  }

  resetSubtitleState() {
    // this.unListenRows()
    this.videoUnListen()
    this.rows.length = 0
    this.rowIndex = 0
    this.activeRows.clear()
    this.activeSubtitleLabel = ''
    this.showSubtitle = false
  }
}

export class CommonSubtitleManager extends SubtitleManager {
  constructor() {
    super()
  }
  override async loadSubtitle(value: string): Promise<SubtitleRow[]> {
    return []
  }
}

export default SubtitleManager
