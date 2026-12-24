// Copies the WebAssembly runtimes into public/ so they are served from our own origin
// (SPEC §6.3 step 3: never from a CDN), and checks each file against the SHA-256 pinned in
// config/runtime.json. A mismatch (tampered or unexpectedly upgraded package) stops the build.
//   public/ort/   onnxruntime-web (detector models)
//   public/c2pa/  c2pa-wasm (Content Credentials verification)
// Chained explicitly before `vite` and `vite build` in package.json, because ignore-scripts=true
// disables npm pre/post hooks (DECISIONS D-009).
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';

const runtime = JSON.parse(readFileSync('config/runtime.json', 'utf8'));
let failed = false;
for (const [pkg, { version, files }] of Object.entries(runtime)) {
  if (pkg.startsWith('_')) continue;
  const installed = JSON.parse(readFileSync(`node_modules/${pkg}/package.json`, 'utf8')).version;
  if (installed !== version) {
    console.error(`${pkg}: installed ${installed}, but config/runtime.json pins ${version}. Review the upgrade and update the pins.`);
    failed = true;
    continue;
  }
  for (const [target, { from, sha256, bytes }] of Object.entries(files)) {
    const data = readFileSync(from);
    const actual = createHash('sha256').update(data).digest('hex');
    if (actual !== sha256 || data.length !== bytes) {
      console.error(`${from}: SHA-256 ${actual} (${data.length} bytes) does not match the pinned ${sha256} (${bytes} bytes).`);
      failed = true;
      continue;
    }
    mkdirSync(dirname(`public/${target}`), { recursive: true });
    copyFileSync(from, `public/${target}`);
  }
}
if (failed) {
  console.error('Runtime copy FAILED: files do not match config/runtime.json.');
  process.exit(1);
}
console.log('Copied verified runtime files to public/ort/ and public/c2pa/.');
