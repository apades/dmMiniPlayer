import type { SubtitleRow } from '@root/core/SubtitleManager/types'

export type TimedWord = { text: string; start: number; end: number }

const KEPT_CHAR = /[\p{L}\p{N}']/u
const WHITESPACE = /\s+/
const KANA = /[\u3040-\u30ff\u31f0-\u31ff]/u
const STRONG_BREAK = /[。！？!?;；…]|\.(?:\s|$)/
const WEAK_BREAK = /[，,、:：]/
const TRAILING_WEAK = /[\s，,、:：]+$/
const LANGUAGE_PREFIX = /^language\s+([A-Za-z]+)/

/** Display width: CJK counts double so mixed rows wrap at a similar width. */
const MAX_ROW_UNITS = 42
const MIN_WEAK_BREAK_UNITS = 18
const MAX_WORD_GAP = 1.2
const MIN_ROW_DURATION = 0.4

function isCjk(ch: string) {
  const code = ch.codePointAt(0) ?? 0
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x20000 && code <= 0x2ceaf) ||
    (code >= 0xf900 && code <= 0xfaff)
  )
}

function isKept(ch: string) {
  return KEPT_CHAR.test(ch)
}

function charUnits(ch: string) {
  return isCjk(ch) || KANA.test(ch) ? 2 : 1
}

function textUnits(text: string) {
  let units = 0
  for (const ch of text) units += charUnits(ch)
  return units
}

/**
 * Split text into the aligner's units, following Qwen3ForceAlignProcessor:
 * CJK characters stand alone, other runs are cleaned to letters/digits/apostrophes.
 * Japanese kana is split per character as an approximation of the official nagisa tokenizer.
 */
export function splitAlignWords(text: string) {
  const words: string[] = []
  for (const segment of text.split(WHITESPACE)) {
    let buffer = ''
    const flush = () => {
      if (buffer) words.push(buffer)
      buffer = ''
    }
    for (const ch of segment) {
      if (isCjk(ch) || KANA.test(ch)) {
        flush()
        words.push(ch)
      } else if (isKept(ch)) {
        buffer += ch
      } else {
        flush()
      }
    }
    flush()
  }
  return words
}

/** Parse `language Chinese<asr_text>...` style output when the separator token was lost. */
export function stripLanguagePrefix(text: string) {
  const match = text.match(LANGUAGE_PREFIX)
  if (!match) return { language: '', text: text.trim() }
  return { language: match[1], text: text.slice(match[0].length).trim() }
}

/** Port of qwen_asr detect_and_fix_repetitions: collapses runaway repeats from greedy decoding. */
export function fixRepetitions(text: string, threshold = 20): string {
  const chars = Array.from(text)
  const collapsed: string[] = []
  for (let i = 0; i < chars.length;) {
    let count = 1
    while (i + count < chars.length && chars[i + count] === chars[i]) count++
    collapsed.push(
      count > threshold ? chars[i] : chars.slice(i, i + count).join(''),
    )
    i += count
  }
  const s = collapsed.join('')

  const maxPattern = 20
  const n = s.length
  if (n < threshold * 2) return s
  for (let i = 0; i <= n - threshold * 2; i++) {
    for (let k = 1; k <= maxPattern && i + k * threshold <= n; k++) {
      const pattern = s.slice(i, i + k)
      let repeats = 1
      while (
        repeats < threshold &&
        s.slice(i + repeats * k, i + (repeats + 1) * k) === pattern
      ) {
        repeats++
      }
      if (repeats < threshold) continue
      let end = i + threshold * k
      while (end + k <= n && s.slice(end, end + k) === pattern) end += k
      return s.slice(0, i) + pattern + fixRepetitions(s.slice(end), threshold)
    }
  }
  return s
}

/** Port of Qwen3ForceAlignProcessor.fix_timestamp: repair out-of-order times via LIS. */
export function fixTimestamps(data: number[]) {
  const n = data.length
  if (n === 0) return []
  const dp = new Array(n).fill(1)
  const parent = new Array(n).fill(-1)
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (data[j] <= data[i] && dp[j] + 1 > dp[i]) {
        dp[i] = dp[j] + 1
        parent[i] = j
      }
    }
  }
  let idx = dp.indexOf(Math.max(...dp))
  const normal = new Array(n).fill(false)
  while (idx !== -1) {
    normal[idx] = true
    idx = parent[idx]
  }

  const result = [...data]
  const leftOf = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (normal[k]) return result[k]
    return undefined
  }
  const rightOf = (j: number) => {
    for (let k = j; k < n; k++) if (normal[k]) return result[k]
    return undefined
  }
  for (let i = 0; i < n;) {
    if (normal[i]) {
      i++
      continue
    }
    let j = i
    while (j < n && !normal[j]) j++
    const left = leftOf(i)
    const right = rightOf(j)
    const count = j - i
    for (let k = i; k < j; k++) {
      if (left === undefined) result[k] = right ?? 0
      else if (right === undefined) result[k] = left
      else if (count <= 2) result[k] = k - (i - 1) <= j - k ? left : right
      else result[k] = left + ((right - left) / (count + 1)) * (k - i + 1)
    }
    i = j
  }
  return result.map((v) => Math.round(v))
}

/** Spread words evenly across a time span. Used before forced alignment is available. */
export function estimateWordTimes(
  words: string[],
  start: number,
  end: number,
): TimedWord[] {
  const total = words.reduce((sum, w) => sum + textUnits(w), 0) || 1
  const span = Math.max(end - start, 0)
  let cursor = start
  return words.map((text) => {
    const duration = (span * textUnits(text)) / total
    const word = { text, start: cursor, end: cursor + duration }
    cursor += duration
    return word
  })
}

type WordSpan = TimedWord & { from: number; to: number; after: string }

/** Map aligned words back onto the original text so punctuation decides row breaks. */
function locateWords(text: string, words: TimedWord[]): WordSpan[] {
  const chars = Array.from(text)
  const spans: WordSpan[] = []
  let wi = 0
  let ci = 0
  let offset = 0
  let current: WordSpan | null = null
  for (const ch of chars) {
    const word = words[wi]
    const wordChars = word ? Array.from(word.text) : []
    if (word && isKept(ch) && wordChars[ci] === ch) {
      if (ci === 0) {
        current = { ...word, from: offset, to: offset, after: '' }
        spans.push(current)
      }
      ci++
      current!.to = offset + ch.length
      if (ci === wordChars.length) {
        wi++
        ci = 0
      }
    } else if (current) {
      current.after += ch
    }
    offset += ch.length
  }
  return spans
}

/** Group timed words into subtitle rows, breaking on punctuation, length and pauses. */
export function buildRows(
  text: string,
  words: TimedWord[],
  idPrefix: string,
): SubtitleRow[] {
  const spans = locateWords(text, words)
  const rows: SubtitleRow[] = []
  let first = 0

  const push = (last: number) => {
    const head = spans[first]
    const tail = spans[last]
    const rowText =
      text.slice(head.from, tail.to) + tail.after.replace(TRAILING_WEAK, '')
    const cleaned = rowText.trim()
    if (cleaned) {
      rows.push({
        id: `${idPrefix}-${rows.length}`,
        startTime: head.start,
        endTime: Math.max(tail.end, head.start + MIN_ROW_DURATION),
        text: cleaned,
      })
    }
    first = last + 1
  }

  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]
    const next = spans[i + 1]
    if (!next) {
      push(i)
      break
    }
    const units = textUnits(text.slice(spans[first].from, span.to))
    const nextUnits = textUnits(text.slice(spans[first].from, next.to))
    if (
      STRONG_BREAK.test(span.after) ||
      (WEAK_BREAK.test(span.after) && units >= MIN_WEAK_BREAK_UNITS) ||
      nextUnits > MAX_ROW_UNITS ||
      next.start - span.end > MAX_WORD_GAP
    ) {
      push(i)
    }
  }
  return rows
}
