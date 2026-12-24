// Account summary from the local database and secure store (no network, no
// prompt), so Home and Profile open without a fingerprint request.
import type { DisplayMode } from '@pixelproof/proto';

import { getAllMeta, setMeta } from '@/db/local';
import { getKeyMode, type KeyMode } from '@/crypto/keys';
import { createStore } from '@/state/store';

export interface Account {
  loaded: boolean;
  registered: boolean;
  keyId: string | null;
  creatorCode: string | null;
  displayMode: DisplayMode;
  displayName: string | null;
  publicKey: string | null;
  keyMode: KeyMode | null;
  keyStatus: 'active' | 'revoked' | null;
  emailHint: string | null;
}

export const account = createStore<Account>({
  loaded: false,
  registered: false,
  keyId: null,
  creatorCode: null,
  displayMode: 'hidden',
  displayName: null,
  publicKey: null,
  keyMode: null,
  keyStatus: null,
  emailHint: null,
});

export async function loadAccount(): Promise<Account> {
  const [meta, keyMode] = await Promise.all([getAllMeta(), getKeyMode().catch(() => null)]);
  account.set({
    loaded: true,
    registered: !!meta.key_id && keyMode !== null,
    keyId: meta.key_id ?? null,
    creatorCode: meta.creator_code ?? null,
    displayMode: meta.display_mode === 'named' ? 'named' : 'hidden',
    displayName: meta.display_name ?? null,
    publicKey: meta.public_key ?? null,
    keyMode,
    keyStatus: meta.key_status === 'revoked' ? 'revoked' : meta.key_id ? 'active' : null,
    emailHint: meta.email_hint ?? null,
  });
  return account.get();
}

export async function saveAccount(values: Partial<Omit<Account, 'loaded' | 'registered' | 'keyMode'>>): Promise<void> {
  await setMeta({
    ...(values.keyId !== undefined && { key_id: values.keyId }),
    ...(values.creatorCode !== undefined && { creator_code: values.creatorCode }),
    ...(values.displayMode !== undefined && { display_mode: values.displayMode }),
    ...(values.displayName !== undefined && { display_name: values.displayName }),
    ...(values.publicKey !== undefined && { public_key: values.publicKey }),
    ...(values.keyStatus !== undefined && { key_status: values.keyStatus }),
    ...(values.emailHint !== undefined && { email_hint: values.emailHint }),
  });
  await loadAccount();
}
