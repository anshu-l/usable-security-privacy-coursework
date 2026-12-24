// Device-signed request headers (CONTRACTS 2.2). Pure: the caller supplies
// time, nonce and a sign function, so the vectors can pin the output.
import { buildReqMessage, EMPTY_SHA256 } from '@pixelproof/proto';

import { sha256HexSync } from '@/crypto/hash';

export interface SignedRequestParts {
  method: string;
  path: string;
  query?: string | Record<string, string>;
  body?: string;
  keyId: string;
  timestamp: number;
  nonce: string;
  sign: (message: string) => string;
}

export interface SignedHeaders {
  'X-PX-Key-Id': string;
  'X-PX-Timestamp': string;
  'X-PX-Nonce': string;
  'X-PX-Signature': string;
}

export function signRequest(p: SignedRequestParts): { headers: SignedHeaders; message: string } {
  const timestamp = String(Math.floor(p.timestamp));
  const bodySha = p.body === undefined || p.body === '' ? EMPTY_SHA256 : sha256HexSync(p.body);
  const message = buildReqMessage({
    method: p.method,
    path: p.path,
    query: p.query,
    timestamp,
    nonce: p.nonce,
    bodySha256Hex: bodySha,
  });
  return {
    message,
    headers: {
      'X-PX-Key-Id': p.keyId,
      'X-PX-Timestamp': timestamp,
      'X-PX-Nonce': p.nonce,
      'X-PX-Signature': p.sign(message),
    },
  };
}
