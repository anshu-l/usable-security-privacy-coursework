/**
 * C2 / SPEC §10.5: XSS payloads hidden in EXIF, PNG text chunks and XMP come out as inert
 * text: cleaned raw values that create no elements when rendered.
 */
import { describe, expect, it } from 'vitest';
import { readMetadata, type MetadataReport } from '../../src/engine/metadata';
import { el } from '../../src/shared/el';
import { buildJpeg, buildPng, buildWebp, xmpPacket } from '../helpers/imageBuilders';
import { XSS_PAYLOADS } from '../helpers/payloads';

function renderFindings(report: MetadataReport): HTMLElement {
  return el(
    'ul',
    {},
    report.findings.map((f) => el('li', { title: f.rawValue ?? '' }, [f.sentence, ' ', el('code', {}, [f.rawValue ?? ''])])),
  );
}

function expectInert(report: MetadataReport, payload: string): void {
  const raw = report.findings.map((f) => f.rawValue ?? '').join('|');
  // Tags and quotes survive as characters (they are text), minus invisible/control characters.
  const visible = Array.from(payload, (c) => {
    const code = c.codePointAt(0) ?? 0;
    return code < 0x20 || (code >= 0x202a && code <= 0x202e) ? ' ' : c;
  })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  expect(raw).toContain(visible.slice(0, 40));
  const list = renderFindings(report);
  document.body.replaceChildren(list);
  expect(list.querySelectorAll('img, script, svg, iframe, a')).toHaveLength(0);
  expect(document.querySelectorAll('script, iframe')).toHaveLength(0);
}

// Payloads that name an AI tool so they surface as claims with raw values.
const withTool = (payload: string): string => `Midjourney ${payload}`;

describe.each(XSS_PAYLOADS.map((p) => [p]))('payload %j', (payload) => {
  it('in EXIF Software (JPEG)', () => {
    expectInert(readMetadata(buildJpeg({ exif: { software: withTool(payload) } }), 'jpeg'), payload);
  });

  it('in EXIF camera model (WebP)', () => {
    expectInert(readMetadata(buildWebp({ exif: { make: 'Apple', model: payload } }), 'webp'), payload);
  });

  it('in a PNG text chunk', () => {
    expectInert(readMetadata(buildPng({ texts: [{ kind: 'tEXt', keyword: 'parameters', text: payload }] }), 'png'), payload);
  });

  it('in a PNG iTXt chunk', () => {
    expectInert(readMetadata(buildPng({ texts: [{ kind: 'iTXt', keyword: 'prompt', text: payload }] }), 'png'), payload);
  });

  it('in XMP CreatorTool', () => {
    // A quote ends an XML attribute value, so quotes are swapped for look-alikes here.
    const safeForAttribute = payload.replace(/"/g, '”').replace(/'/g, '’');
    expectInert(readMetadata(buildJpeg({ xmp: xmpPacket({ creatorTool: withTool(safeForAttribute) }) }), 'jpeg'), safeForAttribute);
  });
});

describe('raw values', () => {
  it('never exceed 200 characters', () => {
    const report = readMetadata(buildPng({ texts: [{ kind: 'tEXt', keyword: 'parameters', text: 'A'.repeat(50_000) }] }), 'png');
    expect(Array.from(report.findings[0]?.rawValue ?? '').length).toBeLessThanOrEqual(200);
  });
});
