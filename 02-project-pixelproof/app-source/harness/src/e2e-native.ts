// The only part of the phone the e2e check does not run for real: the Expo /
// React Native native modules. harness/tsconfig.json maps expo-crypto,
// expo-secure-store, expo-local-authentication, expo-sqlite, expo-file-system,
// expo-constants and react-native to this file, so the app's own modules
// (api client, keys, account actions, local DB, protect/check pipelines) run
// unmodified in Node. Several simulated phones can coexist: usePhone() swaps
// the secure store, the SQLite database and the file system underneath the
// app's module-level singletons (call loadAccount() after switching).
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

interface Phone {
  name: string;
  secure: Map<string, string>;
  db: DatabaseSync;
  schemaApplied: boolean;
  files: Map<string, Uint8Array>;
  dirs: Set<string>;
}

const phones = new Map<string, Phone>();
let current: Phone | null = null;
let schemaSql: string | null = null;

/** Biometric / PIN prompts shown so far (PRD 7: one per user action). */
export const prompts = { count: 0 };

export function usePhone(name: string): Phone {
  let p = phones.get(name);
  if (!p) {
    p = { name, secure: new Map(), db: new DatabaseSync(':memory:'), schemaApplied: false, files: new Map(), dirs: new Set() };
    phones.set(name, p);
  }
  current = p;
  return p;
}

export function phone(): Phone {
  if (!current) throw new Error('usePhone() first');
  return current;
}

// --- expo-crypto ------------------------------------------------------------

export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' } as const;

export async function digest(_alg: string, data: Uint8Array): Promise<ArrayBuffer> {
  const h = createHash('sha256').update(data).digest();
  return h.buffer.slice(h.byteOffset, h.byteOffset + h.byteLength) as ArrayBuffer;
}

export function getRandomValues<T extends Uint8Array>(a: T): T {
  a.set(randomBytes(a.length));
  return a;
}

export function getRandomBytes(n: number): Uint8Array {
  return new Uint8Array(randomBytes(n));
}

// --- expo-secure-store --------------------------------------------------------

export interface SecureStoreOptions {
  keychainService?: string;
  requireAuthentication?: boolean;
  authenticationPrompt?: string;
}

const slot = (key: string, o?: SecureStoreOptions) => `${o?.keychainService ?? 'default'}/${key}`;

export async function getItemAsync(key: string, o?: SecureStoreOptions): Promise<string | null> {
  if (o?.requireAuthentication) prompts.count++;
  return phone().secure.get(slot(key, o)) ?? null;
}

export async function setItemAsync(key: string, value: string, o?: SecureStoreOptions): Promise<void> {
  if (o?.requireAuthentication) prompts.count++;
  phone().secure.set(slot(key, o), value);
}

export async function deleteItemAsync(key: string, o?: SecureStoreOptions): Promise<void> {
  phone().secure.delete(slot(key, o));
}

// --- expo-local-authentication ------------------------------------------------

export const SecurityLevel = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 } as const;
export type SecurityLevel = (typeof SecurityLevel)[keyof typeof SecurityLevel];

export async function getEnrolledLevelAsync(): Promise<SecurityLevel> {
  return SecurityLevel.BIOMETRIC_STRONG;
}

export async function authenticateAsync(_o: { promptMessage?: string; disableDeviceFallback?: boolean; cancelLabel?: string }): Promise<{ success: boolean; error?: string }> {
  prompts.count++;
  return { success: true };
}

// --- react-native ---------------------------------------------------------------

const appStateListeners: ((s: string) => void)[] = [];
export const AppState = {
  addEventListener(_event: 'change', fn: (s: string) => void) {
    appStateListeners.push(fn);
    return { remove: () => undefined };
  },
};

/** Simulates the app going to the background (PRD 7: the seed is wiped at once). */
export function emitAppState(s: string): void {
  appStateListeners.forEach((fn) => fn(s));
}

// --- expo-constants ---------------------------------------------------------------

const Constants: { expoConfig?: { extra?: Record<string, unknown> } } = { expoConfig: { extra: {} } };
export default Constants;

// --- expo-sqlite (node:sqlite underneath) ----------------------------------------

type SQLParam = string | number | null;

function sqlDb(): DatabaseSync {
  const p = phone();
  if (!p.schemaApplied && schemaSql) {
    p.db.exec(schemaSql);
    p.schemaApplied = true;
  }
  return p.db;
}

export class SQLiteDatabase {
  async execAsync(sql: string): Promise<void> {
    // The first CREATE TABLE batch is the app's schema; replay it on every new phone.
    if (/CREATE TABLE/i.test(sql)) {
      schemaSql = sql;
      phone().schemaApplied = true;
    }
    phone().db.exec(sql);
  }
  async getAllAsync<T>(sql: string, ...params: SQLParam[]): Promise<T[]> {
    return sqlDb().prepare(sql).all(...params) as T[];
  }
  async getFirstAsync<T>(sql: string, ...params: SQLParam[]): Promise<T | null> {
    return (sqlDb().prepare(sql).get(...params) as T | undefined) ?? null;
  }
  async runAsync(sql: string, ...params: SQLParam[]): Promise<{ changes: number; lastInsertRowId: number }> {
    const r = sqlDb().prepare(sql).run(...params);
    return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
  }
  async withTransactionAsync(fn: () => Promise<void>): Promise<void> {
    const db = sqlDb();
    db.exec('BEGIN');
    try {
      await fn();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

export async function openDatabaseAsync(_name: string): Promise<SQLiteDatabase> {
  return new SQLiteDatabase();
}

// --- expo-file-system (in memory, per phone) -----------------------------------------

type PathPart = string | Directory | File;
const join = (parts: PathPart[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');

export class Directory {
  uri: string;
  constructor(...parts: PathPart[]) {
    this.uri = join(parts);
  }
  get exists(): boolean {
    return phone().dirs.has(this.uri);
  }
  create(_o?: { intermediates?: boolean }): void {
    phone().dirs.add(this.uri);
  }
  delete(): void {
    const p = phone();
    p.dirs.delete(this.uri);
    for (const k of [...p.files.keys()]) if (k.startsWith(`${this.uri}/`)) p.files.delete(k);
  }
}

export class File {
  uri: string;
  constructor(...parts: PathPart[]) {
    this.uri = join(parts);
  }
  get exists(): boolean {
    return phone().files.has(this.uri);
  }
  create(): void {
    phone().files.set(this.uri, new Uint8Array(0));
  }
  delete(): void {
    phone().files.delete(this.uri);
  }
  write(content: string | Uint8Array): void {
    phone().files.set(this.uri, typeof content === 'string' ? new TextEncoder().encode(content) : content.slice());
  }
  bytes(): Uint8Array {
    const b = phone().files.get(this.uri);
    if (!b) throw new Error(`no such file ${this.uri}`);
    return b;
  }
  text(): string {
    return new TextDecoder().decode(this.bytes());
  }
}

export const Paths = { document: new Directory('file:///data/document'), cache: new Directory('file:///data/cache') };
