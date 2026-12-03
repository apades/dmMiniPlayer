import { buildFilename, extractAudioTrack, YoutubeAudioError } from './player.js';
import type { AudioFile, AudioTrack, DownloadOptions } from './types.js';

const DEFAULT_CHUNK_SIZE = 2 * 1024 * 1024;
const DEFAULT_CONCURRENCY = 4;

function emit(
  options: DownloadOptions,
  downloadedBytes: number,
  totalBytes: number | null,
  startedAt: number,
  finished: boolean,
): void {
  if (!options.onProgress) return;

  const seconds = Math.max((performance.now() - startedAt) / 1000, 0.001);
  const speed = finished ? null : Math.round(downloadedBytes / seconds);
  const percent =
    totalBytes && totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 1000) / 10) : null;
  const eta = speed && totalBytes ? Math.max(0, Math.round((totalBytes - downloadedBytes) / speed)) : null;

  options.onProgress({ downloadedBytes, totalBytes, percent, speed, eta });
}

/** Fetch the audio bytes into memory and wrap them in a Blob. */
export async function downloadAudio(input: string | AudioTrack, options: DownloadOptions = {}): Promise<AudioFile> {
  const track = typeof input === 'string' ? await extractAudioTrack(input, options) : input;

  if (!track.url) {
    throw new YoutubeAudioError('The selected audio track has no direct URL');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const startedAt = performance.now();
  const totalBytes = track.contentLength;
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;

  let data: Uint8Array;
  if (totalBytes !== null && totalBytes > chunkSize) {
    data = await downloadRanges(fetchImpl, track, totalBytes, options, startedAt);
  } else {
    data = await downloadWhole(fetchImpl, track, options, startedAt);
  }

  finishProgress(options, data.byteLength, totalBytes ?? data.byteLength, startedAt);
  return wrap(track, data);
}

function finishProgress(options: DownloadOptions, size: number, total: number, startedAt: number): void {
  emit(options, size, total, startedAt, true);
}

async function downloadWhole(
  fetchImpl: typeof fetch,
  track: AudioTrack,
  options: DownloadOptions,
  startedAt: number,
): Promise<Uint8Array> {
  const response = await fetchImpl(track.url, { signal: options.signal });

  if (!response.ok) {
    throw new YoutubeAudioError(
      `Audio stream request failed with HTTP ${response.status}. The URL may have expired; extract the track again.`,
    );
  }

  const headerLength = Number(response.headers.get('content-length'));
  const total = Number.isFinite(headerLength) && headerLength > 0 ? headerLength : track.contentLength;

  const body = response.body;
  if (!body) {
    const data = new Uint8Array(await response.arrayBuffer());
    emit(options, data.byteLength, total ?? data.byteLength, startedAt, false);
    return data;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let downloaded = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    downloaded += value.byteLength;
    emit(options, downloaded, total, startedAt, false);
  }

  return concat(chunks, downloaded);
}

async function downloadRanges(
  fetchImpl: typeof fetch,
  track: AudioTrack,
  total: number,
  options: DownloadOptions,
  startedAt: number,
): Promise<Uint8Array> {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? DEFAULT_CONCURRENCY, 8));

  const starts: number[] = [];
  for (let offset = 0; offset < total; offset += chunkSize) starts.push(offset);

  const parts = new Array<Uint8Array | undefined>(starts.length);
  let downloaded = 0;

  for (let index = 0; index < starts.length; index += concurrency) {
    const batch = starts.slice(index, index + concurrency);
    const results = await Promise.all(
      batch.map((start) => {
        const end = Math.min(start + chunkSize, total) - 1;
        return fetchRange(fetchImpl, track.url, start, end, options);
      }),
    );

    for (const [k, part] of results.entries()) {
      // A server may ignore Range and return the full body; trust it only when it matches.
      if (part.byteLength === total && total > chunkSize) return part;
      parts[index + k] = part;
      downloaded += part.byteLength;
    }

    emit(options, downloaded, total, startedAt, false);
  }

  const missing = parts.findIndex((part) => !part);
  if (missing >= 0) {
    throw new YoutubeAudioError(`Range download incomplete: chunk ${missing} is missing`);
  }

  const assembled = concat(
    parts.filter((part): part is Uint8Array => part !== undefined),
    downloaded,
  );
  if (assembled.byteLength !== total) {
    throw new YoutubeAudioError(`Range download incomplete: got ${assembled.byteLength} of ${total} bytes`);
  }
  return assembled;
}

async function fetchRange(
  fetchImpl: typeof fetch,
  url: string,
  start: number,
  end: number,
  options: DownloadOptions,
): Promise<Uint8Array> {
  const attempt = async (): Promise<Uint8Array> => {
    const response = await fetchImpl(url, {
      headers: { range: `bytes=${start}-${end}` },
      signal: options.signal,
    });

    if (response.status === 200) {
      return new Uint8Array(await response.arrayBuffer());
    }
    if (response.status !== 206) {
      throw new YoutubeAudioError(`Range request ${start}-${end} failed with HTTP ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  };

  try {
    return await attempt();
  } catch (error) {
    if (options.signal?.aborted) throw error;
    await new Promise((resolve) => setTimeout(resolve, 300));
    return attempt();
  }
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

function wrap(track: AudioTrack, data: Uint8Array): AudioFile {
  const mime = track.mimeType.split(';')[0]?.trim() || 'application/octet-stream';
  return {
    track,
    data,
    blob: new Blob([data as unknown as BlobPart], { type: mime }),
    filename: buildFilename(track),
  };
}
