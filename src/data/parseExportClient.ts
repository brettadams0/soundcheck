import { parseSpotifyExportBuffers, type ParsedExportResult, type RawFileInput } from './exportParser';

/**
 * Parses uploaded Spotify ZIP/JSON files off-main-thread via Web Worker when supported,
 * with clean fallback to direct synchronous parsing in environments without Workers.
 */
export async function parseSpotifyExportFiles(files: File[]): Promise<ParsedExportResult> {
  const buffers: RawFileInput[] = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    })),
  );

  if (typeof Worker === 'undefined') {
    return parseSpotifyExportBuffers(buffers);
  }

  return new Promise<ParsedExportResult>((resolve, reject) => {
    try {
      const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ ok: boolean; result?: ParsedExportResult; error?: string }>) => {
        worker.terminate();
        if (event.data.ok && event.data.result) {
          resolve(event.data.result);
        } else {
          reject(new Error(event.data.error || 'Export parsing failed.'));
        }
      };
      worker.onerror = () => {
        worker.terminate();
        // Graceful fallback if worker bundling/init fails
        try {
          resolve(parseSpotifyExportBuffers(buffers));
        } catch (err) {
          reject(err);
        }
      };
      worker.postMessage({ files: buffers });
    } catch {
      try {
        resolve(parseSpotifyExportBuffers(buffers));
      } catch (err) {
        reject(err);
      }
    }
  });
}
