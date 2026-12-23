import { dq1, tryCatch } from '@root/utils'
import { Rec } from '@root/utils/typeUtils'

const WEBVTT = 'webvtt-lssdh-ios8'
const FORMAT_ORDER = [WEBVTT, 'imsc1.1', 'dfxp-ls-sdh', 'simplesdh']
const WATCH_ID = /watch\/(\d+)/

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getWatchId() {
  return location.href.match(WATCH_ID)?.[1]
}

function getNetflixPlayer() {
  const videoPlayer =
    window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer
  if (!videoPlayer) return null
  const sessions: string[] = videoPlayer.getAllPlayerSessionIds?.() || []
  const watchSessions = sessions.filter((id) => String(id).includes('watch'))
  const sid = watchSessions[watchSessions.length - 1] || sessions[0]
  return sid ? videoPlayer.getVideoPlayerBySessionId(sid) : null
}

function trackValue(track: any) {
  const isCC = track.trackType === 'ASSISTIVE'
  return `${track.bcp47}${isCC ? '[cc]' : ''}`
}

function firstUrl(urls: any): string | undefined {
  if (!urls) return
  if (typeof urls === 'string') return urls
  if (Array.isArray(urls)) {
    const first = urls[0]
    return typeof first === 'string' ? first : first?.url
  }
  if (typeof urls === 'object') {
    const first = Object.values(urls)[0]
    return typeof first === 'string' ? first : (first as any)?.url
  }
}

function urlFromDownloadables(track: any): string | undefined {
  const downloadables = track?.ttDownloadables || track?.downloadables
  if (!downloadables) return
  for (const format of FORMAT_ORDER) {
    const item = downloadables[format]
    const url =
      firstUrl(item?.downloadUrls) || firstUrl(item?.urls) || firstUrl(item)
    if (url) return url
  }
}

function urlFromCache(value: string): string | undefined {
  const id = getWatchId()
  if (!id) return
  const movieCache = window.subCache?.[id]
  if (!movieCache) return
  const formats = movieCache[value] || movieCache[`${value}-forced`]
  if (!formats) return
  for (const format of FORMAT_ORDER) {
    const data = formats[format]
    const url = data?.[0]?.[0] || firstUrl(data?.[0]) || firstUrl(data)
    if (url) return url
  }
}

// shortcut: Netflix hides subtitle URLs in a shifting player object graph, update isInternalTrackEntry if the shape changes
function isInternalTrackEntry(node: any) {
  return (
    node &&
    typeof node === 'object' &&
    typeof node.trackId === 'string' &&
    Array.isArray(node.urls) &&
    node.urls.length > 0
  )
}

let internalTrackContainer: any[] | null = null
let internalTrackContainerMovieId: string | null = null

function discoverInternalTrackContainer() {
  const player = getNetflixPlayer()
  const mediaSession = window.netflix?.player?.MediaSession
  const root = mediaSession?.lastPlayingPlayer
    ? mediaSession
    : player || mediaSession
  if (!root) return null

  const visited = new WeakSet<object>()
  let nodeCount = 0
  let found: any[] | null = null

  const walk = (node: any, depth: number) => {
    if (found || !node || typeof node !== 'object' || depth > 16) return
    if (node.nodeType || node === window) return
    if (visited.has(node)) return
    visited.add(node)
    if (++nodeCount > 200000) return

    if (Array.isArray(node) && node.some(isInternalTrackEntry)) {
      found = node
      return
    }

    let keys: string[]
    try {
      keys = Object.getOwnPropertyNames(node)
    } catch {
      return
    }
    for (const key of keys) {
      if (key === '__proto__') continue
      let value
      try {
        value = node[key]
      } catch {
        continue
      }
      if (value && typeof value === 'object') walk(value, depth + 1)
    }
  }

  walk(root, 0)
  return found
}

function urlFromInternals(trackId: string | undefined) {
  if (!trackId) return
  const movieId = String(
    getNetflixPlayer()?.getMovieId?.() || getWatchId() || '',
  )
  if (
    internalTrackContainer &&
    internalTrackContainerMovieId &&
    movieId &&
    internalTrackContainerMovieId !== movieId
  ) {
    internalTrackContainer = null
    internalTrackContainerMovieId = null
  }

  const read = (container: any[] | null) => {
    if (!container) return
    for (const entry of container) {
      if (entry?.trackId === trackId && isInternalTrackEntry(entry)) {
        return firstUrl(entry.urls)
      }
    }
  }

  const cached = read(internalTrackContainer)
  if (cached) return cached
  if (internalTrackContainer?.some(isInternalTrackEntry)) return

  const container = discoverInternalTrackContainer()
  internalTrackContainer = container
  const url = read(container)
  if (url && movieId) internalTrackContainerMovieId = movieId
  return url
}

async function getNetflixSubtitleUrl(value: string) {
  const cachedUrl = urlFromCache(value)
  if (cachedUrl) return cachedUrl

  const player = getNetflixPlayer()
  if (!player) throw 'player not ready'
  const track = (player.getTimedTextTrackList?.() || []).find(
    (item: any) => !item.isNoneTrack && trackValue(item) === value,
  )
  if (!track) throw 'track not found'

  const directUrl = urlFromDownloadables(track)
  if (directUrl) return directUrl

  const trackId = track.trackId || track.new_track_id || track.id
  let url = urlFromInternals(trackId)
  const prevTrack = player.getTimedTextTrack?.()
  if (!url) {
    player.setTimedTextTrack?.(track)
    for (let i = 0; i < 40 && !url; i++) {
      await sleep(200)
      url = urlFromInternals(trackId) || urlFromDownloadables(track)
      if (!url) internalTrackContainer = null
    }
  }

  try {
    if (!url) throw 'not found url'
    return url
  } finally {
    if (prevTrack && prevTrack !== track) {
      try {
        player.setTimedTextTrack(prevTrack)
      } catch {}
    }
  }
}

function main() {
  if (!location.href.startsWith('https://www.netflix.com/')) return

  let subCache = {} as Rec

  window.subCache = subCache
  window.getNetflixSubtitleUrl = getNetflixSubtitleUrl

  function inject() {
    const MANIFEST_PATTERN = new RegExp('manifest|licensedManifest')
    const forceSubs = localStorage.getItem('NSD_force-all-lang') !== 'false'
    const prefLocale = localStorage.getItem('NSD_pref-locale') || ''

    // hide the menu when we go back to the browse list
    window.addEventListener('popstate', () => {
      const display =
        document.location.pathname.split('/')[1] === 'watch' ? '' : 'none'

      console.log('display', display)
    })

    // hijack JSON.parse and JSON.stringify functions
    ;((parse, stringify, open, realFetch) => {
      const SUB_TYPES = {
        subtitles: '',
        closedcaptions: '[cc]',
        CLOSEDCAPTIONS: '[cc]',
      } as Rec

      const DFXP = 'dfxp-ls-sdh'
      const SIMPLE = 'simplesdh'
      const IMSC1_1 = 'imsc1.1'
      const EXTENSIONS = {
        [WEBVTT]: 'vtt',
        [DFXP]: 'dfxp',
        [SIMPLE]: 'xml',
        [IMSC1_1]: 'xml',
      } as Rec

      const ALL_FORMATS = [IMSC1_1, DFXP, WEBVTT, SIMPLE]

      function resolveSubs(result: any) {
        console.log('resolveSubs')

        const tracks = result.timedtexttracks || result.textTracks
        const movieId = result.movieId || result.viewableId
        const subs = {} as Rec

        for (const track of tracks) {
          if (track.isNoneTrack) continue

          let type = SUB_TYPES[track.rawTrackType]
          if (typeof type === 'undefined') type = `[${track.rawTrackType}]`
          const variant =
            typeof track.trackVariant === 'undefined'
              ? ''
              : `-${track.trackVariant}`
          const lang =
            track.language +
            type +
            variant +
            (track.isForcedNarrative ? '-forced' : '')

          const formats = {} as Rec
          const downloadableMap = track.ttDownloadables || track.downloadables
          if (!downloadableMap) continue
          for (let format of ALL_FORMATS) {
            const downloadables = downloadableMap[format]
            if (typeof downloadables !== 'undefined') {
              let urls
              if (typeof downloadables.downloadUrls !== 'undefined')
                urls = Object.values(downloadables.downloadUrls)
              else if (typeof downloadables.urls !== 'undefined')
                urls = downloadables.urls.map(({ url }: any) => url)
              else {
                console.log('processSubInfo:', lang, Object.keys(downloadables))
                continue
              }
              formats[format] = [urls, EXTENSIONS[format]]
            }
          }

          if (Object.keys(formats).length > 0) {
            for (let i = 0; ; ++i) {
              const langKey = lang + (i == 0 ? '' : `-${i}`)
              if (typeof subs[langKey] === 'undefined') {
                subs[langKey] = formats
                break
              }
            }
          }
        }
        subCache[movieId] = subs
      }

      JSON.parse = function (text) {
        const data = parse(text)
        const result = data?.result || data

        if (
          result &&
          (result.timedtexttracks || result.textTracks) &&
          (result.movieId || result.viewableId)
        ) {
          const [err] = tryCatch(() => resolveSubs(result))
          if (err) {
            console.log('err', err)
          }
        }
        return data
      }

      JSON.stringify = function (data: Record<any, any>) {
        /*{
          let text = stringify(data);
          if (text.includes('dfxp-ls-sdh'))
            console.log(text, data);
        }*/

        if (
          data &&
          typeof data.url === 'string' &&
          data.url.search(MANIFEST_PATTERN) > -1
        ) {
          for (let v of Object.values(data)) {
            try {
              if (v.profiles) {
                for (const profile_name of ALL_FORMATS) {
                  if (!v.profiles.includes(profile_name)) {
                    v.profiles.unshift(profile_name)
                  }
                }
              }
              if (v.showAllSubDubTracks != null && forceSubs)
                v.showAllSubDubTracks = true
              if (prefLocale !== '') v.preferredTextLocale = prefLocale
            } catch (e) {
              if (e instanceof TypeError) continue
              else throw e
            }
          }
        }
        if (data && typeof data.movieId === 'number') {
          try {
            let videoId = data.params.sessionParams.uiplaycontext.video_id
            if (typeof videoId === 'number' && videoId !== data.movieId) {
              window.dispatchEvent(
                new CustomEvent('netflix_sub_downloader_data', {
                  detail: {
                    type: 'id_override',
                    data: [videoId, data.movieId],
                  },
                }),
              )
            }
          } catch (ignore) {}
        }
        return stringify(data)
      }

      XMLHttpRequest.prototype.open = function (this: any, ...args: any[]) {
        if (args[1] && args[1].toString().includes('/metadata?'))
          this.addEventListener(
            'load',
            async () => {
              let data = this.response
              if (data instanceof Blob) data = JSON.parse(await data.text())
              else if (typeof data === 'string') data = JSON.parse(data)

              window.dispatchEvent(
                new CustomEvent('netflix_sub_downloader_data', {
                  detail: { type: 'metadata', data: data },
                }),
              )
            },
            false,
          )
        // eslint-disable-next-line prefer-rest-params
        ;(open as any).apply(this, arguments)
      }

      window.fetch = async (...args) => {
        const response = realFetch(...args)
        if (args[0] && args[0].toString().includes('/metadata?')) {
          const copied = (await response).clone()
          const data = await copied.json()

          window.dispatchEvent(
            new CustomEvent('netflix_sub_downloader_data', {
              detail: { type: 'metadata', data: data },
            }),
          )
        }
        return response
      }
    })(JSON.parse, JSON.stringify, XMLHttpRequest.prototype.open, window.fetch)
  }

  inject()
}

main()
