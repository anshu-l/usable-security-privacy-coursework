import type { MetadataSummary, RgbaImage } from '@pixelproof/wm-core';
import type { OtpPurpose, ProofFile } from '@pixelproof/proto';

import type { DecodeInfo } from '@/image/skiaCodec';
import type { Verdict } from '@/verify/decide';
import { createStore } from '@/state/store';

export interface OnboardingSession {
  email: string | null;
  otpId: string | null;
  resendAfterS: number;
  expiresInS: number;
  token: string | null;
  purpose: OtpPurpose | null;
}
export const onboarding = createStore<OnboardingSession>({
  email: null,
  otpId: null,
  resendAfterS: 30,
  expiresInS: 600,
  token: null,
  purpose: null,
});

export interface ExistingMark {
  photoId: string;
  own: boolean;
  creatorName: string;
}

export interface ProtectSession {
  sourceName: string | null;
  image: RgbaImage | null;
  decodeInfo: DecodeInfo | null;
  metadata: MetadataSummary | null;
  looksLikeScreenshot: boolean;
  existingMark: ExistingMark | null;
  sealOnly: boolean;
  result: { photoId: string; fileUri: string; width: number; height: number; sealOnly: boolean } | null;
}
const emptyProtect: ProtectSession = {
  sourceName: null,
  image: null,
  decodeInfo: null,
  metadata: null,
  looksLikeScreenshot: false,
  existingMark: null,
  sealOnly: false,
  result: null,
};
export const protectSession = createStore<ProtectSession>(emptyProtect);

export interface CheckExtras {
  estimatedQuality: number | null;
  metadata: MetadataSummary | null;
}

export interface CheckSession {
  photoBytes: Uint8Array | null;
  photoName: string | null;
  proof: ProofFile | null;
  proofName: string | null;
  verdict: Verdict | null;
  extras: CheckExtras | null;
}
export const checkSession = createStore<CheckSession>({
  photoBytes: null,
  photoName: null,
  proof: null,
  proofName: null,
  verdict: null,
  extras: null,
});
