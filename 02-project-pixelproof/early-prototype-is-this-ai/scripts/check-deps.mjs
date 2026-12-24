// Supply-chain gate (SPEC §5.4, control C11). Run by `npm run check`.
//
// Fails if:
//  - a direct dependency is not on the allowed list (or is in the wrong section),
//  - a version is not pinned exactly,
//  - package.json declares install-time hooks (preinstall/install/postinstall/prepare),
//  - .npmrc is missing a required setting,
//  - the lockfile is missing, resolves a package from anywhere but the official npm registry,
//    or lacks an integrity hash,
//  - a package in the lockfile has an install script that has not been reviewed below.
//
// To allow a new dependency: ask first (SPEC §0 rule 5), then add it here AND record its
// purpose in docs/DECISIONS.md.
import { existsSync, readFileSync } from 'node:fs';

const ALLOWED = {
  dependencies: {
    'onnxruntime-web': 'Runs the detector models (WebAssembly) inside a Web Worker.',
    fflate: 'Creates zip files in the lab (Make variants export).',
    '@contentauth/c2pa-wasm': 'Checks Content Credentials (C2PA) offline with the official c2pa-rs library (approved 2026-10-01, D-045).',
    exifr: 'Allowed by SPEC, currently NOT used (own bounded parser instead).',
  },
  devDependencies: {
    vite: 'Dev server and production bundler.',
    typescript: 'Type checking.',
    vitest: 'Test runner.',
    jsdom: 'Browser-like DOM for tests.',
    eslint: 'Linting, including security bans.',
    'typescript-eslint': 'TypeScript support for ESLint.',
    'eslint-plugin-security': 'Extra security lint rules (unsafe regex, bidi characters).',
    '@vitest/coverage-v8': 'Test coverage reports and thresholds.',
  },
};

// Packages whose install scripts we have reviewed. With ignore-scripts=true they never run;
// this list exists so a NEW package with an install script is noticed and reviewed.
// Keys are package names; a version bump that changes the script needs a fresh review.
const REVIEWED_INSTALL_SCRIPTS = {
  // Reviewed 2026-09-30 (v7.6.6, via onnxruntime-web): postinstall only prints a warning about
  // version-range style. Not needed.
  protobufjs: 'postinstall prints a version-scheme warning only',
  // Reviewed 2026-09-30 (v2.3.3, via vite, macOS only): flagged because it ships binding.gyp
  // (implicit node-gyp rebuild). The prebuilt fsevents.node is included, so no build is needed.
  fsevents: 'implicit node-gyp rebuild; prebuilt binary already shipped',
};

const REQUIRED_NPMRC = [
  'save-exact=true',
  'ignore-scripts=true',
  'engine-strict=true',
  'fund=false',
  'audit=true',
];
const FORBIDDEN_HOOKS = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'preprepare', 'postprepare'];
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const REGISTRY = 'https://registry.npmjs.org/';

const problems = [];
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

for (const section of ['optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies', 'overrides']) {
  if (pkg[section] && Object.keys(pkg[section]).length > 0) {
    problems.push(`package.json: "${section}" is not allowed without review.`);
  }
}

for (const section of ['dependencies', 'devDependencies']) {
  for (const [name, version] of Object.entries(pkg[section] ?? {})) {
    if (!Object.hasOwn(ALLOWED[section], name)) {
      const other = section === 'dependencies' ? 'devDependencies' : 'dependencies';
      problems.push(
        Object.hasOwn(ALLOWED[other], name)
          ? `${name}: allowed only in ${other}, found in ${section}.`
          : `${name}: not on the allowed dependency list (ask first, SPEC §5.4).`,
      );
    }
    if (typeof version !== 'string' || !EXACT_VERSION.test(version)) {
      problems.push(`${name}: version "${version}" is not pinned exactly.`);
    }
  }
}

for (const hook of FORBIDDEN_HOOKS) {
  if (pkg.scripts && Object.hasOwn(pkg.scripts, hook)) {
    problems.push(`package.json: "${hook}" script is not allowed (C11).`);
  }
}

if (!pkg.engines?.node) {
  problems.push('package.json: engines.node is missing.');
}
if (existsSync('.nvmrc')) {
  const nvmMajor = readFileSync('.nvmrc', 'utf8').trim().replace(/^v/, '').split('.')[0];
  if (!String(pkg.engines?.node ?? '').includes(`>=${nvmMajor}.`)) {
    problems.push(`.nvmrc (Node ${nvmMajor}) does not match engines.node "${pkg.engines?.node}".`);
  }
} else {
  problems.push('.nvmrc is missing.');
}

if (existsSync('.npmrc')) {
  const npmrc = readFileSync('.npmrc', 'utf8')
    .split('\n')
    .map((line) => line.trim());
  for (const setting of REQUIRED_NPMRC) {
    if (!npmrc.includes(setting)) problems.push(`.npmrc: missing "${setting}".`);
  }
} else {
  problems.push('.npmrc is missing.');
}

if (existsSync('package-lock.json')) {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  if (lock.lockfileVersion !== 3) {
    problems.push(`package-lock.json: expected lockfileVersion 3, found ${lock.lockfileVersion}.`);
  }
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (path === '' || entry.link) continue;
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (typeof entry.resolved !== 'string' || !entry.resolved.startsWith(REGISTRY)) {
      problems.push(`${name}: resolved from "${entry.resolved}", not the npm registry.`);
    }
    if (typeof entry.integrity !== 'string' || !entry.integrity.startsWith('sha512-')) {
      problems.push(`${name}: missing sha512 integrity hash in the lockfile.`);
    }
    if (entry.hasInstallScript && !Object.hasOwn(REVIEWED_INSTALL_SCRIPTS, name)) {
      problems.push(`${name}: has an install script that has not been reviewed.`);
    }
  }
} else {
  problems.push('package-lock.json is missing (commit it; install with npm ci).');
}

if (problems.length > 0) {
  console.error('Dependency check FAILED:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
const count = Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length;
console.log(`Dependency check passed (${count} direct dependencies, all allowed and pinned; lockfile from the npm registry).`);
