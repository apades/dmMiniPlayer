import { buildFilename, YoutubeAudioError } from './player.js';
import type { AudioFile, AudioTrack } from './types.js';

interface DownloadsApi {
  download(options: {
    url: string;
    filename?: string;
    saveAs?: boolean;
    conflictAction?: 'uniquify' | 'overwrite' | 'prompt';
  }): Promise<number>;
}

interface ChromeLike {
  downloads?: DownloadsApi;
}

interface SaveOptions {
  filename?: string;
  /** Show the "Save as" dialog. Defaults to false. */
  saveAs?: boolean;
  conflictAction?: 'uniquify' | 'overwrite' | 'prompt';
}

function chromeApi(): ChromeLike | undefined {
  return (globalThis as { chrome?: ChromeLike }).chrome;
}

/**
 * Hand the stream URL to `chrome.downloads`. The browser downloads directly, so the file
 * never enters extension memory and the download survives worker/popup shutdown.
 * Requires the `downloads` permission.
 */
export async function saveWithDownloadsApi(track: AudioTrack, options: SaveOptions = {}): Promise<number> {
  const downloads = chromeApi()?.downloads;
  if (!downloads) {
    throw new YoutubeAudioError('chrome.downloads is unavailable; call this from an extension page with the "downloads" permission');
  }

  return downloads.download({
    url: track.url,
    filename: options.filename ?? buildFilename(track),
    saveAs: options.saveAs ?? false,
    conflictAction: options.conflictAction ?? 'uniquify',
  });
}

/**
 * Save an already-fetched file. Uses `chrome.downloads` when available, otherwise an
 * `<a download>` click. Must run where `Blob`/`URL` and (for the fallback) `document` exist,
 * e.g. an extension page or offscreen document — not a service worker.
 */
export async function saveFile(file: AudioFile, options: SaveOptions = {}): Promise<number | null> {
  const filename = options.filename ?? file.filename;
  const objectUrl = URL.createObjectURL(file.blob);
  const revoke = (): void => {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  };

  const downloads = chromeApi()?.downloads;
  if (downloads) {
    revoke();
    return downloads.download({
      url: objectUrl,
      filename,
      saveAs: options.saveAs ?? false,
      conflictAction: options.conflictAction ?? 'uniquify',
    });
  }

  if (typeof document === 'undefined') {
    URL.revokeObjectURL(objectUrl);
    throw new YoutubeAudioError(
      'No chrome.downloads and no document: save from an extension page or offscreen document.',
    );
  }

  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  revoke();
  return null;
}
