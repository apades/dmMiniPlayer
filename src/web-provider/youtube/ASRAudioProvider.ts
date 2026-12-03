import ASRAudioProvider from '@root/core/ASR/ASRAudioProvider'
import { downloadAudio, extractAudioTrack } from './downloader'

export default class YoutubeASRAudioProvider extends ASRAudioProvider {
  protected override async fetchAudio(
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ) {
    const track = await extractAudioTrack(location.href, { signal })
    const file = await downloadAudio(track, {
      signal,
      onProgress: (event) => {
        if (event.percent !== null) onProgress(Math.round(event.percent))
      },
    })
    return file.data.buffer as ArrayBuffer
  }
}
