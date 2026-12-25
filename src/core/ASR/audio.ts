import { HOP_LENGTH, SAMPLE_RATE } from './mel'

export type AudioChunk = {
  /** Start time in seconds within the full audio */
  offset: number
  /** Real (unpadded) duration in seconds */
  duration: number
  samples: Float32Array
}

/** Chunks stay well under the forced aligner's 180 s limit and the encoder's tested range. */
const MAX_CHUNK_SEC = 30
const SEARCH_EXPAND_SEC = 5
const ENERGY_WINDOW_SEC = 0.1
const MIN_CHUNK_SEC = 0.5

/** Decode any browser-supported audio container into 16 kHz mono samples. */
export async function decodeToMono16k(buffer: ArrayBuffer) {
  const ctx = new OfflineAudioContext({
    numberOfChannels: 1,
    length: 1,
    sampleRate: SAMPLE_RATE,
  })
  const decoded = await ctx.decodeAudioData(buffer)
  const out = new Float32Array(decoded.length)
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const channel = decoded.getChannelData(c)
    for (let i = 0; i < out.length; i++) out[i] += channel[i]
  }
  if (decoded.numberOfChannels > 1) {
    for (let i = 0; i < out.length; i++) out[i] /= decoded.numberOfChannels
  }
  return out
}

/** Index of the quietest point in [left, right), found with a sliding energy window. */
function quietestPoint(
  samples: Float32Array,
  left: number,
  right: number,
  win: number,
) {
  if (right - left <= win) return left + Math.floor((right - left) / 2)
  let sum = 0
  for (let i = left; i < left + win; i++) sum += Math.abs(samples[i])
  let best = sum
  let bestStart = left
  for (let i = left + win; i < right; i++) {
    sum += Math.abs(samples[i]) - Math.abs(samples[i - win])
    if (sum < best) {
      best = sum
      bestStart = i - win + 1
    }
  }
  let point = bestStart
  for (let i = bestStart; i < bestStart + win; i++) {
    if (Math.abs(samples[i]) < Math.abs(samples[point])) point = i
  }
  return point
}

function padChunk(samples: Float32Array) {
  const minLength = Math.ceil(MIN_CHUNK_SEC * SAMPLE_RATE)
  // The aligner requires a whole number of hops.
  const length =
    Math.ceil(Math.max(samples.length, minLength) / HOP_LENGTH) * HOP_LENGTH
  if (length === samples.length) return samples
  const padded = new Float32Array(length)
  padded.set(samples)
  return padded
}

/** Port of qwen_asr split_audio_into_chunks: cut near MAX_CHUNK_SEC at the quietest nearby point. */
export function splitAudio(samples: Float32Array): AudioChunk[] {
  const maxLength = MAX_CHUNK_SEC * SAMPLE_RATE
  const expand = SEARCH_EXPAND_SEC * SAMPLE_RATE
  const win = Math.max(4, Math.floor(ENERGY_WINDOW_SEC * SAMPLE_RATE))
  const chunks: AudioChunk[] = []

  let start = 0
  while (samples.length - start > maxLength) {
    const cut = start + maxLength
    const left = Math.max(start, cut - expand)
    const right = Math.min(samples.length, cut + expand)
    const boundary = Math.min(
      Math.max(quietestPoint(samples, left, right, win), start + 1),
      samples.length,
    )
    const piece = samples.subarray(start, boundary)
    chunks.push({
      offset: start / SAMPLE_RATE,
      duration: piece.length / SAMPLE_RATE,
      samples: padChunk(piece),
    })
    start = boundary
  }
  const tail = samples.subarray(start)
  if (tail.length > 0) {
    chunks.push({
      offset: start / SAMPLE_RATE,
      duration: tail.length / SAMPLE_RATE,
      samples: padChunk(tail),
    })
  }
  return chunks
}
