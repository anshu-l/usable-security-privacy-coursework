// On-phone database: "My protected photos", records cached for "using a
// saved record", and small non-secret profile values. Home reads only this.
import * as SQLite from 'expo-sqlite';
import type { RecordPublic } from '@pixelproof/proto';

export type PhotoStatus = 'active' | 'unpublished' | 'restored';

export interface ProtectedPhoto {
  photo_id: string;
  file_uri: string | null; // null for rows rebuilt by "Restore my list"
  thumb_uri: string | null;
  width: number;
  height: number;
  received_at: string;
  status: PhotoStatus;
  image_sha256: string;
  phash: string | null;
  signed_at: string | null;
  signature: string | null;
  key_id: string | null;
  wm_version: number;
  sealed_without_mark: number;
}

export type MetaKey =
  | 'key_id'
  | 'creator_code'
  | 'display_mode'
  | 'display_name'
  | 'public_key'
  | 'key_created_at'
  | 'email_hint'
  | 'key_status';

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS protected_photos (
  photo_id TEXT PRIMARY KEY NOT NULL,
  file_uri TEXT,
  thumb_uri TEXT,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  image_sha256 TEXT NOT NULL,
  phash TEXT,
  signed_at TEXT,
  signature TEXT,
  key_id TEXT,
  wm_version INTEGER NOT NULL DEFAULT 1,
  sealed_without_mark INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS protected_photos_received ON protected_photos (received_at DESC);
CREATE TABLE IF NOT EXISTS cached_records (
  photo_id TEXT PRIMARY KEY NOT NULL,
  record_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY NOT NULL,
  v TEXT
);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('pixelproof.db');
      await db.execAsync(SCHEMA);
      return db;
    })();
  }
  return dbPromise;
}

// --- My protected photos ----------------------------------------------------

export async function listProtectedPhotos(): Promise<ProtectedPhoto[]> {
  const db = await getDb();
  return db.getAllAsync<ProtectedPhoto>('SELECT * FROM protected_photos ORDER BY received_at DESC');
}

export async function getProtectedPhoto(photoId: string): Promise<ProtectedPhoto | null> {
  const db = await getDb();
  return db.getFirstAsync<ProtectedPhoto>('SELECT * FROM protected_photos WHERE photo_id = ?', photoId);
}

export async function saveProtectedPhoto(p: ProtectedPhoto): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO protected_photos
     (photo_id, file_uri, thumb_uri, width, height, received_at, status, image_sha256, phash, signed_at, signature, key_id, wm_version, sealed_without_mark)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.photo_id,
    p.file_uri,
    p.thumb_uri,
    p.width,
    p.height,
    p.received_at,
    p.status,
    p.image_sha256,
    p.phash,
    p.signed_at,
    p.signature,
    p.key_id,
    p.wm_version,
    p.sealed_without_mark,
  );
}

/** "Restore my list": adds rows we do not have; never overwrites local files. */
export async function mergeRestoredPhoto(p: ProtectedPhoto): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO protected_photos
     (photo_id, file_uri, thumb_uri, width, height, received_at, status, image_sha256, phash, signed_at, signature, key_id, wm_version, sealed_without_mark)
     VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, 1, 0)`,
    p.photo_id,
    p.width,
    p.height,
    p.received_at,
    p.status,
    p.image_sha256,
  );
}

export async function setPhotoStatus(photoId: string, status: PhotoStatus): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE protected_photos SET status = ? WHERE photo_id = ?', status, photoId);
}

// --- Cached records ---------------------------------------------------------

export async function cacheRecord(rec: RecordPublic): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO cached_records (photo_id, record_json, fetched_at) VALUES (?, ?, ?)',
    rec.photo_id,
    JSON.stringify(rec),
    Math.floor(Date.now() / 1000),
  );
}

export async function getCachedRecord(photoId: string): Promise<RecordPublic | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ record_json: string }>('SELECT record_json FROM cached_records WHERE photo_id = ?', photoId);
  if (!row) return null;
  try {
    return JSON.parse(row.record_json) as RecordPublic;
  } catch {
    return null;
  }
}

/** A record that later returned 404 (unpublished) must not be reused. */
export async function dropCachedRecord(photoId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM cached_records WHERE photo_id = ?', photoId);
}

// --- Meta -------------------------------------------------------------------

export async function getMeta(k: MetaKey): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ v: string | null }>('SELECT v FROM meta WHERE k = ?', k);
  return row?.v ?? null;
}

export async function setMeta(values: Partial<Record<MetaKey, string | null>>): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const [k, v] of Object.entries(values)) {
      await db.runAsync('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, v ?? null);
    }
  });
}

export async function getAllMeta(): Promise<Partial<Record<MetaKey, string>>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ k: MetaKey; v: string | null }>('SELECT k, v FROM meta');
  const out: Partial<Record<MetaKey, string>> = {};
  for (const r of rows) if (r.v !== null) out[r.k] = r.v;
  return out;
}

/** Account deletion: forget everything on this phone. */
export async function wipeLocalData(): Promise<void> {
  const db = await getDb();
  await db.execAsync('DELETE FROM protected_photos; DELETE FROM cached_records; DELETE FROM meta;');
}
