// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  isAiSourceType,
  looksLikeGenerationSettings,
  namesAiTool,
  readMetadata,
  type MetadataReport,
} from '../../src/engine/metadata';
import { STRINGS } from '../../src/shared/strings.en';
import { buildJpeg, buildPng, buildWebp, xmpPacket } from '../helpers/imageBuilders';

const kinds = (report: MetadataReport): string[] => report.findings.map((f) => f.kind);
const sources = (report: MetadataReport): string[] => report.findings.map((f) => f.source);

describe('AI tool and label matching', () => {
  it.each([
    'Midjourney', 'DALL·E 3', 'DALL-E', 'dalle', 'Stable Diffusion XL', 'Adobe Firefly', 'Google Imagen 3', 'Gemini',
    'ChatGPT', 'OpenAI', 'FLUX.1 [dev]', 'Ideogram', 'Leonardo.Ai', 'NovelAI', 'ComfyUI',
  ])('recognises %s', (name) => {
    expect(namesAiTool(name)).toBe(true);
  });

  it.each(['Adobe Photoshop 25.0', 'GIMP 2.10', 'iOS 17.1', 'Imagenet tools', 'Fluxus', 'Snapseed'])('ignores %s', (name) => {
    expect(namesAiTool(name)).toBe(false);
  });

  it('recognises generation settings and IPTC source types', () => {
    expect(looksLikeGenerationSettings('a cat\nNegative prompt: blurry\nSteps: 20, Sampler: Euler a, CFG scale: 7')).toBe(true);
    expect(looksLikeGenerationSettings('Steps: 3 to success')).toBe(false);
    expect(isAiSourceType('http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia')).toBe(true);
    expect(isAiSourceType('compositeWithTrainedAlgorithmicMedia')).toBe(true);
    expect(isAiSourceType('http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture')).toBe(false);
    expect(isAiSourceType('algorithmicMedia')).toBe(false);
  });
});

describe('readMetadata: JPEG', () => {
  it('finds an AI program name in EXIF Software', () => {
    const report = readMetadata(buildJpeg({ exif: { software: 'Midjourney v6' } }), 'jpeg');
    expect(report.hasAiClaim).toBe(true);
    expect(report.findings[0]).toEqual({
      kind: 'ai_claim',
      type: 'claim',
      source: 'exif_software',
      sentence: STRINGS.metadata.aiClaim,
      rawValue: 'Midjourney v6',
    });
  });

  it('finds IPTC digital source type in XMP', () => {
    const report = readMetadata(buildJpeg({ xmp: xmpPacket({ sourceType: 'compositeWithTrainedAlgorithmicMedia' }) }), 'jpeg');
    expect(sources(report)).toEqual(['xmp_digital_source_type']);
  });

  it('finds an AI creator tool and generation settings in EXIF comments', () => {
    const report = readMetadata(
      buildJpeg({
        xmp: xmpPacket({ creatorTool: 'Adobe Firefly' }),
        exif: { userComment: 'cat, Steps: 30, Sampler: DPM++, Seed: 1', imageDescription: 'holiday' },
      }),
      'jpeg',
    );
    expect(sources(report)).toEqual(['exif_user_comment', 'xmp_creator_tool']);
  });

  it('notes camera info with its caveat, and never as a claim', () => {
    const report = readMetadata(buildJpeg({ exif: { make: 'Apple', model: 'iPhone 15 Pro' } }), 'jpeg');
    expect(report.hasCameraExif).toBe(true);
    expect(report.hasAiClaim).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({ kind: 'camera', type: 'note', rawValue: 'Apple iPhone 15 Pro', sentence: STRINGS.metadata.camera }),
    ]);
    const merged = readMetadata(buildJpeg({ exif: { make: 'Canon', model: 'Canon EOS R5' } }), 'jpeg');
    expect(merged.findings[0]?.rawValue).toBe('Canon EOS R5');
  });

  it('notes Content Credentials without claiming anything', () => {
    const report = readMetadata(buildJpeg({ c2pa: true }), 'jpeg');
    expect(kinds(report)).toEqual(['content_credentials']);
    expect(report.hasContentCredentials).toBe(true);
    expect(report.hasAiClaim).toBe(false);
  });

  it('says "no metadata" for a stripped file (like WhatsApp)', () => {
    const report = readMetadata(buildJpeg(), 'jpeg');
    expect(kinds(report)).toEqual(['no_metadata']);
    expect(report.findings[0]?.sentence).toBe(STRINGS.metadata.noMetadata);
  });

  it('says "unreadable" for a damaged file instead of "no metadata"', () => {
    const report = readMetadata(buildJpeg({ exif: { make: 'X' } }).subarray(0, 25), 'jpeg');
    expect(kinds(report)).toEqual(['unreadable']);
    expect(report.complete).toBe(false);
  });

  it('stops when the time budget runs out', () => {
    let t = 0;
    const report = readMetadata(buildJpeg({ exif: { software: 'Midjourney' } }), 'jpeg', { clock: () => (t += 100), budgetMs: 150 });
    expect(report.complete).toBe(false);
    expect(kinds(report)).toContain('unreadable');
  });
});

describe('readMetadata: AI label inside Content Credentials (C2PA)', () => {
  it.each([
    ['JPEG', () => readMetadata(buildJpeg({ c2paSourceType: 'trainedAlgorithmicMedia' }), 'jpeg')],
    ['JPEG split across two APP11 segments', () => readMetadata(buildJpeg({ c2paSourceType: 'trainedAlgorithmicMedia', c2paSplit: true }), 'jpeg')],
    ['PNG (caBX, as ChatGPT downloads)', () => readMetadata(buildPng({ c2paSourceType: 'trainedAlgorithmicMedia' }), 'png')],
    ['WebP', () => readMetadata(buildWebp({ c2paSourceType: 'trainedAlgorithmicMedia' }), 'webp')],
  ])('finds "made by AI" in %s as an unverified claim', (_label, read) => {
    const report = read();
    expect(report.hasAiClaim).toBe(true);
    expect(report.hasContentCredentials).toBe(true);
    expect(report.findings[0]).toMatchObject({
      kind: 'ai_claim',
      type: 'claim',
      source: 'c2pa_digital_source_type',
      rawValue: 'trainedAlgorithmicMedia',
    });
    expect(kinds(report)).toEqual(['ai_claim', 'content_credentials']);
  });

  it('recognises AI-edited photos (composite)', () => {
    const report = readMetadata(buildPng({ c2paSourceType: 'compositeWithTrainedAlgorithmicMedia' }), 'png');
    expect(report.findings[0]?.rawValue).toBe('compositeWithTrainedAlgorithmicMedia');
  });

  it('ignores camera and other source types', () => {
    for (const type of ['digitalCapture', 'algorithmicMedia', 'minorHumanEdits']) {
      const report = readMetadata(buildJpeg({ c2paSourceType: type }), 'jpeg');
      expect(report.hasAiClaim).toBe(false);
      expect(kinds(report)).toEqual(['content_credentials']);
    }
  });

  it('ignores APP11 segments that are not C2PA', () => {
    const report = readMetadata(buildJpeg({ c2pa: false }), 'jpeg');
    expect(report.hasContentCredentials).toBe(false);
  });
});

describe('readMetadata: PNG', () => {
  it.each(['parameters', 'prompt', 'workflow', 'Parameters'])('treats a "%s" text chunk as an AI claim', (keyword) => {
    const report = readMetadata(buildPng({ texts: [{ kind: 'tEXt', keyword, text: 'a cat' }] }), 'png');
    expect(report.findings[0]).toMatchObject({ kind: 'ai_claim', source: 'png_text', rawValue: `${keyword}: a cat` });
  });

  it('reads compressed and international text chunks by keyword', () => {
    const report = readMetadata(
      buildPng({
        texts: [
          { kind: 'zTXt', keyword: 'prompt', text: 'ignored' },
          { kind: 'iTXt', keyword: 'Software', text: 'NovelAI' },
          { kind: 'iTXt', keyword: 'Comment', text: 'Steps: 20, Sampler: Euler' },
          { kind: 'tEXt', keyword: 'Title', text: 'My holiday' },
        ],
      }),
      'png',
    );
    expect(report.findings.map((f) => f.rawValue)).toEqual([
      'prompt: (compressed)',
      'Software: NovelAI',
      'Comment: Steps: 20, Sampler: Euler',
    ]);
  });

  it('reads eXIf, XMP and caBX chunks', () => {
    const report = readMetadata(
      buildPng({ exif: { make: 'Google', model: 'Pixel 8' }, xmp: xmpPacket({ sourceType: 'trainedAlgorithmicMedia' }), c2pa: true }),
      'png',
    );
    expect(kinds(report)).toEqual(['ai_claim', 'content_credentials', 'camera']);
  });

  it('ignores ordinary text and reports "no metadata" only when nothing is there', () => {
    expect(kinds(readMetadata(buildPng({ texts: [{ kind: 'tEXt', keyword: 'Title', text: 'x' }] }), 'png'))).toEqual([]);
    expect(kinds(readMetadata(buildPng(), 'png'))).toEqual(['no_metadata']);
  });

  it('caps the number of claims', () => {
    const texts = Array.from({ length: 20 }, () => ({ kind: 'tEXt' as const, keyword: 'prompt', text: 'x' }));
    expect(readMetadata(buildPng({ texts }), 'png').findings).toHaveLength(5);
  });
});

describe('readMetadata: WebP', () => {
  it('reads EXIF (with and without header), XMP and C2PA chunks', () => {
    const withHeader = readMetadata(buildWebp({ exif: { software: 'DALL-E 3' }, exifHeader: true }), 'webp');
    expect(sources(withHeader)).toEqual(['exif_software']);
    const plain = readMetadata(buildWebp({ exif: { make: 'Samsung', model: 'SM-S918B' }, xmp: xmpPacket({}), c2pa: true }), 'webp');
    expect(kinds(plain)).toEqual(['content_credentials', 'camera']);
  });

  it('flags a broken EXIF block as unreadable', () => {
    const bytes = buildWebp({ exif: { make: 'X' } });
    const broken = bytes.slice();
    const exifAt = broken.findIndex((_, i) => broken[i] === 0x45 && broken[i + 1] === 0x58 && broken[i + 2] === 0x49 && broken[i + 3] === 0x46);
    broken[exifAt + 8] = 0x5a; // "II" → "ZI"
    expect(kinds(readMetadata(broken, 'webp'))).toEqual(['unreadable']);
  });
});
