// Typed /v1 endpoints (PRD 11) over one shared client.
import Constants from 'expo-constants';
import type {
  CreateCreatorBody,
  CreateCreatorResponse,
  CreatorMe,
  KeyPublicResponse,
  OtpRequestBody,
  OtpRequestResponse,
  OtpVerifyBody,
  OtpVerifyResponse,
  OwnRecordsPage,
  PatchCreatorBody,
  RecordBody,
  RecordCreated,
  RecordPublic,
  ReplaceKeyBody,
  ReplaceKeyResponse,
} from '@pixelproof/proto';

import { ApiClient, type RequestSigner } from '@/api/client';
import { randomBytes } from '@/crypto/hash';

export { ApiError } from '@/api/client';
export type { RequestSigner } from '@/api/client';

const baseUrl =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ?? 'https://192.168.43.10';

export const client = new ApiClient({ baseUrl, randomBytes });

export const api = {
  syncClock: () => client.syncClock(),
  // `satisfies` makes tsc check these literal bodies against the shared API
  // types: RequestOptions.body is `unknown`, so a wrong field name (this once
  // sent { phone } after the switch to email) would otherwise compile.
  otpRequest: (email: string) =>
    client.request<OtpRequestResponse>('POST', '/v1/otp/request', { body: { email } satisfies OtpRequestBody }),
  otpVerify: (otp_id: string, code: string) =>
    client.request<OtpVerifyResponse>('POST', '/v1/otp/verify', { body: { otp_id, code } satisfies OtpVerifyBody }),
  createCreator: (token: string, body: CreateCreatorBody) =>
    client.request<CreateCreatorResponse>('POST', '/v1/creators', { bearer: token, body }),
  replaceKeyWithToken: (token: string, body: ReplaceKeyBody) =>
    client.request<ReplaceKeyResponse>('POST', '/v1/keys/replace', { bearer: token, body }),
  /** CONTRACTS 2.1b: the body (new key PoP) is bound to this request's nonce. */
  replaceKeySigned: (signer: RequestSigner, bodyFor: (nonce: string) => ReplaceKeyBody) =>
    client.request<ReplaceKeyResponse>('POST', '/v1/keys/replace', { signer, bodyFor }),
  getMe: (signer: RequestSigner) => client.request<CreatorMe>('GET', '/v1/creators/me', { signer }),
  patchMe: (signer: RequestSigner, body: PatchCreatorBody) =>
    client.request<CreatorMe>('PATCH', '/v1/creators/me', { signer, body }),
  deleteMe: (signer: RequestSigner) => client.request<void>('DELETE', '/v1/creators/me', { signer }),
  postRecord: (signer: RequestSigner, body: RecordBody) =>
    client.request<RecordCreated>('POST', '/v1/records', { signer, body }),
  listRecords: (signer: RequestSigner, cursor?: string) =>
    client.request<OwnRecordsPage>('GET', '/v1/records', {
      signer,
      query: cursor ? { cursor, limit: '100' } : { limit: '100' },
    }),
  getRecord: (photoId: string) => client.request<RecordPublic>('GET', `/v1/records/${photoId}`),
  unpublishRecord: (signer: RequestSigner, photoId: string) =>
    client.request<void>('DELETE', `/v1/records/${photoId}`, { signer }),
  getKey: (keyId: string) => client.request<KeyPublicResponse>('GET', `/v1/keys/${keyId}`),
};
