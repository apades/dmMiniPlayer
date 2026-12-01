const OFFSCREEN_URL = 'stt-download.html'

let creating: Promise<void> | null = null

/** One offscreen document hosts both model downloads and ASR inference. */
export async function ensureOffscreen() {
  const url = chrome.runtime.getURL(OFFSCREEN_URL)
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  })
  if (existing.length > 0) return
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: ['BLOBS'],
      justification: 'Store ASR model files and transcribe video audio locally',
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (!message.includes('single offscreen')) throw error
    })
    .finally(() => {
      creating = null
    })
  await creating
}
