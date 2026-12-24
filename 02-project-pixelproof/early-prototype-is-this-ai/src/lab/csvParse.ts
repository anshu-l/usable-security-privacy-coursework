/**
 * Small, bounded CSV parser (RFC 4180: quoted fields, "" escapes, CRLF or LF, optional BOM).
 * Used only for the researcher's manifest.csv. Never evaluates anything; caps input size,
 * row count and column count.
 */

export const CSV_LIMITS = { maxChars: 2_000_000, maxRows: 10_000, maxColumns: 32 } as const;

export class CsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvError';
  }
}

export function parseCsv(text: string): string[][] {
  if (text.length > CSV_LIMITS.maxChars) throw new CsvError('The file is too large.');
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const endField = (): void => {
    row.push(field);
    if (row.length > CSV_LIMITS.maxColumns) throw new CsvError('Too many columns.');
    field = '';
    fieldStarted = false;
  };
  const endRow = (): void => {
    endField();
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    if (rows.length > CSV_LIMITS.maxRows) throw new CsvError('Too many rows.');
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ',') {
      endField();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      endRow();
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new CsvError('A quoted value is not closed.');
  if (field !== '' || row.length > 0) endRow();
  return rows;
}
