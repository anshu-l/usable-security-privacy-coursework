import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// src/ must run unchanged on Hermes: no Node/React/Skia imports, no
// non-erasable TS, no structuredClone, no Math.random.
test('src/ stays pure and Hermes-friendly', () => {
  const dir = join(__dirname, '..', 'src');
  const banned: [RegExp, string][] = [
    [/from\s+['"](node:|fs|path|crypto|buffer|react|@shopify)/, 'platform import'],
    [/require\(/, 'require'],
    [/\bprocess\./, 'process'],
    [/\bBuffer\b/, 'Buffer'],
    [/structuredClone/, 'structuredClone'],
    [/Math\.random/, 'Math.random'],
    [/^\s*(export\s+)?(const\s+)?enum\s/m, 'enum'],
    [/^\s*(export\s+)?namespace\s/m, 'namespace'],
  ];
  for (const f of readdirSync(dir)) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const [re, what] of banned) assert.ok(!re.test(src), `${f}: ${what}`);
  }
});
