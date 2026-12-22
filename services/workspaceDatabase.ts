import Dexie, { type Table } from 'dexie';
import { WorkspaceEpisode, AssetLibraryItem, SeriesProject, Series, Episode } from '../core/types';
import { runV2ToV3Migration, runEpisodeTitleFixMigration } from './migrationService';

export const DB_NAME = 'BigBananaDB';
// IndexedDB versions are monotonic. Keep this aligned with the highest
// previously released native schema so existing local projects can reopen.
export const DB_VERSION = 5;

const STORE_NAME = 'projects';
const ASSET_STORE_NAME = 'assetLibrary';
const SP_STORE = 'seriesProjects';
const SERIES_STORE = 'series';
const EP_STORE = 'episodes';
const DEXIE_VERSION = DB_VERSION / 10;

class WorkspaceDexieDatabase extends Dexie {
  projects!: Table<WorkspaceEpisode, string>;
  assetLibrary!: Table<AssetLibraryItem, string>;
  seriesProjects!: Table<SeriesProject, string>;
  series!: Table<Series, string>;
  episodes!: Table<Episode, string>;

  constructor() {
    super(DB_NAME);

    // Dexie opens an existing raw IndexedDB database using the native version divided by 10.
    this.version(DEXIE_VERSION).stores({
      [STORE_NAME]: 'id',
      [ASSET_STORE_NAME]: 'id',
      [SP_STORE]: 'id',
      [SERIES_STORE]: 'id,projectId',
      [EP_STORE]: 'id,projectId,seriesId',
    });
  }
}

export const repositoryDb = new WorkspaceDexieDatabase();

let dbReadyPromise: Promise<void> | null = null;
let migrationPromise: Promise<void> | null = null;

const resetDatabaseState = (): void => {
  dbReadyPromise = null;
  migrationPromise = null;

  if (repositoryDb.isOpen()) {
    repositoryDb.close();
  }
};

const ensureObjectStores = (db: IDBDatabase): void => {
  if (!db.objectStoreNames.contains(STORE_NAME)) {
    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(ASSET_STORE_NAME)) {
    db.createObjectStore(ASSET_STORE_NAME, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(SP_STORE)) {
    db.createObjectStore(SP_STORE, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(SERIES_STORE)) {
    const ss = db.createObjectStore(SERIES_STORE, { keyPath: 'id' });
    ss.createIndex('projectId', 'projectId', { unique: false });
  }
  if (!db.objectStoreNames.contains(EP_STORE)) {
    const es = db.createObjectStore(EP_STORE, { keyPath: 'id' });
    es.createIndex('projectId', 'projectId', { unique: false });
    es.createIndex('seriesId', 'seriesId', { unique: false });
  }
};

repositoryDb.on('versionchange', (event) => {
  console.warn('IndexedDB versionchange detected. Closing Dexie connection.', event);
  resetDatabaseState();
});

repositoryDb.on('blocked', (event) => {
  console.warn('IndexedDB open is blocked by another connection.', event);
});

const isRetriableDbConnectionError = (error: unknown): boolean => {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (
    name === 'DatabaseClosedError' ||
    name === 'AbortError' ||
    name === 'InvalidStateError'
  ) {
    return true;
  }
  return (
    message.includes('database connection is closing') ||
    message.includes('connection is closing') ||
    message.includes('databaseclosederror') ||
    message.includes('versionchange') ||
    (message.includes('closing') && (message.includes('database') || message.includes('connection')))
  );
};

const runNativeMigrationsOnce = async (): Promise<void> => {
  if (migrationPromise) return migrationPromise;

  migrationPromise = new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => {
      migrationPromise = null;
      reject(request.error);
    };
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      ensureObjectStores(db);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
      };
      void (async () => {
        try {
          await runV2ToV3Migration(db);
          await runEpisodeTitleFixMigration(db);
        } catch (error) {
          console.error('Migration error (non-fatal):', error);
        } finally {
          try {
            db.close();
          } catch {}
          resolve();
        }
      })();
    };
  });

  return migrationPromise;
};

const ensureDatabaseReady = async (): Promise<void> => {
  if (dbReadyPromise) return dbReadyPromise;

  dbReadyPromise = (async () => {
    await runNativeMigrationsOnce();
    if (!repositoryDb.isOpen()) {
      await repositoryDb.open();
    }
  })().catch((error) => {
    dbReadyPromise = null;
    throw error;
  });

  return dbReadyPromise;
};

export const withDatabaseRetry = async <T>(
  operation: () => Promise<T>,
  attempt = 0
): Promise<T> => {
  try {
    await ensureDatabaseReady();
    return await operation();
  } catch (error) {
    if (attempt >= 1 || !isRetriableDbConnectionError(error)) {
      throw error;
    }
    console.warn('IndexedDB connection is closing. Reopening and retrying once.', error);
    resetDatabaseState();
    return withDatabaseRetry(operation, attempt + 1);
  }
};
