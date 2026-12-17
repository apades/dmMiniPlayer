import { getVideoInfoFromUrl } from '@pkgs/danmakuGetter/apiDanmaku/bilibili/BilibiliVideo'
import ASRAudioProvider from '@root/core/ASR/ASRAudioProvider'

type DashAudio = {
  bandwidth?: number
  baseUrl?: string
  base_url?: string
  backupUrl?: string[]
  backup_url?: string[]
}

const BANGUMI_PATH = /\/bangumi\//

/** fnval=16 asks for DASH, which serves the audio track separately from video. */
function playUrlApis(aid: string, cid: string) {
  const query = `avid=${aid}&cid=${cid}&fnval=16&fnver=0&fourk=1`
  if (BANGUMI_PATH.test(location.pathname)) {
    return [`https://api.bilibili.com/pgc/player/web/playurl?${query}`]
  }
  // The legacy endpoint sometimes rejects unsigned requests; the wbi path usually still answers.
  return [
    `https://api.bilibili.com/x/player/playurl?${query}`,
    `https://api.bilibili.com/x/player/wbi/playurl?${query}`,
  ]
}

async function getDashAudios(aid: string, cid: string, signal: AbortSignal) {
  for (const api of playUrlApis(aid, cid)) {
    const res = await fetch(api, { credentials: 'include', signal })
      .then((r) => r.json())
      .catch(() => null)
    const audios: DashAudio[] = (res?.data ?? res?.result)?.dash?.audio ?? []
    if (audios.length) return audios
  }
  throw new Error('BILIBILI_NO_AUDIO')
}

export default class BilibiliASRAudioProvider extends ASRAudioProvider {
  protected override async fetchAudio(
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ) {
    const { aid, cid } = await getVideoInfoFromUrl(location.href)
    const audios = await getDashAudios(aid, cid, signal)

    // Recognition does not benefit from a higher bitrate, so take the smallest download.
    const audio = [...audios].sort(
      (a, b) => (a.bandwidth ?? 0) - (b.bandwidth ?? 0),
    )[0]
    const urls = [
      audio.baseUrl ?? audio.base_url,
      ...(audio.backupUrl ?? audio.backup_url ?? []),
    ].filter((url): url is string => !!url)

    let lastError: unknown = new Error('BILIBILI_NO_AUDIO')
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
