import { t } from '@root/utils/i18n'

const MODEL_FILE_MISSING = /^MODEL_FILE_MISSING\b/

export function sttErrorText(code?: string) {
  if (!code) return ''
  if (code === 'NO_DIR') return t('stt.needFolder')
  if (code === 'NO_DIR_PERMISSION') return t('stt.noDirPermission')
  if (code === 'INTERRUPTED') return t('stt.interrupted')
  if (MODEL_FILE_MISSING.test(code)) return t('stt.asrModelNotReady')
  return code
}
