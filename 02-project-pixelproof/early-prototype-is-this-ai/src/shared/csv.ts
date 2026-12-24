/**
 * CSV export with formula-injection protection (SPEC §10.3, control C7).
 *
 * Spreadsheet apps (Excel, Sheets, LibreOffice) run cells that start with = + - @ as
 * formulas, which can fetch URLs or run commands. Attackers can plant such text in study
 * free-text answers, file names or metadata. Every exported cell therefore:
 *   1. gets a leading ' if its first non-blank character could start a formula
 *      (also when it starts with a tab or carriage return),
 *   2. is wrapped in double quotes with internal quotes doubled.
 * Numbers produced by our own code are written as numbers: a finite JS number's text form
 * can never be a formula, so it is left unprefixed (a negative score stays numeric).
 */

export type CsvCell = string | number | boolean | null | undefined;

/** UTF-8 byte-order mark, so Excel opens UTF-8 text correctly. */
export const CSV_BOM = '﻿';

// First non-blank char is a formula trigger (including full-width variants), or the cell
// starts with a tab or carriage return.
const FORMULA_START = /^(?:[\t\r\n ]*[=+\-@＝＋－＠]|[\t\r])/;

export function escapeCsvCell(value: CsvCell): string {
  let text: string;
  if (value === null || value === undefined) {
    text = '';
  } else if (typeof value === 'number') {
    text = Number.isFinite(value) ? String(value) : '';
  } else if (typeof value === 'boolean') {
    text = value ? 'true' : 'false';
  } else {
    text = FORMULA_START.test(value) ? `'${value}` : value;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

/** Builds a complete CSV document (BOM + header + rows, CRLF line endings). */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [header, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}

const SAFE_KIND = /^[a-z0-9-]{1,40}$/;
const SAFE_EXT = /^[a-z0-9]{1,8}$/;

/**
 * Export file names come from a fixed pattern, never from user input (C7):
 * is-this-ai_<kind>_<YYYY-MM-DD_HHMMSS>.<ext>
 */
export function exportFileName(kind: string, ext: string, now: Date): string {
  if (!SAFE_KIND.test(kind) || !SAFE_EXT.test(ext)) {
    throw new Error('Invalid export file name parts');
  }
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `is-this-ai_${kind}_${stamp}.${ext}`;
}
