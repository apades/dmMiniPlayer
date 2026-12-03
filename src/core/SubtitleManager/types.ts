export type SubtitleItem = {
  label: string
  value: string
  from: 'file' | 'api' | 'webQuery' | 'asr'
}

export type SubtitleRow = {
  id: string

  startTime: number
  endTime: number

  translatedText?: string

  text: string
  /**给Html用的 */
  htmlText?: string

  x?: number
  y?: number
}

export type SubtitleManagerEvents = {
  'row-enter': SubtitleRow
  'row-leave': SubtitleRow
  'row-update': SubtitleRow
  reset: void
  error: {
    type: 'translate' | 'parse' | 'other'
    text: string
  }
  initing: void
  initd: void
}
