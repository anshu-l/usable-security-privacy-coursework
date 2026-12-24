// Re-exports so decide.ts depends only on proto (pure) plus a structural
// detect result that matches wm-core's DetectResult without importing it.
export { buildRecMessage } from '@pixelproof/proto';
export type { KeyPublicResponse, ProofFile, RecordPublic } from '@pixelproof/proto';

export interface DetectResultLike {
  found: boolean;
  photoId: string | null;
  version: number | null;
  scheme: 'A' | 'B' | null;
  rung: number | null;
  bitErrorRate: number | null;
}
