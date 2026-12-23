import { parse as htmlParser } from 'node-html-parser'
import type { SubtitleRow } from '../types'

const BR_TAG = /<br\s*\/?>/gi
const VTT_CUE_SPLIT = /\s+-->\s+/
const CLOCK_TIME = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/
const SECOND_TIME = /^(\d+(?:\.\d+)?)s$/

function parseTimedTextTime(raw: string): number {
  const time = raw.trim()
  const seconds = time.match(SECOND_TIME)
  if (seconds) return Number(seconds[1])

  const clock = time.match(CLOCK_TIME)
  if (!clock) return 0
  const hours = Number(clock[1] || 0)
  const minutes = Number(clock[2])
  const secs = Number(clock[3])
  const ms = Number((clock[4] || '0').padEnd(3, '0'))
  return hours * 3600 + minutes * 60 + secs + ms / 1000
}

function toRow(id: number, startTime: number, endTime: number, text: string) {
  const clean = htmlParser(text.replace(BR_TAG, '\n')).text.trim()
  if (!clean) return null
  return {
    id: String(id),
    startTime,
    endTime,
    text: clean,
    htmlText: `<p>${clean}</p>`,
  } satisfies SubtitleRow
}

function parseVtt(content: string): SubtitleRow[] {
  const rows: SubtitleRow[] = []
  const blocks = content.replace(/\r/g, '').split(/\n{2,}/)
  let id = 0
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trimEnd())
    const timeIdx = lines.findIndex((line) => line.includes('-->'))
    if (timeIdx < 0) continue
    const [startRaw, endRaw] = lines[timeIdx].split(VTT_CUE_SPLIT)
    if (!startRaw || !endRaw) continue
    const text = lines
      .slice(timeIdx + 1)
      .join('\n')
      .trim()
    const row = toRow(
      ++id,
      parseTimedTextTime(startRaw),
      parseTimedTextTime(endRaw.trim().split(/\s+/)[0]),
      text,
    )
    if (row) rows.push(row)
  }
  return rows
}

function parseTtml(content: string): SubtitleRow[] {
  const root = htmlParser(content)
  const rows: SubtitleRow[] = []
  let id = 0
  for (const p of root.querySelectorAll('p')) {
    const begin = p.getAttribute('begin')
    const end = p.getAttribute('end')
    if (!begin || !end) continue
    const text = htmlParser(p.innerHTML.replace(BR_TAG, '\n')).text
    const row = toRow(
      ++id,
      parseTimedTextTime(begin),
      parseTimedTextTime(end),
      text,
    )
    if (row) rows.push(row)
  }
  return rows
}

export default function parseNetflixTimedText(content: string): SubtitleRow[] {
  const text = content.replace(/^\uFEFF/, '').trim()
  if (text.startsWith('<') || text.includes('<tt')) return parseTtml(text)
  return parseVtt(text)
}
