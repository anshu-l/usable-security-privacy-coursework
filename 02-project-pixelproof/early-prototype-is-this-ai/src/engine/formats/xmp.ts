/**
 * Bounded XMP scan. XMP is XML, but we never parse it as XML (no DOMParser, no entity
 * expansion): we only look for a few simple, bounded patterns in at most 256 KB of text.
 */

export const MAX_XMP_CHARS = 256 * 1024;

export interface XmpFacts {
  /** Value of Iptc4xmpExt:DigitalSourceType (usually an IPTC URI), if present. */
  readonly digitalSourceType: string | null;
  /** Value of xmp:CreatorTool, if present. */
  readonly creatorTool: string | null;
  /** The XMP refers to a C2PA manifest (Content Credentials). */
  readonly mentionsC2pa: boolean;
}

// Attribute form  name="value"  or element form  <name>value</name>. Bounded, no nesting.
const DIGITAL_SOURCE_TYPE = /DigitalSourceType\s{0,5}(?:=\s{0,5}["']([^"']{0,300})["']|>\s{0,5}([^<]{0,300})<)/;
const CREATOR_TOOL = /xmp:CreatorTool\s{0,5}(?:=\s{0,5}["']([^"']{0,300})["']|>\s{0,5}([^<]{0,300})<)/;
const C2PA = /c2pa/i;

function firstGroup(match: RegExpExecArray | null): string | null {
  if (!match) return null;
  const value = (match[1] ?? match[2] ?? '').trim();
  return value.length > 0 ? value : null;
}

export function scanXmp(text: string): XmpFacts {
  const xmp = text.length > MAX_XMP_CHARS ? text.slice(0, MAX_XMP_CHARS) : text;
  return {
    digitalSourceType: firstGroup(DIGITAL_SOURCE_TYPE.exec(xmp)),
    creatorTool: firstGroup(CREATOR_TOOL.exec(xmp)),
    mentionsC2pa: C2PA.test(xmp),
  };
}
