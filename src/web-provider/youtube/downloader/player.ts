import type {
  AudioContainer,
  AudioTrack,
  ContainerPreference,
  ExtractOptions,
  PlayerResponse,
  RawFormat,
} from './types.js';

/** YouTube's visionOS innertube key (public). yt-dlp uses the same client for un-ciphered URLs. */
const DEFAULT_API_KEY = 'AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w';
const DEFAULT_CLIENT_VERSION = '1.02';
const DEFAULT_OS_VERSION = '26.5.23O471';
const CLIENT_ID = '101';
const DEVICE_MODEL = 'RealityDevice17,1';
const PAGE_ORIGIN = 'https://www.youtube.com';

const VIDEO_ID = /^[\w-]{11}$/;

export class YoutubeAudioError extends Error {
  override readonly name = 'YoutubeAudioError';
  /** `playabilityStatus.status`, when the failure came from YouTube. */
  readonly status: string | null;

  constructor(message: string, status?: string) {
    super(message);
    this.status = status ?? null;
  }
}

/** Accepts a video id, youtu.be link, /shorts/, /embed/, /live/ or a normal watch URL. */
export function resolveVideoId(input: string): string {
  const value = input.trim();
  if (VIDEO_ID.test(value)) return value;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new YoutubeAudioError(`Not a YouTube URL or video id: ${input}`);
  }

  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');

  if (host === 'youtu.be') {
    const id = url.pathname.split('/')[1];
    if (id && VIDEO_ID.test(id)) return id;
  }

  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const queryId = url.searchParams.get('v');
    if (queryId && VIDEO_ID.test(queryId)) return queryId;

    const pathId = /^\/(?:shorts|embed|live|v)\/([\w-]{11})(?:[/?#]|$)/.exec(url.pathname)?.[1];
    if (pathId) return pathId;
  }

  throw new YoutubeAudioError(`Could not find a video id in: ${input}`);
}

/** Map a mime type to a file extension. */
export function containerFromMime(mimeType: string): AudioContainer {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('audio/mp4')) return 'm4a';
  if (mime.startsWith('audio/webm')) return 'webm';
  if (mime.startsWith('audio/mpeg')) return 'mp3';
  if (mime.startsWith('audio/ogg')) return 'ogg';
  return 'other';
}

export function extensionOf(container: AudioContainer): string {
  return container === 'other' ? 'm4a' : container;
}

interface ClientContext {
  clientName: 'VISIONOS';
  clientVersion: string;
  deviceMake: 'Apple';
  deviceModel: string;
  osName: 'visionOS';
  osVersion: string;
  hl: string;
  gl: string;
  visitorData?: string;
}

async function requestPlayer(
  videoId: string,
  options: ExtractOptions,
  visitorData?: string,
): Promise<PlayerResponse> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const clientVersion = options.clientVersion ?? DEFAULT_CLIENT_VERSION;

  const client: ClientContext = {
    clientName: 'VISIONOS',
    clientVersion,
    deviceMake: 'Apple',
    deviceModel: DEVICE_MODEL,
    osName: 'visionOS',
    osVersion: DEFAULT_OS_VERSION,
    hl: options.hl ?? 'en',
    gl: options.gl ?? 'US',
  };
  if (visitorData) client.visitorData = visitorData;

  const endpoint = `${PAGE_ORIGIN}/youtubei/v1/player?key=${options.apiKey ?? DEFAULT_API_KEY}&prettyPrint=false`;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-youtube-client-name': CLIENT_ID,
    'x-youtube-client-version': clientVersion,
  };
  if (visitorData) headers['x-goog-visitor-id'] = visitorData;
  if (options.userAgent) headers['user-agent'] = options.userAgent;

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      context: { client },
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    }),
    signal: options.signal,
    credentials: options.credentials ?? 'omit',
  });

  if (!response.ok) {
    throw new YoutubeAudioError(`YouTube player request failed with HTTP ${response.status}`);
  }

  return (await response.json()) as PlayerResponse;
}

/** Read the anonymous visitor id the watch page uses; YouTube wants it for the API call. */
async function fetchVisitorData(videoId: string, options: ExtractOptions): Promise<string | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const headers: Record<string, string> = { 'accept-language': 'en-US,en;q=0.9' };
    if (options.userAgent) headers['user-agent'] = options.userAgent;

    const response = await fetchImpl(`${PAGE_ORIGIN}/watch?v=${videoId}&hl=${options.hl ?? 'en'}`, {
      headers,
      signal: options.signal,
      credentials: options.credentials ?? 'omit',
    });
    if (!response.ok) return null;
    const html = await response.text();
    return /"VISITOR_DATA":"([^"]+)"/.exec(html)?.[1] ?? /"visitorData":"([^"]+)"/.exec(html)?.[1] ?? null;
  } catch {
    return null;
  }
}

function isUsable(response: PlayerResponse): boolean {
  if (response.playabilityStatus?.status !== 'OK') return false;
  const formats = response.streamingData?.adaptiveFormats ?? response.streamingData?.formats ?? [];
  return formats.some((format) => format.mimeType?.toLowerCase().startsWith('audio/'));
}

/** Choose the best audio-only format. Exported so callers can apply their own policy. */
export function pickAudioTrack(response: PlayerResponse, prefer: ContainerPreference = 'best'): RawFormat {
  const status = response.playabilityStatus?.status ?? 'UNKNOWN';
  if (status !== 'OK') {
    const reason = response.playabilityStatus?.reason ?? 'no reason given';
    const hint =
      status === 'LOGIN_REQUIRED'
        ? ' Try passing the browser cookies (credentials: "include") or another client version.'
        : '';
    throw new YoutubeAudioError(`YouTube refused this video (${status}): ${reason}.${hint}`, status);
  }

  const formats = response.streamingData?.adaptiveFormats ?? response.streamingData?.formats ?? [];
  if (formats.length === 0) {
    throw new YoutubeAudioError('The player response contains no media formats', status);
  }

  const audio = formats.filter((format) => format.mimeType?.toLowerCase().startsWith('audio/'));
  if (audio.length === 0) {
    throw new YoutubeAudioError('No audio-only formats were returned for this video', status);
  }

  let candidates = audio;
  if (prefer === 'm4a') candidates = audio.filter((format) => containerFromMime(format.mimeType ?? '') === 'm4a');
  if (prefer === 'webm') candidates = audio.filter((format) => containerFromMime(format.mimeType ?? '') === 'webm');
  if (candidates.length === 0) candidates = audio;

  const playable = candidates.filter((format) => typeof format.url === 'string' && format.url.length > 0);
  if (playable.length === 0) {
    throw new YoutubeAudioError(
      'All audio formats are signature-ciphered; this client cannot decipher them without the player JS. ' +
        'Use a yt-dlp backend for those videos.',
      status,
    );
  }

  return playable.reduce((best, current) => {
    const bestBitrate = best.bitrate ?? best.averageBitrate ?? 0;
    const currentBitrate = current.bitrate ?? current.averageBitrate ?? 0;
    return currentBitrate > bestBitrate ? current : best;
  });
}

/** Resolve a video URL/id to a directly downloadable audio track. */
export async function extractAudioTrack(input: string, options: ExtractOptions = {}): Promise<AudioTrack> {
  const videoId = resolveVideoId(input);

  let response = await requestPlayer(videoId, options, options.visitorData);
  if (!isUsable(response) && !options.visitorData) {
    // YouTube sometimes demands an anonymous visitor id before it hands out formats.
    const visitorData = await fetchVisitorData(videoId, options);
    if (visitorData) response = await requestPlayer(videoId, options, visitorData);
  }

  if (response.videoDetails?.isLiveContent === true) {
    throw new YoutubeAudioError('Live streams are not supported by this extractor');
  }

  const format = pickAudioTrack(response, options.prefer ?? 'best');
  const mimeType = format.mimeType ?? 'audio/mp4';
  const container = containerFromMime(mimeType);

  return {
    videoId,
    title: response.videoDetails?.title ?? videoId,
    author: response.videoDetails?.author ?? null,
    duration: Number.isFinite(Number(response.videoDetails?.lengthSeconds))
      ? Number(response.videoDetails?.lengthSeconds)
      : null,
    isLive: false,
    itag: format.itag,
    mimeType,
    container,
    bitrate: format.bitrate ?? format.averageBitrate ?? null,
    contentLength: format.contentLength ? Number(format.contentLength) : null,
    url: format.url ?? '',
  };
}

/** `Song title [videoId].m4a` with filesystem-unsafe characters removed. */
export function buildFilename(track: AudioTrack): string {
  const base =
    track.title
      .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || track.videoId;
  return `${base} [${track.videoId}].${extensionOf(track.container)}`;
}
