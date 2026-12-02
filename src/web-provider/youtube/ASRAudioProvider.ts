import { runCodeInTopWindow } from '@root/inject/contentSender'
import ASRAudioProvider from '@root/core/ASR/ASRAudioProvider'

type YtFormat = {
  mimeType: string
  bitrate: number
  url: string
}

const GOOGLE_VIDEO = /googlevideo\.com\/videoplayback/
const AUDIO_MIME_PARAM = /mime=audio(?:%2F|\/)/i
const SHORTS_ID = /\/shorts\/([\w-]{11})/
const RANGE_PARAMS = ['range', 'rn', 'rbuf']

/** Smaller itags first. Recognition does not need a high bitrate. */
const ITAG_RANK: Record<string, number> = {
  '139': 0,
  '249': 1,
  '250': 2,
  '140': 3,
  '251': 4,
  '599': 5,
  '600': 6,
}

function videoId() {
  return (
    new URLSearchParams(location.search).get('v') ||
    location.pathname.match(SHORTS_ID)?.[1] ||
    ''
  )
}

function itagRank(url: string) {
  try {
    const itag = new URL(url).searchParams.get('itag') ?? ''
    return ITAG_RANK[itag] ?? 100
  } catch {
    return 100
  }
}

/** A ranged playback URL only covers one segment. Ask for the whole file, then fall back. */
function urlVariants(raw: string) {
  let stripped = raw
  try {
    const url = new URL(raw)
    for (const key of RANGE_PARAMS) url.searchParams.delete(key)
    stripped = url.href
  } catch {
    // Keep the original string when it is not an absolute URL.
  }
  return stripped === raw ? [raw] : [stripped, raw]
}

function pushUrls(out: string[], seen: Set<string>, raws: string[]) {
  for (const raw of raws) {
    if (!raw) continue
    for (const url of urlVariants(raw)) {
      if (seen.has(url)) continue
      seen.add(url)
      out.push(url)
    }
  }
}

/** Formats the live player already resolved. These URLs include the rewritten `n` parameter. */
async function readPlayerFormats(): Promise<YtFormat[]> {
  try {
    const formats = (await runCodeInTopWindow(() => {
      const player = document.getElementById('movie_player') as
        | (HTMLElement & { getPlayerResponse?: () => any })
        | null
      const response =
        player?.getPlayerResponse?.() ??
        (window as unknown as { ytInitialPlayerResponse?: any })
          .ytInitialPlayerResponse
      const streaming = response?.streamingData
      const list = [
        ...(streaming?.adaptiveFormats ?? []),
        ...(streaming?.formats ?? []),
      ]
      return list.map((format: any) => ({
        mimeType: typeof format?.mimeType === 'string' ? format.mimeType : '',
        bitrate: typeof format?.bitrate === 'number' ? format.bitrate : 0,
        url: typeof format?.url === 'string' ? format.url : '',
      }))
    })) as YtFormat[] | undefined
    return Array.isArray(formats) ? formats : []
  } catch {
    return []
  }
}

/** Same player endpoint the subtitle list uses. Only direct URLs are usable. */
async function fetchPlayerFormats(id: string, signal: AbortSignal) {
  if (!id) return []
  const res = await fetch('/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      videoId: id,
      context: {
        client: { clientName: 'WEB', clientVersion: '2.20250626.01.00' },
      },
    }),
  }).catch(() => null)
  if (!res?.ok) return []
  const data = await res.json().catch(() => null)
  const streaming = data?.streamingData
  const list = [
    ...(streaming?.adaptiveFormats ?? []),
    ...(streaming?.formats ?? []),
  ]
  return list.map(
    (format: any): YtFormat => ({
      mimeType: typeof format?.mimeType === 'string' ? format.mimeType : '',
      bitrate: typeof format?.bitrate === 'number' ? format.bitrate : 0,
      url: typeof format?.url === 'string' ? format.url : '',
    }),
  )
}

function audioUrlsPlaying() {
  return performance
    .getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((name) => GOOGLE_VIDEO.test(name) && AUDIO_MIME_PARAM.test(name))
    .sort((a, b) => itagRank(a) - itagRank(b))
}

function directUrls(formats: YtFormat[], kind: 'audio' | 'video') {
  const prefix = kind === 'audio' ? 'audio/' : 'video/'
  return formats
    .filter((format) => format.url && format.mimeType.startsWith(prefix))
    .sort((a, b) => a.bitrate - b.bitrate)
    .map((format) => format.url)
}

export default class YoutubeASRAudioProvider extends ASRAudioProvider {
  protected override async fetchAudio(
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ) {
    const playerFormats = await readPlayerFormats()
    const apiFormats = await fetchPlayerFormats(videoId(), signal)
    const urls: string[] = []
    const seen = new Set<string>()
    // The resource log is what the player actually fetched, so it is not throttled.
    pushUrls(urls, seen, audioUrlsPlaying())
    pushUrls(urls, seen, directUrls(playerFormats, 'audio'))
    pushUrls(urls, seen, directUrls(apiFormats, 'audio'))
    pushUrls(urls, seen, directUrls(playerFormats, 'video'))
    pushUrls(urls, seen, directUrls(apiFormats, 'video'))
    if (!urls.length) throw new Error('YOUTUBE_NO_AUDIO')

    let lastError: unknown = new Error('YOUTUBE_NO_AUDIO')
    for (const url of urls) {
      try {
        return await this.download(url, signal, onProgress)
      } catch (error) {
        if (signal.aborted) throw error
        lastError = error
      }
    }
    throw lastError
  }
}
