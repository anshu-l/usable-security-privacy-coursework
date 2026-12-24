// @vitest-environment node
/**
 * C7: CSV cells that a spreadsheet would run as formulas are neutralised.
 */
import { describe, expect, it } from 'vitest';
import { CSV_BOM, escapeCsvCell, exportFileName, toCsv } from '../../src/shared/csv';

describe('formula injection', () => {
  it.each([
    ['=1+1', `"'=1+1"`],
    ['+1+1', `"'+1+1"`],
    ['-1+1', `"'-1+1"`],
    ['@SUM(A1)', `"'@SUM(A1)"`],
    ['\t=cmd', `"'\t=cmd"`],
    ['\rfoo', `"'\rfoo"`],
    ['  =HYPERLINK("http://evil")', `"'  =HYPERLINK(""http://evil"")"`],
    ['\n=1', `"'\n=1"`],
    ['＝1+1', `"'＝1+1"`],
    ['=cmd|\' /C calc\'!A0', `"'=cmd|' /C calc'!A0"`],
  ])('escapes %j', (input, expected) => {
    expect(escapeCsvCell(input)).toBe(expected);
  });

  it('leaves ordinary text alone apart from quoting', () => {
    expect(escapeCsvCell('hello, world')).toBe('"hello, world"');
    expect(escapeCsvCell('a "quoted" word')).toBe('"a ""quoted"" word"');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvCell('1+1=2')).toBe('"1+1=2"');
  });

  it('writes numbers as numbers (a number can never be a formula)', () => {
    expect(escapeCsvCell(0.82)).toBe('"0.82"');
    expect(escapeCsvCell(-0.5)).toBe('"-0.5"');
    expect(escapeCsvCell(Number.NaN)).toBe('""');
    expect(escapeCsvCell(Number.POSITIVE_INFINITY)).toBe('""');
  });

  it('handles empty values and booleans', () => {
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(undefined)).toBe('""');
    expect(escapeCsvCell(true)).toBe('"true"');
    expect(escapeCsvCell(false)).toBe('"false"');
  });
});

describe('toCsv', () => {
  it('adds a BOM, quotes every cell and uses CRLF', () => {
    const csv = toCsv(['a', 'b'], [['=x', 1], [null, 'y']]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toBe(`${CSV_BOM}"a","b"\r\n"'=x","1"\r\n"","y"\r\n`);
  });
});

describe('exportFileName', () => {
  const when = new Date(2026, 8, 30, 7, 5, 9);

  it('builds names from a fixed pattern', () => {
    expect(exportFileName('study-responses', 'csv', when)).toBe(
      'is-this-ai_study-responses_2026-09-30_070509.csv',
    );
  });

  it.each([
    ['../etc', 'csv'],
    ['a b', 'csv'],
    ['Upper', 'csv'],
    ['', 'csv'],
    ['ok', 'c.sv'],
    ['ok', ''],
  ])('rejects kind=%j ext=%j', (kind, ext) => {
    expect(() => exportFileName(kind, ext, when)).toThrow();
  });
});
