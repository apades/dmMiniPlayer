/** Byte-level BPE tokenizer (Qwen2 family) built from a HuggingFace tokenizer.json. */

// Qwen2 pre-tokenizer. JS has no inline (?i:...), so the contractions spell out both cases.
const PRE_TOKENIZE =
  /'(?:[sS]|[tT]|[rR][eE]|[vV][eE]|[mM]|[lL][lL]|[dD])|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu

type TokenizerJson = {
  model: {
    vocab: Record<string, number>
    merges: (string | [string, string])[]
  }
  added_tokens?: { id: number; content: string; special?: boolean }[]
}

function buildByteMaps() {
  const byteToChar: string[] = new Array(256)
  const charToByte = new Map<string, number>()
  const printable = (b: number) =>
    (b >= 0x21 && b <= 0x7e) ||
    (b >= 0xa1 && b <= 0xac) ||
    (b >= 0xae && b <= 0xff)
  let next = 256
  for (let b = 0; b < 256; b++) {
    const ch = String.fromCodePoint(printable(b) ? b : next++)
    byteToChar[b] = ch
    charToByte.set(ch, b)
  }
  return { byteToChar, charToByte }
}

const { byteToChar, charToByte } = buildByteMaps()
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8')

export class Qwen3Tokenizer {
  private vocab: Map<string, number>
  private idToToken: string[] = []
  private specialIds = new Set<number>()
  private mergeRanks = new Map<string, number>()
  private cache = new Map<string, number[]>()

  constructor(json: TokenizerJson) {
    this.vocab = new Map(Object.entries(json.model.vocab))
    for (const [token, id] of this.vocab) this.idToToken[id] = token
    json.model.merges.forEach((merge, rank) => {
      const key = Array.isArray(merge) ? `${merge[0]} ${merge[1]}` : merge
      this.mergeRanks.set(key, rank)
    })
    for (const token of json.added_tokens ?? []) {
      this.idToToken[token.id] = token.content
      if (token.special) this.specialIds.add(token.id)
    }
  }

  static async fromBuffer(buffer: BufferSource) {
    return new Qwen3Tokenizer(JSON.parse(decoder.decode(buffer)))
  }

  decode(ids: ArrayLike<number>) {
    const bytes: number[] = []
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      if (this.specialIds.has(id)) continue
      const token = this.idToToken[id]
      if (!token) continue
      for (const ch of token) {
        const b = charToByte.get(ch)
        if (b !== undefined) bytes.push(b)
      }
    }
    return decoder.decode(Uint8Array.from(bytes))
  }

  /** Encode plain text without special tokens. */
  encode(text: string) {
    const ids: number[] = []
    for (const match of text.matchAll(PRE_TOKENIZE)) {
      ids.push(...this.encodePiece(match[0]))
    }
    return ids
  }

  private encodePiece(piece: string) {
    const cached = this.cache.get(piece)
    if (cached) return cached

    let parts = Array.from(encoder.encode(piece), (b) => byteToChar[b])
    while (parts.length > 1) {
      let bestRank = Infinity
      let bestIndex = -1
      for (let i = 0; i < parts.length - 1; i++) {
        const rank = this.mergeRanks.get(`${parts[i]} ${parts[i + 1]}`)
        if (rank !== undefined && rank < bestRank) {
          bestRank = rank
          bestIndex = i
        }
      }
      if (bestIndex === -1) break
      const merged = parts[bestIndex] + parts[bestIndex + 1]
      const next: string[] = []
      for (let i = 0; i < parts.length; i++) {
        if (i === bestIndex) {
          next.push(merged)
          i++
        } else {
          next.push(parts[i])
        }
      }
      parts = next
    }

    const ids = parts.flatMap((part) => {
      const id = this.vocab.get(part)
      if (id !== undefined) return [id]
      // Byte-level vocab always has single-byte tokens.
      return Array.from(part, (ch) => this.vocab.get(ch) ?? 0)
    })
    this.cache.set(piece, ids)
    return ids
  }
}
