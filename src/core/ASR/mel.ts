/**
 * Whisper-compatible log-mel spectrogram, matching WhisperFeatureExtractor:
 * 16 kHz, 128 Slaney mel bins, n_fft=400, hop=160, periodic Hann window,
 * reflect padding, last STFT frame dropped.
 */

export const SAMPLE_RATE = 16000
export const HOP_LENGTH = 160
const N_FFT = 400
const N_BINS = N_FFT / 2 + 1
export const N_MELS = 128
const F_MAX = 8000

let tables: {
  window: Float64Array
  cos: Float64Array
  sin: Float64Array
  /** Per mel bin: first FFT bin index and its weights */
  filters: { start: number; weights: Float64Array }[]
} | null = null

function slaneyHzToMel(hz: number) {
  const fSp = 200 / 3
  const minLogHz = 1000
  const minLogMel = minLogHz / fSp
  const logStep = Math.log(6.4) / 27
  return hz < minLogHz
    ? hz / fSp
    : minLogMel + Math.log(hz / minLogHz) / logStep
}

function slaneyMelToHz(mel: number) {
  const fSp = 200 / 3
  const minLogHz = 1000
  const minLogMel = minLogHz / fSp
  const logStep = Math.log(6.4) / 27
  return mel < minLogMel
    ? mel * fSp
    : minLogHz * Math.exp((mel - minLogMel) * logStep)
}

function buildTables() {
  const window = new Float64Array(N_FFT)
  for (let i = 0; i < N_FFT; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / N_FFT))
  }

  // Real DFT basis. N_FFT=400 is not a power of two, and a direct DFT over
  // 201 bins is fast enough for 30 s chunks.
  const cos = new Float64Array(N_BINS * N_FFT)
  const sin = new Float64Array(N_BINS * N_FFT)
  for (let k = 0; k < N_BINS; k++) {
    for (let n = 0; n < N_FFT; n++) {
      const angle = (2 * Math.PI * k * n) / N_FFT
      cos[k * N_FFT + n] = Math.cos(angle)
      sin[k * N_FFT + n] = Math.sin(angle)
    }
  }

  const melMin = slaneyHzToMel(0)
  const melMax = slaneyHzToMel(F_MAX)
  const hzPoints = Array.from({ length: N_MELS + 2 }, (_, i) =>
    slaneyMelToHz(melMin + ((melMax - melMin) * i) / (N_MELS + 1)),
  )
  const filters = Array.from({ length: N_MELS }, (_, m) => {
    const left = hzPoints[m]
    const center = hzPoints[m + 1]
    const right = hzPoints[m + 2]
    const enorm = 2 / (right - left)
    const weights: number[] = []
    let start = -1
    for (let k = 0; k < N_BINS; k++) {
      const freq = (k * SAMPLE_RATE) / N_FFT
      let w = 0
      if (freq > left && freq < center)
        w = (enorm * (freq - left)) / (center - left)
      else if (freq >= center && freq < right)
        w = (enorm * (right - freq)) / (right - center)
      if (w === 0 && start === -1) continue
      if (start === -1) start = k
      weights.push(w)
    }
    return { start: Math.max(start, 0), weights: Float64Array.from(weights) }
  })

  return { window, cos, sin, filters }
}

function reflectAt(audio: Float32Array, index: number) {
  const n = audio.length
  if (index < 0) return audio[-index]
  if (index >= n) return audio[2 * n - 2 - index]
  return audio[index]
}

/** Returns `[N_MELS * frames]` in row-major `[mel][frame]` order, ready for `[1, 128, frames]`. */
export function logMelSpectrogram(audio: Float32Array) {
  if (audio.length <= N_FFT / 2) return { data: new Float32Array(0), frames: 0 }
  tables ??= buildTables()
  const { window, cos, sin, filters } = tables

  const stftFrames = Math.floor(audio.length / HOP_LENGTH) + 1
  const frames = stftFrames - 1
  const logSpec = new Float32Array(N_MELS * frames)
  const frame = new Float64Array(N_FFT)
  const power = new Float64Array(N_BINS)
  let globalMax = -Infinity

  for (let t = 0; t < frames; t++) {
    const offset = t * HOP_LENGTH - N_FFT / 2
    for (let i = 0; i < N_FFT; i++) {
      frame[i] = reflectAt(audio, offset + i) * window[i]
    }
    for (let k = 0; k < N_BINS; k++) {
      let re = 0
      let im = 0
      const base = k * N_FFT
      for (let n = 0; n < N_FFT; n++) {
        re += frame[n] * cos[base + n]
        im += frame[n] * sin[base + n]
      }
      power[k] = re * re + im * im
    }
    for (let m = 0; m < N_MELS; m++) {
      const { start, weights } = filters[m]
      let sum = 0
      for (let j = 0; j < weights.length; j++)
        sum += weights[j] * power[start + j]
      const value = Math.log10(Math.max(sum, 1e-10))
      logSpec[m * frames + t] = value
      if (value > globalMax) globalMax = value
    }
  }

  const floor = globalMax - 8
  for (let i = 0; i < logSpec.length; i++) {
    logSpec[i] = (Math.max(logSpec[i], floor) + 4) / 4
  }
  return { data: logSpec, frames }
}

/** Encoder output length for a mel frame count: 13 tokens per 100-frame window. */
export function encoderOutputLength(melFrames: number) {
  let t = Math.ceil((melFrames % 100) / 2)
  t = Math.ceil(t / 2)
  t = Math.ceil(t / 2)
  return t + Math.floor(melFrames / 100) * 13
}
