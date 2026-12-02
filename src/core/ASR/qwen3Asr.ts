import { ASR_FILE, asrStorePath, type STTEngine } from '@root/shared/STT'
import type { ModelFileStore } from '../STT/modelStore'
import { resolveAsrLanguage, type AsrLanguage } from './language'
import { encoderOutputLength, logMelSpectrogram, N_MELS } from './mel'
import { createSession, int64Tensor, ort } from './ort'
import { fixRepetitions, stripLanguagePrefix } from './text'
import { Qwen3Tokenizer } from './tokenizer'

type AsrConfig = {
  decoder: { hidden_size: number; vocab_size: number }
  special_tokens: {
    eos_token_ids: number[]
    im_start_token_id: number
    im_end_token_id: number
    audio_start_token_id: number
    audio_end_token_id: number
    audio_pad_token_id: number
    asr_text_token_id: number
  }
  embed_tokens_dtype?: 'float16' | 'float32'
}

const MAX_NEW_TOKENS = 512

const decoder = new TextDecoder()

function halfToFloat(h: number) {
  const sign = h & 0x8000 ? -1 : 1
  const exp = (h >> 10) & 0x1f
  const frac = h & 0x3ff
  if (exp === 0) return sign * 2 ** -14 * (frac / 1024)
  if (exp === 31) return frac ? NaN : sign * Infinity
  return sign * 2 ** (exp - 15) * (1 + frac / 1024)
}

function argmaxRow(data: Float32Array, row: number, width: number) {
  let best = 0
  let bestValue = -Infinity
  const base = row * width
  for (let i = 0; i < width; i++) {
    const v = data[base + i]
    if (v > bestValue) {
      bestValue = v
      best = i
    }
  }
  return best
}

export type AsrResult = { language: string; text: string }

/**
 * Qwen3-ASR ONNX export by andrewleech (encoder + split decoder_init/decoder_step).
 * Port of transcribe-rs `onnx/qwen3/model.rs`.
 */
export class Qwen3AsrModel {
  /** Role words are tokenized rather than hard-coded; published constants have been wrong. */
  private roleTokens: Record<
    'system' | 'user' | 'assistant' | 'newline',
    number[]
  >

  private constructor(
    private config: AsrConfig,
    readonly tokenizer: Qwen3Tokenizer,
    private encoder: ort.InferenceSession,
    private decoderInit: ort.InferenceSession,
    private decoderStep: ort.InferenceSession,
    private embedTokens: Uint16Array | Float32Array,
  ) {
    this.roleTokens = {
      system: tokenizer.encode('system'),
      user: tokenizer.encode('user'),
      assistant: tokenizer.encode('assistant'),
      newline: tokenizer.encode('\n'),
    }
  }

  static async load(
    store: ModelFileStore,
    engine: STTEngine,
    onLoading: (file: string) => void,
  ) {
    const read = async (file: string) => {
      onLoading(file)
      return store.read(asrStorePath(engine, file))
    }
    const config = JSON.parse(
      decoder.decode(await read(ASR_FILE.config)),
    ) as AsrConfig
    const tokenizer = await Qwen3Tokenizer.fromBuffer(
      await read(ASR_FILE.tokenizer),
    )

    const { session: encoder } = await createSession(
      await read(ASR_FILE.encoder),
    )

    // Both decoder graphs reference the same external weights file by name.
    const weights = await read(ASR_FILE.decoderWeights)
    const externalData = [{ path: ASR_FILE.decoderWeights, data: weights }]
    const kvOutputs = ['present_keys', 'present_values']
    const { session: decoderInit } = await createSession(
      await read(ASR_FILE.decoderInit),
      { externalData, gpuOutputs: kvOutputs },
    )
    const { session: decoderStep } = await createSession(
      await read(ASR_FILE.decoderStep),
      { externalData, gpuOutputs: kvOutputs },
    )

    const embedBuffer = await read(ASR_FILE.embedTokens)
    const embedTokens =
      config.embed_tokens_dtype === 'float32'
        ? new Float32Array(
            embedBuffer.buffer,
            embedBuffer.byteOffset,
            embedBuffer.byteLength / Float32Array.BYTES_PER_ELEMENT,
          )
        : new Uint16Array(
            embedBuffer.buffer,
            embedBuffer.byteOffset,
            embedBuffer.byteLength / Uint16Array.BYTES_PER_ELEMENT,
          )

    return new Qwen3AsrModel(
      config,
      tokenizer,
      encoder,
      decoderInit,
      decoderStep,
      embedTokens,
    )
  }

  private embed(token: number) {
    const hidden = this.config.decoder.hidden_size
    const out = new Float32Array(hidden)
    const base = token * hidden
    if (this.embedTokens instanceof Float32Array) {
      out.set(this.embedTokens.subarray(base, base + hidden))
    } else {
      for (let i = 0; i < hidden; i++)
        out[i] = halfToFloat(this.embedTokens[base + i])
    }
    return new ort.Tensor('float32', out, [1, 1, hidden])
  }

  /**
   * `<|im_start|>system\n<|im_end|>\n<|im_start|>user\n<|audio_start|>…<|audio_end|><|im_end|>\n<|im_start|>assistant\n`
   * A forced language appends `language {Name}<asr_text>`, matching Qwen3-ASR `_build_text_prompt`.
   */
  private buildPrompt(audioTokens: number, language?: AsrLanguage) {
    const st = this.config.special_tokens
    const { system, user, assistant, newline } = this.roleTokens
    const ids = [
      st.im_start_token_id,
      ...system,
      ...newline,
      st.im_end_token_id,
      ...newline,
      st.im_start_token_id,
      ...user,
      ...newline,
      st.audio_start_token_id,
      ...new Array<number>(audioTokens).fill(st.audio_pad_token_id),
      st.audio_end_token_id,
      st.im_end_token_id,
      ...newline,
      st.im_start_token_id,
      ...assistant,
      ...newline,
    ]
    if (language) {
      ids.push(
        ...this.tokenizer.encode(`language ${language}`),
        st.asr_text_token_id,
      )
    }
    return ids
  }

  async transcribe(
    samples: Float32Array,
    options: { language?: string; signal?: AbortSignal } = {},
  ): Promise<AsrResult> {
    const language = resolveAsrLanguage(options.language)
    const signal = options.signal
    const mel = logMelSpectrogram(samples)
    if (encoderOutputLength(mel.frames) === 0) {
      return { language: language ?? '', text: '' }
    }

    const encoded = await this.encoder.run({
      mel: new ort.Tensor('float32', mel.data, [1, N_MELS, mel.frames]),
    })
    const audioFeatures = encoded.audio_features
    const audioTokens = audioFeatures.dims[1]

    const st = this.config.special_tokens
    const vocab = this.config.decoder.vocab_size
    const prompt = this.buildPrompt(audioTokens, language)
    const audioOffset = prompt.indexOf(st.audio_pad_token_id)

    const init = await this.decoderInit.run({
      input_ids: int64Tensor(prompt, [1, prompt.length]),
      position_ids: int64Tensor(
        prompt.map((_, i) => i),
        [1, prompt.length],
      ),
      audio_features: audioFeatures,
      audio_offset: int64Tensor([audioOffset], [1]),
    })
    const initLogits = init.logits
    let token = argmaxRow(
      initLogits.data as Float32Array,
      initLogits.dims[1] - 1,
      vocab,
    )
    let keys = init.present_keys
    let values = init.present_values

    const tokens = [token]
    let position = prompt.length
    try {
      while (
        !st.eos_token_ids.includes(token) &&
        tokens.length < MAX_NEW_TOKENS
      ) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        const step = await this.decoderStep.run({
          input_embeds: this.embed(token),
          position_ids: int64Tensor([position], [1, 1]),
          past_keys: keys,
          past_values: values,
        })
        keys.dispose()
        values.dispose()
        keys = step.present_keys
        values = step.present_values
        token = argmaxRow(step.logits.data as Float32Array, 0, vocab)
        tokens.push(token)
        position++
      }
    } finally {
      keys.dispose()
      values.dispose()
    }

    return this.parseOutput(tokens, language)
  }

  /**
   * Unforced output is `language <Name><asr_text><transcription><eos>`.
   * A forced language is already in the prompt, so the decode is transcription text only.
   */
  private parseOutput(tokens: number[], language?: AsrLanguage): AsrResult {
    const st = this.config.special_tokens
    const eosReached = st.eos_token_ids.includes(tokens[tokens.length - 1])
    const body = eosReached ? tokens.slice(0, -1) : tokens
    if (language) {
      const sep = body.indexOf(st.asr_text_token_id)
      const textTokens = sep === -1 ? body : body.slice(sep + 1)
      return {
        language,
        text: fixRepetitions(this.tokenizer.decode(textTokens)).trim(),
      }
    }
    const sep = body.indexOf(st.asr_text_token_id)
    if (sep === -1) {
      // A finished output without <asr_text> is int4 noise on non-speech audio.
      if (eosReached) return { language: '', text: '' }
      return stripLanguagePrefix(fixRepetitions(this.tokenizer.decode(body)))
    }
    const detected = stripLanguagePrefix(
      this.tokenizer.decode(body.slice(0, sep)),
    ).language
    const text = fixRepetitions(
      this.tokenizer.decode(body.slice(sep + 1)),
    ).trim()
    return { language: detected, text }
  }

  async release() {
    await Promise.all([
      this.encoder.release(),
      this.decoderInit.release(),
      this.decoderStep.release(),
    ])
  }
}
