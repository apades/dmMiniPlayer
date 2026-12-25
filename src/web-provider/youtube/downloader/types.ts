/** Public types for the browser-side YouTube audio extractor. */

export type AudioContainer = 'm4a' | 'webm' | 'mp3' | 'ogg' | 'other';

export type ContainerPreference = 'best' | 'm4a' | 'webm';

/** One playable audio-only stream from YouTube's player response. */
export interface AudioTrack {
  videoId: string;
  title: string;
  author: string | null;
  duration: number | null;
  isLive: boolean;
  /** YouTube format id, e.g. 140 (m4a) or 251 (opus/webm). */
  itag: number;
  /** e.g. `audio/mp4; codecs="mp4a.40.2"`. */
  mimeType: string;
  container: AudioContainer;
  bitrate: number | null;
  contentLength: number | null;
  /** Direct, already-signed googlevideo URL. Valid for a few hours and bound to the requester IP. */
  url: string;
}

export interface ExtractOptions {
  /** visionOS client version; change only if YouTube rotates it. */
  clientVersion?: string;
  /** Public innertube key; the default is YouTube's visionOS key. */
  apiKey?: string;
  hl?: string;
  gl?: string;
  /** Prefer a container; `best` picks the highest bitrate. */
  prefer?: ContainerPreference;
  signal?: AbortSignal;
  /** Use `include` to send the browser's YouTube cookies (may help with age gates). */
  credentials?: RequestCredentials;
  /** Reuse an anonymous visitor id instead of fetching the watch page. */
  visitorData?: string;
  /** Node/tests only: browsers ignore a manually set User-Agent header. */
  userAgent?: string;
  /** Injectable for tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
}

export interface ProgressEvent {
  downloadedBytes: number;
  totalBytes: number | null;
  /** 0-100, `null` when the total size is unknown. */
  percent: number | null;
  /** Bytes per second, `null` on the first event. */
  speed: number | null;
  /** Seconds remaining, `null` when unknown. */
  eta: number | null;
}

export interface DownloadOptions extends ExtractOptions {
  onProgress?: (progress: ProgressEvent) => void;
  /** Bytes per range request, default 2 MiB (only used when the size is known). */
  chunkSize?: number;
  /** Parallel range requests, default 4 (1-8). */
  concurrency?: number;
}

export interface AudioFile {
  track: AudioTrack;
  data: Uint8Array;
  blob: Blob;
  /** Suggested filename, e.g. `Me at the zoo [jNQXAC9IVRw].m4a`. */
  filename: string;
}

/** Minimal shape of the player response we consume. */
export interface RawFormat {
  itag: number;
  url?: string;
  signatureCipher?: string;
  cipher?: string;
  mimeType?: string;
  bitrate?: number;
  averageBitrate?: number;
  contentLength?: string;
  audioQuality?: string;
  approxDurationMs?: string;
}

export interface PlayerResponse {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: {
    videoId?: string;
    title?: string;
    author?: string;
    lengthSeconds?: string;
    isLiveContent?: boolean;
  };
  streamingData?: {
    adaptiveFormats?: RawFormat[];
    formats?: RawFormat[];
  };
}
