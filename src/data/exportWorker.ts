import { parseSpotifyExportBuffers, type ParsedExportResult, type RawFileInput } from './exportParser';

interface WorkerRequest {
  files: RawFileInput[];
}

interface WorkerResponse {
  ok: boolean;
  result?: ParsedExportResult;
  error?: string;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  try {
    const result = parseSpotifyExportBuffers(event.data.files);
    const response: WorkerResponse = { ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerResponse = {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse Spotify export.',
    };
    self.postMessage(response);
  }
};
