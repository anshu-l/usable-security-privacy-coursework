/**
 * Metadata findings (SPEC §7.2).
 *
 * Reads EXIF, XMP, PNG text chunks and Content Credentials (C2PA/JUMBF) markers with the
 * bounded readers in ./formats, and turns them into findings:
 *   - ai_claim             (type "claim"): an UNVERIFIED label saying the image was made by AI,
 *                          including the IPTC digital source type inside Content Credentials
 *                          (C2PA). The C2PA signature is NOT checked here, so it stays unverified.
 *   - content_credentials  (note): a C2PA marker is present; not checked in this version
 *   - camera               (note): EXIF Make/Model present; never evidence of anything
 *   - no_metadata          (note): nothing found; normal for shared images
 *   - unreadable           (note): the file's structure was damaged or the time budget ran out
 *
 * Never throws for bad input: a parse failure becomes an "unreadable" finding. Raw values
 * are cleaned, cut to 200 characters, and must only ever be rendered as text.
 */
import { STRINGS } from '../shared/strings.en';
import { cleanRawValue, decodeText, indexOfAscii, matchesAscii, ParseError, slice, u16be, u32be } from './formats/bytes';
import { readJpegStructure } from './formats/jpeg';
import { readPngStructure } from './formats/png';
import { parseExif, type ExifFields } from './formats/tiff';
import { readWebpStructure } from './formats/webp';
import { scanXmp, type XmpFacts } from './formats/xmp';
import type { ImageFormat } from './intake';

export type MetadataFindingKind = 'ai_claim' | 'content_credentials' | 'camera' | 'no_metadata' | 'unreadable';

export type MetadataSource = keyof typeof STRINGS.metadata.sources;

export interface MetadataFinding {
  readonly kind: MetadataFindingKind;
  readonly type: 'claim' | 'note';
  readonly source: MetadataSource;
  /** Plain-English explanation (from strings.en.ts). */
  readonly sentence: string;
  /** Cleaned raw value for Details (max 200 characters), or null. Render as text only. */
  readonly rawValue: string | null;
}

export interface MetadataReport {
  readonly findings: readonly MetadataFinding[];
  readonly hasAiClaim: boolean;
  readonly hasCameraExif: boolean;
  readonly hasContentCredentials: boolean;
  /** False if part of the file couldn't be read (damaged, or time budget exceeded). */
  readonly complete: boolean;
}

export const METADATA_TIME_BUDGET_MS = 200;
const MAX_CLAIMS = 5;
const MAX_TEXT_BYTES = 64 * 1024;

/** AI tools named in SPEC §7.2 (matched in EXIF Software, XMP CreatorTool, PNG "Software"). */
const AI_TOOLS: readonly RegExp[] = [
  /\bdall[\s·._-]?e\b/i,
  /\bmidjourney\b/i,
  /\bstable[\s_-]?diffusion\b/i,
  /\bfirefly\b/i,
  /\bimagen\b/i,
  /\bgemini\b/i,
  /\bchat[\s-]?gpt\b/i,
  /\bopen[\s-]?ai\b/i,
  /\bflux\b/i,
  /\bideogram\b/i,
  /\bleonardo(?:\.ai)?\b/i,
  /\bnovel[\s-]?ai\b/i,
  /\bcomfy[\s-]?ui\b/i,
];

/** IPTC digital source types that mean "made by generative AI" (SPEC §7.2). */
const AI_SOURCE_TYPES: ReadonlySet<string> = new Set(['trainedAlgorithmicMedia', 'compositeWithTrainedAlgorithmicMedia']);

/** PNG text keywords written by image generators (Automatic1111, ComfyUI, …). */
const AI_PNG_KEYWORDS: ReadonlySet<string> = new Set(['parameters', 'prompt', 'workflow']);

/** Automatic1111-style generation settings ("Steps: 20, Sampler: …, CFG scale: 7, Seed: …"). */
const GENERATION_SETTINGS = /\b(?:Steps|Sampler|CFG scale|Seed|Model hash|Negative prompt)\s?:/g;

export function namesAiTool(text: string): boolean {
  return AI_TOOLS.some((pattern) => pattern.test(text));
}

export function looksLikeGenerationSettings(text: string): boolean {
  return (text.slice(0, MAX_TEXT_BYTES).match(GENERATION_SETTINGS) ?? []).length >= 2;
}

/** IPTC source type from a URI such as http://cv.iptc.org/newscodes/digitalsourcetype/<code>. */
export function isAiSourceType(value: string): boolean {
  const code = value.trim().split('/').pop() ?? '';
  return AI_SOURCE_TYPES.has(code);
}

// ---------------------------------------------------------------------------
// Collecting raw facts from each format
// ---------------------------------------------------------------------------

interface Collected {
  exif: ExifFields | null;
  xmp: XmpFacts[];
  pngText: { keyword: string; text: string | null }[];
  c2pa: boolean;
  /** Raw C2PA (JUMBF) bytes, reassembled; scanned for the IPTC digital source type. */
  c2paBlocks: Uint8Array[];
  damaged: boolean;
}

/** At most this many C2PA bytes are kept and scanned (manifests are usually a few KB–MB). */
const MAX_C2PA_BYTES = 8 * 1024 * 1024;

function addC2pa(target: Collected, block: Uint8Array): void {
  target.c2pa = true;
  const used = target.c2paBlocks.reduce((n, b) => n + b.length, 0);
  if (used + block.length <= MAX_C2PA_BYTES) target.c2paBlocks.push(block);
}

type Clock = () => number;

function emptyCollected(): Collected {
  return { exif: null, xmp: [], pngText: [], c2pa: false, c2paBlocks: [], damaged: false };
}

function mergeExif(target: Collected, block: Uint8Array): void {
  try {
    target.exif = { ...(target.exif ?? {}), ...parseExif(block) };
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    target.damaged = true;
  }
}

function addXmp(target: Collected, bytes: Uint8Array): void {
  target.xmp.push(scanXmp(decodeText(bytes, 'utf-8', MAX_TEXT_BYTES * 4)));
}

const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\u0000';
const XMP_EXTENSION_HEADER = 'http://ns.adobe.com/xmp/extension/\u0000';

/**
 * JPEG stores a JUMBF box across APP11 segments: "JP", 2-byte box instance, 4-byte sequence
 * number, then the payload. Continuation segments (sequence > 1) repeat the 8-byte box
 * header, which is dropped so the pieces join up exactly.
 */
function reassembleApp11(pieces: readonly { instance: number; sequence: number; data: Uint8Array }[]): Uint8Array[] {
  const byInstance = new Map<number, { sequence: number; data: Uint8Array }[]>();
  for (const piece of pieces) {
    const list = byInstance.get(piece.instance) ?? [];
    list.push(piece);
    byInstance.set(piece.instance, list);
  }
  return [...byInstance.values()].map((list) => {
    const parts = list
      .sort((a, b) => a.sequence - b.sequence)
      .map((p, i) => (i === 0 ? p.data : p.data.subarray(Math.min(8, p.data.length))));
    const total = parts.reduce((n, p) => n + p.length, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    return joined;
  });
}

function collectJpeg(bytes: Uint8Array, out: Collected, overBudget: () => boolean): void {
  const structure = readJpegStructure(bytes);
  if (structure.status !== 'complete') out.damaged = true;
  const app11: { instance: number; sequence: number; data: Uint8Array }[] = [];
  for (const segment of structure.segments) {
    if (overBudget()) return;
    const data = slice(bytes, segment.dataStart, segment.dataLength);
    if (segment.marker === 0xe1) {
      if (matchesAscii(data, 0, 'Exif\u0000\u0000')) mergeExif(out, data);
      else if (matchesAscii(data, 0, XMP_HEADER)) addXmp(out, data.subarray(XMP_HEADER.length));
      // Extended XMP: 32-byte GUID + 4-byte full length + 4-byte offset, then text.
      else if (matchesAscii(data, 0, XMP_EXTENSION_HEADER)) addXmp(out, data.subarray(XMP_EXTENSION_HEADER.length + 40));
    } else if (segment.marker === 0xeb && matchesAscii(data, 0, 'JP') && data.length > 8) {
      // APP11 JUMBF (JPEG XT): "JP" + box instance (2) + sequence (4) + payload.
      app11.push({ instance: u16be(data, 2), sequence: u32be(data, 4), data: data.subarray(8) });
    }
  }
  for (const box of reassembleApp11(app11)) {
    if (indexOfAscii(box, 'c2pa') !== -1) addC2pa(out, box);
  }
}

/** Splits "keyword\0rest" (PNG text chunks). Keywords are 1–79 Latin-1 characters. */
function splitKeyword(data: Uint8Array): { keyword: string; rest: Uint8Array } | null {
  const nul = data.subarray(0, 80).indexOf(0);
  if (nul < 1) return null;
  return { keyword: decodeText(data.subarray(0, nul), 'latin1', 80), rest: data.subarray(nul + 1) };
}

function collectPng(bytes: Uint8Array, out: Collected, overBudget: () => boolean): void {
  const structure = readPngStructure(bytes);
  if (structure.status !== 'complete') out.damaged = true;
  for (const chunk of structure.chunks) {
    if (overBudget()) return;
    if (chunk.type === 'IDAT') continue;
    const data = slice(bytes, chunk.dataStart, chunk.dataLength);
    switch (chunk.type) {
      case 'tEXt': {
        const parts = splitKeyword(data);
        if (parts) out.pngText.push({ keyword: parts.keyword, text: decodeText(parts.rest, 'latin1', MAX_TEXT_BYTES) });
        break;
      }
      case 'zTXt': {
        // Compressed text is not decompressed (decompression-bomb risk); the keyword is enough.
        const parts = splitKeyword(data);
        if (parts) out.pngText.push({ keyword: parts.keyword, text: null });
        break;
      }
      case 'iTXt': {
        const parts = splitKeyword(data);
        if (!parts) break;
        const compressed = parts.rest[0] === 1;
        // Skip compression flag + method, then language tag and translated keyword (NUL-terminated).
        let rest = parts.rest.subarray(2);
        for (let i = 0; i < 2; i++) {
          const nul = rest.indexOf(0);
          rest = nul === -1 ? new Uint8Array(0) : rest.subarray(nul + 1);
        }
        const text = compressed ? null : decodeText(rest, 'utf-8', MAX_TEXT_BYTES * 4);
        if (parts.keyword === 'XML:com.adobe.xmp') {
          if (text !== null) out.xmp.push(scanXmp(text));
        } else {
          out.pngText.push({ keyword: parts.keyword, text });
        }
        break;
      }
      case 'eXIf':
        mergeExif(out, data);
        break;
      case 'caBX':
        addC2pa(out, data);
        break;
      default:
        break;
    }
  }
}

function collectWebp(bytes: Uint8Array, out: Collected, overBudget: () => boolean): void {
  const structure = readWebpStructure(bytes);
  if (structure.status !== 'complete') out.damaged = true;
  for (const chunk of structure.chunks) {
    if (overBudget()) return;
    const data = slice(bytes, chunk.dataStart, chunk.dataLength);
    if (chunk.type === 'EXIF') mergeExif(out, data);
    else if (chunk.type === 'XMP ') addXmp(out, data);
    else if (chunk.type === 'C2PA') addC2pa(out, data);
  }
}

// ---------------------------------------------------------------------------
// Turning facts into findings
// ---------------------------------------------------------------------------

function finding(kind: MetadataFindingKind, source: MetadataSource, rawValue: string | null): MetadataFinding {
  const sentence =
    kind === 'ai_claim' ? STRINGS.metadata.aiClaim
    : kind === 'content_credentials' ? STRINGS.metadata.contentCredentials
    : kind === 'camera' ? STRINGS.metadata.camera
    : kind === 'no_metadata' ? STRINGS.metadata.noMetadata
    : STRINGS.metadata.unreadable;
  return {
    kind,
    type: kind === 'ai_claim' ? 'claim' : 'note',
    source,
    sentence,
    rawValue: rawValue === null ? null : cleanRawValue(rawValue),
  };
}

/** IPTC source-type URIs inside C2PA assertions (CBOR text, so plain bytes). */
const C2PA_AI_SOURCE_TYPES = ['/trainedAlgorithmicMedia', '/compositeWithTrainedAlgorithmicMedia'] as const;

/** The AI source type named in a C2PA manifest, e.g. "trainedAlgorithmicMedia", or null. */
export function c2paAiSourceType(blocks: readonly Uint8Array[]): string | null {
  for (const block of blocks) {
    for (const needle of C2PA_AI_SOURCE_TYPES) {
      if (indexOfAscii(block, needle) !== -1) return needle.slice(1);
    }
  }
  return null;
}

function claimsFrom(facts: Collected): MetadataFinding[] {
  const claims: MetadataFinding[] = [];
  const c2paType = c2paAiSourceType(facts.c2paBlocks);
  if (c2paType !== null) claims.push(finding('ai_claim', 'c2pa_digital_source_type', c2paType));
  const exif = facts.exif ?? {};
  if (exif.software && namesAiTool(exif.software)) claims.push(finding('ai_claim', 'exif_software', exif.software));
  for (const [text, source] of [
    [exif.imageDescription, 'exif_description'],
    [exif.userComment, 'exif_user_comment'],
  ] as const) {
    if (text && looksLikeGenerationSettings(text)) claims.push(finding('ai_claim', source, text));
  }
  for (const xmp of facts.xmp) {
    if (xmp.digitalSourceType && isAiSourceType(xmp.digitalSourceType)) {
      claims.push(finding('ai_claim', 'xmp_digital_source_type', xmp.digitalSourceType));
    }
    if (xmp.creatorTool && namesAiTool(xmp.creatorTool)) {
      claims.push(finding('ai_claim', 'xmp_creator_tool', xmp.creatorTool));
    }
  }
  for (const { keyword, text } of facts.pngText) {
    const key = keyword.toLowerCase();
    const isGeneratorKeyword = AI_PNG_KEYWORDS.has(key);
    const namesTool = key === 'software' && text !== null && namesAiTool(text);
    const settings = (key === 'comment' || key === 'description') && text !== null && looksLikeGenerationSettings(text);
    if (isGeneratorKeyword || namesTool || settings) {
      claims.push(finding('ai_claim', 'png_text', text === null ? `${keyword}: (compressed)` : `${keyword}: ${text}`));
    }
  }
  return claims.slice(0, MAX_CLAIMS);
}

/**
 * Reads metadata findings from an already-validated image (format from magic bytes).
 * `clock` is injectable for tests; the default budget is 200 ms.
 */
export function readMetadata(
  bytes: Uint8Array,
  format: ImageFormat,
  options: { clock?: Clock; budgetMs?: number } = {},
): MetadataReport {
  const clock = options.clock ?? (() => performance.now());
  const deadline = clock() + (options.budgetMs ?? METADATA_TIME_BUDGET_MS);
  let timedOut = false;
  const overBudget = (): boolean => {
    if (clock() > deadline) timedOut = true;
    return timedOut;
  };

  const facts = emptyCollected();
  try {
    if (format === 'jpeg') collectJpeg(bytes, facts, overBudget);
    else if (format === 'png') collectPng(bytes, facts, overBudget);
    else collectWebp(bytes, facts, overBudget);
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    facts.damaged = true;
  }

  const claims = claimsFrom(facts);
  const make = facts.exif?.make ?? '';
  const model = facts.exif?.model ?? '';
  const hasCameraExif = make.length > 0 || model.length > 0;
  const hasContentCredentials = facts.c2pa || facts.xmp.some((x) => x.mentionsC2pa);
  const foundAnything =
    facts.exif !== null || facts.xmp.length > 0 || facts.pngText.length > 0 || hasContentCredentials;

  const findings: MetadataFinding[] = [...claims];
  if (hasContentCredentials) findings.push(finding('content_credentials', 'c2pa_marker', null));
  if (hasCameraExif) {
    const camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
    findings.push(finding('camera', 'exif_camera', camera.trim()));
  }
  const complete = !facts.damaged && !timedOut;
  if (!complete) findings.push(finding('unreadable', 'none', null));
  else if (!foundAnything) findings.push(finding('no_metadata', 'none', null));

  return {
    findings,
    hasAiClaim: claims.length > 0,
    hasCameraExif,
    hasContentCredentials,
    complete,
  };
}
