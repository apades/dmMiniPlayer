/** Canonical names from Qwen3-ASR `SUPPORTED_LANGUAGES`. */
export const ASR_LANGUAGES = [
  'Chinese',
  'English',
  'Cantonese',
  'Arabic',
  'German',
  'French',
  'Spanish',
  'Portuguese',
  'Indonesian',
  'Italian',
  'Korean',
  'Russian',
  'Thai',
  'Vietnamese',
  'Japanese',
  'Turkish',
  'Hindi',
  'Malay',
  'Dutch',
  'Swedish',
  'Danish',
  'Finnish',
  'Polish',
  'Czech',
  'Filipino',
  'Persian',
  'Greek',
  'Romanian',
  'Hungarian',
  'Macedonian',
] as const

export type AsrLanguage = (typeof ASR_LANGUAGES)[number]

/** Setting value that lets the model detect the language itself. */
export const ASR_LANGUAGE_AUTO = 'auto'

const ASR_LANGUAGE_SET = new Set<string>(ASR_LANGUAGES)

/**
 * `cHINese` -> `Chinese`. Empty and "auto" mean no forced language.
 * Throws `ASR_LANGUAGE_UNSUPPORTED` for anything outside the official list.
 */
export function resolveAsrLanguage(language?: string) {
  const raw = language?.trim() ?? ''
  if (!raw || raw.toLowerCase() === ASR_LANGUAGE_AUTO) return undefined
  const canonical = raw[0].toUpperCase() + raw.slice(1).toLowerCase()
  if (!ASR_LANGUAGE_SET.has(canonical)) {
    throw new Error(`ASR_LANGUAGE_UNSUPPORTED ${canonical}`)
  }
  return canonical as AsrLanguage
}

/** Empty, missing, or only "auto" means the model detects the language. */
export function resolveAsrLanguages(languages?: string[]) {
  const resolved: AsrLanguage[] = []
  for (const language of languages ?? []) {
    const canonical = resolveAsrLanguage(language)
    if (canonical && !resolved.includes(canonical)) resolved.push(canonical)
  }
  return resolved
}
