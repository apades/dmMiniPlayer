import { ALIGNER_FILE, alignerStorePath } from '@root/shared/STT'
import type { ModelFileStore } from '../STT/modelStore'
import { createSession, int64Tensor, ort } from './ort'
import { fixTimestamps, splitAlignWords, type TimedWord } from './text'
import type { Qwen3Tokenizer } from './tokenizer'

/** `<timestamp>` token of Qwen3-ForcedAligner; each word is followed by two of them. */
const TIMESTAMP_TOKEN = 151705
const TIMESTAMP_SEGMENT_MS = 80

/**
 * Qwen3-ForcedAligner-0.6B ONNX (Chris-Kode export, mel computed in-graph).
 * Inputs `samples` [N] f32 16 kHz and `text_ids` [T] i64, output `classes` [T] i64.
 */
export class Qwen3ForcedAligner {
  private constructor(
    private session: ort.InferenceSession,
    private tokenizer: Qwen3Tokenizer,
  ) {}

  static async load(
    store: ModelFileStore,
    tokenizer: Qwen3Tokenizer,
    onLoading: (file: string) => void,
  ) {
    onLoading(ALIGNER_FILE.model)
    const model = await store.read(alignerStorePath(ALIGNER_FILE.model))
    const { session } = await createSession(new Uint8Array(model))
    return new Qwen3ForcedAligner(session, tokenizer)
  }

  /** Word timings in seconds relative to the start of `samples`. */
  async align(samples: Float32Array, text: string): Promise<TimedWord[]> {
    const words = splitAlignWords(text)
    if (!words.length) return []

    const ids: number[] = []
    for (const word of words) {
      ids.push(...this.tokenizer.encode(word), TIMESTAMP_TOKEN, TIMESTAMP_TOKEN)
    }

    const output = await this.session.run({
      samples: new ort.Tensor('float32', samples, [samples.length]),
      text_ids: int64Tensor(ids, [ids.length]),
    })
    const classes = output.classes.data as BigInt64Array

    const stamps: number[] = []
    ids.forEach((id, i) => {
      if (id === TIMESTAMP_TOKEN)
        stamps.push(Number(classes[i]) * TIMESTAMP_SEGMENT_MS)
    })
    const fixed = fixTimestamps(stamps)
    return words.map((text, i) => ({
      text,
      start: fixed[i * 2] / 1000,
      end: fixed[i * 2 + 1] / 1000,
    }))
  }

  async release() {
    await this.session.release()
  }
}
