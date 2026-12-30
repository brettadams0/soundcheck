import type {
  ActionRecord,
  ImportSummary,
  LibrarySnapshot,
  StreamEvent,
  VirtualFolder,
} from '../types/domain';
import { stripPiiRecord } from '../utils/pii';

const DB_NAME = 'soundcheckDB';
const DB_VERSION = 1;
const STORE_KV = 'kv';

export interface VaultDataset {
  streams: StreamEvent[];
  library: LibrarySnapshot;
  inferences: string[];
  importSummary: ImportSummary;
}

const memoryFallback = new Map<string, unknown>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to open soundcheckDB'));
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  if (!hasIndexedDb()) {
    return (memoryFallback.get(key) as T | undefined) ?? null;
  }
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      db.close();
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return (memoryFallback.get(key) as T | undefined) ?? null;
  }
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  memoryFallback.set(key, value);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      db.close();
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Keep memory fallback intact
  }
}

async function kvDelete(key: string): Promise<void> {
  memoryFallback.delete(key);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      db.close();
      tx.objectStore(STORE_KV).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

/**
 * Archives saved before `savedItemsVerified` treated every played episode, show and artist as saved,
 * and guessed progress. The two sources can no longer be told apart, so drop what cannot be trusted.
 */
function distrustOldArchive(vault: VaultDataset): VaultDataset {
  if (vault.importSummary.savedItemsVerified) return vault;
  return {
    ...vault,
    library: {
      ...vault.library,
      followedArtists: [],
      followedShows: vault.library.followedShows.filter(show => show.description !== 'Imported from Streaming History.'),
      savedEpisodes: vault.library.savedEpisodes
        .filter(ep => ep.releaseDate)
        .map(ep => ({ ...ep, durationMs: 0, hasResumePoint: false, resumePoint: { fullyPlayed: false, resumePositionMs: 0 } })),
    },
  };
}

export const soundcheckDb = {
  async saveExportVault(dataset: VaultDataset): Promise<void> {
    // Defense-in-depth: scrub any stray PII keys before persisting to IndexedDB
    const safeStreams = dataset.streams.map((ev) =>
      stripPiiRecord(ev as unknown as Record<string, unknown>) as unknown as StreamEvent,
    );
    await kvSet<VaultDataset>('export_vault', {
      ...dataset,
      streams: safeStreams,
    });
  },

  async loadExportVault(): Promise<VaultDataset | null> {
    const vault = await kvGet<VaultDataset>('export_vault');
    return vault && distrustOldArchive(vault);
  },

  async clearExportVault(): Promise<void> {
    await kvDelete('export_vault');
  },

  async saveFolders(folders: VirtualFolder[]): Promise<void> {
    await kvSet('virtual_folders', folders);
  },

  async loadFolders(): Promise<VirtualFolder[] | null> {
    return kvGet<VirtualFolder[]>('virtual_folders');
  },

  async savePinned(playlistIds: string[]): Promise<void> {
    await kvSet('pinned_playlists', playlistIds);
  },

  async loadPinned(): Promise<string[] | null> {
    return kvGet<string[]>('pinned_playlists');
  },

  async saveActionHistory(actions: ActionRecord[]): Promise<void> {
    // Keep most recent 25 snapshots to avoid bloating IndexedDB
    await kvSet('action_history', actions.slice(0, 25));
  },

  async loadActionHistory(): Promise<ActionRecord[] | null> {
    return kvGet<ActionRecord[]>('action_history');
  },

  async purgeAll(): Promise<void> {
    memoryFallback.clear();
    if (!hasIndexedDb()) return;
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  },
};
