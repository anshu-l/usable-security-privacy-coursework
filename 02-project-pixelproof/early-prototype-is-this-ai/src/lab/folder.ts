/**
 * Reads a folder chosen with <input webkitdirectory> for evaluation (SPEC §8.2 tab 2).
 *
 *  - The label comes from the nearest "ai" or "real" folder in each file's path.
 *  - An optional manifest.csv (file,label,source,topic,original_id) adds source, topic and the
 *    original id that ties copies of one image together. Values are validated; a manifest label
 *    that contradicts the folder is reported and the file is skipped.
 *  - Hidden files and non-image extensions are ignored. At most 5,000 images (SPEC C10).
 * File contents are not read here; each image goes through the normal intake later.
 */
import { parseCsv } from './csvParse';
import { fileStem, type Label } from './metrics';

export const MAX_EVAL_FILES = 5000;
const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?)$/i;
const SAFE_VALUE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const HEADER = ['file', 'label', 'source', 'topic', 'original_id'] as const;

export interface EvalItem {
  /** Path inside the chosen folder, e.g. "ai/cat_01.png". */
  readonly relPath: string;
  readonly label: Label;
  readonly source: string;
  readonly topic: string;
  readonly originalId: string;
  readonly file: File;
}

export interface FolderScan {
  readonly items: readonly EvalItem[];
  readonly problems: readonly string[];
  readonly hasManifest: boolean;
}

/** Path relative to the chosen folder (drops the first segment, the folder's own name). */
function relativePath(file: File): string {
  const full = file.webkitRelativePath || file.name;
  const parts = full.split('/');
  return parts.length > 1 ? parts.slice(1).join('/') : full;
}

function labelOf(relPath: string): Label | null {
  const folders = relPath.split('/').slice(0, -1).map((p) => p.toLowerCase());
  for (let i = folders.length - 1; i >= 0; i--) {
    if (folders[i] === 'ai') return 'ai';
    if (folders[i] === 'real') return 'real';
  }
  return null;
}

interface ManifestRow {
  readonly label: Label;
  readonly source: string;
  readonly topic: string;
  readonly originalId: string;
}

function readManifest(text: string, problems: string[]): Map<string, ManifestRow> {
  const rows = new Map<string, ManifestRow>();
  let parsed: string[][];
  try {
    parsed = parseCsv(text);
  } catch (error) {
    problems.push(`manifest.csv could not be read: ${error instanceof Error ? error.message : 'unknown problem'}`);
    return rows;
  }
  const [header, ...body] = parsed;
  if (!header || HEADER.some((h, i) => header[i]?.trim().toLowerCase() !== h)) {
    problems.push(`manifest.csv must start with the header: ${HEADER.join(',')}`);
    return rows;
  }
  body.forEach((cells, index) => {
    const line = index + 2;
    const [file = '', label = '', source = '', topic = '', originalId = ''] = cells.map((c) => c.trim());
    if (label !== 'ai' && label !== 'real') {
      problems.push(`manifest.csv line ${String(line)}: label must be "ai" or "real"`);
      return;
    }
    const clean = (value: string, name: string, fallback: string): string => {
      if (value === '') return fallback;
      if (SAFE_VALUE.test(value)) return value;
      problems.push(`manifest.csv line ${String(line)}: ${name} has characters that aren't allowed; ignored`);
      return fallback;
    };
    rows.set(file.replace(/^\.\//, ''), {
      label,
      source: clean(source, 'source', 'unknown'),
      topic: clean(topic, 'topic', 'unknown'),
      originalId: clean(originalId, 'original_id', fileStem(file)),
    });
  });
  return rows;
}

export async function scanFolder(files: ArrayLike<File>): Promise<FolderScan> {
  const problems: string[] = [];
  const all = Array.from(files);
  const manifestFile = all.find((f) => relativePath(f).toLowerCase() === 'manifest.csv');
  const manifest = manifestFile ? readManifest(await manifestFile.text(), problems) : new Map<string, ManifestRow>();

  const images = all.filter((f) => {
    const rel = relativePath(f);
    return !rel.split('/').some((part) => part.startsWith('.')) && IMAGE_EXTENSIONS.test(rel);
  });
  if (images.length > MAX_EVAL_FILES) {
    problems.push(`The folder has ${String(images.length)} images; the limit is ${String(MAX_EVAL_FILES)}. Split it into smaller folders.`);
    return { items: [], problems, hasManifest: manifestFile !== undefined };
  }

  const items: EvalItem[] = [];
  for (const file of images) {
    const relPath = relativePath(file);
    const label = labelOf(relPath);
    if (label === null) {
      problems.push(`${relPath}: not inside an "ai" or "real" folder; skipped`);
      continue;
    }
    const row = manifest.get(relPath);
    if (row && row.label !== label) {
      problems.push(`${relPath}: manifest says "${row.label}" but the folder says "${label}"; skipped`);
      continue;
    }
    items.push({
      relPath,
      label,
      source: row?.source ?? 'unknown',
      topic: row?.topic ?? 'unknown',
      originalId: row?.originalId ?? fileStem(relPath),
      file,
    });
  }
  items.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
  return { items, problems, hasManifest: manifestFile !== undefined };
}
