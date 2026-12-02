import ASRAudioProvider from '@root/core/ASR/ASRAudioProvider'

type YtFormat = {
  mimeType: string
  bitrate: number
  contentLength: number
  itag: number
  url: string
}

type PlayerClient = {
  /** Innertube client name id sent as X-YouTube-Client-Name. */
  id: string
  client: Record<string, string>
}

const SHORTS_ID = /\/shorts\/([\w-]{11})/

/**
 * Clients yt-dlp uses when it cannot run the player JS.
 * WEB playback URLs require a GVS PO token and 403 without one.
 * These two return a direct audio URL and do not.
 * https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/youtube/_base.py
 */
const PLAYER_CLIENTS: PlayerClient[] = [
  {
    id: '101',
    client: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      osName: 'visionOS',
      osVersion: '26.5.23O471',
      hl: 'en',
    },
  },
  {
    id: '92',
    client: {
      clientName: 'IOS_PRODUCER',
      clientVersion: '0.147.945',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
      hl: 'en',
    },
  },
]

function videoId() {
  return (
    new URLSearchParams(location.search).get('v') ||
    location.pathname.match(SHORTS_ID)?.[1] ||
    ''
  )
}

/** Lower is smaller. YouTube lists the best track first and often omits `bitrate`. */
const ITAG_RANK: Record<number, number> = {
  139: 0,
  249: 1,
  250: 2,
  599: 3,
  600: 4,
  140: 5,
  251: 6,
  141: 7,
}

function asFormats(streaming: any): YtFormat[] {
  const list = streaming?.adaptiveFormats ?? []
  return list.map((format: any) => ({
    mimeType: typeof format?.mimeType === 'string' ? format.mimeType : '',
    bitrate:
      (typeof format?.averageBitrate === 'number' && format.averageBitrate) ||
      (typeof format?.bitrate === 'number' && format.bitrate) ||
      0,
    contentLength: Number(format?.contentLength) || 0,
    itag: typeof format?.itag === 'number' ? format.itag : 0,
    url: typeof format?.url === 'string' ? format.url : '',
  }))
}

function audioSize(format: YtFormat) {
  if (format.bitrate > 0) return format.bitrate
  if (format.contentLength > 0) return format.contentLength
  return (ITAG_RANK[format.itag] ?? 50) * 1_000_000
}

function isAudio(format: YtFormat) {
  return !!format.url && format.mimeType.startsWith('audio/')
}

async function fetchClientFormats(
  id: string,
  client: PlayerClient,
  signal: AbortSignal,
) {
  // Omit cookies. These clients are the logged-out path; a WEB session makes them 403.
  const res = await fetch(
    'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    {
      method: 'POST',
      credentials: 'omit',
      signal,
      headers: {
        'content-type': 'application/json',
        'X-YouTube-Client-Name': client.id,
        'X-YouTube-Client-Version': client.client.clientVersion,
      },
      body: JSON.stringify({
        context: { client: client.client },
        videoId: id,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    },
  ).catch(() => null)
  if (!res?.ok) return []
  const data = await res.json().catch(() => null)
  return asFormats(data?.streamingData)
}

export default class YoutubeASRAudioProvider extends ASRAudioProvider {
  protected override async fetchAudio(
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ) {
    const id = videoId()
    if (!id) throw new Error('YOUTUBE_NO_AUDIO')

    const formats: YtFormat[] = []
    const seen = new Set<string>()
    for (const client of PLAYER_CLIENTS) {
      for (const format of await fetchClientFormats(id, client, signal)) {
        if (!isAudio(format) || seen.has(format.url)) continue
        seen.add(format.url)
        formats.push(format)
      }
    }
    formats.sort(
      (a, b) =>
        audioSize(a) - audioSize(b) ||
        (ITAG_RANK[a.itag] ?? 50) - (ITAG_RANK[b.itag] ?? 50),
    )

    let lastError: unknown = new Error('YOUTUBE_NO_AUDIO')
    for (const format of formats) {
      try {
        // Keep the URL intact. Dropping range or other params invalidates the signature.
        return await this.download(format.url, signal, onProgress)
      } catch (error) {
        if (signal.aborted) throw error
        lastError = error
      }
    }
    throw lastError
  }
}
