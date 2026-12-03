import { t } from '@root/utils/i18n'

const MODEL_FILE_MISSING = /^MODEL_FILE_MISSING\b/
const MODEL_FILE_TOO_LARGE = /^MODEL_FILE_TOO_LARGE\b/
const LANGUAGE_UNSUPPORTED = /^ASR_LANGUAGE_UNSUPPORTED\b/

export function sttErrorText(code?: string) {
  if (!code) return ''
  if (code === 'NO_DIR') return t('stt.needFolder')
  if (code === 'NO_DIR_PERMISSION') return t('stt.noDirPermission')
  if (code === 'INTERRUPTED') return t('stt.interrupted')
  if (code === 'YOUTUBE_NO_AUDIO') return t('stt.asrNoAudio')
  if (MODEL_FILE_MISSING.test(code)) return t('stt.asrModelNotReady') + code
  if (MODEL_FILE_TOO_LARGE.test(code)) return t('stt.asrModelTooLarge') + code
  if (LANGUAGE_UNSUPPORTED.test(code))
    return t('stt.asrLanguageUnsupported') + code
  return code
}
