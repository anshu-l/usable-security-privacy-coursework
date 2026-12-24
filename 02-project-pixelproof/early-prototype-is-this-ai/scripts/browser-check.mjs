// Automated browser check (supports SPEC §10.5 manual checklist; no npm dependencies).
//
// Starts the locally installed Google Chrome in headless mode with a throwaway profile,
// opens each page of a running `npm run preview` server, and reports:
//   - console errors/warnings and uncaught exceptions (including CSP violations),
//   - every network request, flagging any that leave the page's origin,
//   - crossOriginIsolated and whether Trusted Types blocks innerHTML.
// Exits with code 1 if anything is wrong.
//
// Usage:  npm run preview            (in one terminal)
//         npm run browser-check      (in another; optional base URL argument)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BASE = process.argv.slice(2).find((arg) => arg.startsWith('http')) ?? 'http://127.0.0.1:4173';
const PAGES = ['/', '/study.html', '/lab.html'];
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SETTLE_MS = 1500;

if (!existsSync(CHROME)) {
  console.error(`Google Chrome not found at ${CHROME}`);
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profile = mkdtempSync(join(tmpdir(), 'is-this-ai-chrome-'));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

// Peak memory of Chrome and all its child processes (renderers, GPU, workers), sampled
// with `ps` every 500 ms. Reported so the SPEC's ~1.5 GB memory target can be checked.
let peakRssKb = 0;
function sampleMemory() {
  try {
    const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/).map(Number));
    const tree = new Set([chrome.pid]);
    for (let changed = true; changed; ) {
      changed = false;
      for (const [pid, ppid] of rows) {
        if (tree.has(ppid) && !tree.has(pid)) {
          tree.add(pid);
          changed = true;
        }
      }
    }
    const total = rows.filter(([pid]) => tree.has(pid)).reduce((sum, [, , rss]) => sum + rss, 0);
    peakRssKb = Math.max(peakRssKb, total);
  } catch {
    // ps unavailable: memory is simply not reported.
  }
}
const memoryTimer = setInterval(sampleMemory, 500);

async function cleanup() {
  clearInterval(memoryTimer);
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  chrome.kill();
  await Promise.race([exited, sleep(3000)]);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function devtoolsUrl() {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (existsSync(portFile)) {
      const [port, path] = readFileSync(portFile, 'utf8').split('\n');
      if (port && path) return `ws://127.0.0.1:${port}${path}`;
    }
    await sleep(100);
  }
  throw new Error('Chrome did not start');
}

/** Minimal Chrome DevTools Protocol client over the built-in WebSocket. */
function connect(url) {
  const socket = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id !== undefined && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method) {
      for (const listener of listeners) listener(message);
    }
  });
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return {
    ready,
    send(method, params = {}, sessionId) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(listener) {
      listeners.push(listener);
    },
    close() {
      socket.close();
    },
  };
}

const PROBE = `(() => {
  let trustedTypes = 'innerHTML allowed';
  try { document.createElement('div').innerHTML = '<b>x</b>'; }
  catch (e) { trustedTypes = 'innerHTML blocked (' + e.name + ')'; }
  return JSON.stringify({
    title: document.title,
    heading: document.querySelector('h1')?.textContent ?? null,
    crossOriginIsolated,
    trustedTypes,
  });
})()`;

// Buttons to click on a page, in order. Each step waits until the status line after the button
// matches `done`; the run fails unless it also matches `pass`.
// --full also loads the detector models and runs the parity and timing tests (slow).
const FULL = process.argv.includes('--full');
const STEPS = {
  '/': FULL
    ? [
        {
          // The public Check page, used like a person would: choose a file, wait for the verdict.
          fileInput: '#file-input',
          statusSelector: '#status',
          file: 'tests/fixtures/models/fx07_shapes_noise_224x224.png',
          label: 'Check page: check an image (no network requests allowed during the check)',
          waitFor: /^The checker is ready\.$/,
          noRequestsDuring: true,
          done: /^Result:|went wrong|damaged|couldn't/i,
          pass: /^Result: (Signs of AI found|Can't tell|No signs of AI found)$/,
          timeoutMs: 600_000,
        },
        // Optional: a real file with Content Credentials (e.g. a ChatGPT download), given by
        // C2PA_SAMPLE=/path/to/image. Never committed. Checked credentials must give "Signs".
        ...(process.env.C2PA_SAMPLE
          ? [
              {
                fileInput: '#file-input',
                statusSelector: '#status',
                file: process.env.C2PA_SAMPLE,
                label: 'Check page: Content Credentials sample',
                noRequestsDuring: true,
                done: /^Result:|went wrong/,
                pass: /^Result: Signs of AI found$/,
                timeoutMs: 120_000,
              },
            ]
          : []),
      ]
    : [],
  '/lab.html': [
    { button: 'Run self-test', done: /Intake self-test|^(Failed|The self-test|Something)/, pass: /^Passed.*Intake self-test passed/, timeoutMs: 60_000 },
    ...(FULL
      ? [
          { button: 'Load and verify models', done: /finished|went wrong/, pass: /finished/, timeoutMs: 600_000 },
          { button: 'Run parity test', done: /PASS|FAIL|first|went wrong/, pass: /^(?!.*FAIL).*PASS/, timeoutMs: 600_000 },
          { button: 'Run timing benchmark', done: /^Average|Needs|went wrong/, pass: /^Average/, timeoutMs: 900_000 },
          {
            // Full pipeline on a real image file through the lab's file picker.
            fileInput: '#pipeline-file',
            file: 'tests/fixtures/models/fx05_shapes_512x384.png',
            label: 'Check one image (full pipeline)',
            done: /ms\)$|went wrong|first/,
            pass: /^(Signs of AI found|Can't tell|No signs of AI found) \(\d+ ms\)$/,
            timeoutMs: 120_000,
          },
        ]
      : []),
  ],
};

async function runFileStep(cdp, sessionId, step, requests) {
  const statusText = async () =>
    (await cdp.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(step.statusSelector ?? '#status')})?.textContent ?? ''`, returnByValue: true }, sessionId)).result.value;
  if (step.waitFor) {
    const readyBy = Date.now() + step.timeoutMs;
    while (!step.waitFor.test(await statusText())) {
      if (Date.now() > readyBy) return { ok: false, text: 'timed out waiting for the page to be ready' };
      await sleep(500);
    }
  }
  const requestsBefore = requests.length;
  const { root } = await cdp.send('DOM.getDocument', {}, sessionId);
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: step.fileInput }, sessionId);
  if (!nodeId) return { ok: false, text: `file input ${step.fileInput} not found` };
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [resolve(step.file)] }, sessionId);
  const read = step.statusSelector
    ? `document.querySelector(${JSON.stringify(step.statusSelector)})?.textContent ?? ''`
    : `document.querySelector(${JSON.stringify(step.fileInput)})?.nextElementSibling?.textContent ?? ''`;
  const deadline = Date.now() + step.timeoutMs;
  let text = '';
  while (Date.now() < deadline) {
    await sleep(500);
    text = (await cdp.send('Runtime.evaluate', { expression: read, returnByValue: true }, sessionId)).result.value;
    if (step.done.test(text)) {
      const during = requests.slice(requestsBefore).filter((url) => !url.startsWith('blob:') && !url.startsWith('data:'));
      if (step.noRequestsDuring && during.length > 0) return { ok: false, text: `${text}, but made requests: ${during.join(', ')}` };
      return { ok: step.pass.test(text), text: step.noRequestsDuring ? `${text} (0 network requests during the check)` : text };
    }
  }
  return { ok: false, text: `timed out; last status: ${text}` };
}

async function runStep(cdp, sessionId, step, requests) {
  if (step.fileInput) return runFileStep(cdp, sessionId, step, requests);
  const click = `(() => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(step.button)});
    if (!button) return 'missing';
    button.click();
    return 'clicked';
  })()`;
  const clicked = await cdp.send('Runtime.evaluate', { expression: click, returnByValue: true }, sessionId);
  if (clicked.result.value !== 'clicked') return { ok: false, text: `button "${step.button}" not found` };
  const read = `(() => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(step.button)});
    let node = button?.nextElementSibling;
    while (node && !node.classList.contains('status')) node = node.nextElementSibling;
    return node?.textContent ?? '';
  })()`;
  const deadline = Date.now() + step.timeoutMs;
  let text = '';
  while (Date.now() < deadline) {
    await sleep(500);
    text = (await cdp.send('Runtime.evaluate', { expression: read, returnByValue: true }, sessionId)).result.value;
    if (step.done.test(text)) return { ok: step.pass.test(text), text };
  }
  return { ok: false, text: `timed out; last status: ${text}` };
}

async function checkPage(cdp, path) {
  const url = new URL(path, BASE).href;
  const origin = new URL(url).origin;
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const problems = [];
  const requests = [];
  const steps = [];
  // The page plus any workers it starts (our detector worker and onnxruntime's threads).
  const sessions = new Map([[sessionId, 'page']]);
  cdp.on((message) => {
    const { method, params } = message;
    if (method === 'Target.attachedToTarget' && sessions.has(message.sessionId)) {
      const child = params.sessionId;
      sessions.set(child, `${params.targetInfo.type} "${params.targetInfo.title || params.targetInfo.url}"`);
      for (const domain of ['Runtime', 'Log', 'Network']) cdp.send(`${domain}.enable`, {}, child).catch(() => undefined);
      cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, child).catch(() => undefined);
      cdp.send('Runtime.runIfWaitingForDebugger', {}, child).catch(() => undefined);
      return;
    }
    const where = sessions.get(message.sessionId);
    if (where === undefined) return;
    const prefix = where === 'page' ? '' : `[${where}] `;
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(params.type)) {
      problems.push(`${prefix}console.${params.type}: ${params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (method === 'Runtime.exceptionThrown') {
      problems.push(`${prefix}exception: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
    } else if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) {
      problems.push(`${prefix}${params.entry.source} ${params.entry.level}: ${params.entry.text}`);
    } else if (method === 'Network.requestWillBeSent') {
      requests.push(params.request.url);
    }
  });
  for (const domain of ['Runtime', 'Log', 'Network', 'Page']) {
    await cdp.send(`${domain}.enable`, {}, sessionId);
  }
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
  await cdp.send('Page.navigate', { url }, sessionId);
  await sleep(SETTLE_MS);
  for (const step of STEPS[path] ?? []) {
    const outcome = await runStep(cdp, sessionId, step, requests);
    const name = step.button ?? step.label;
    steps.push(`${outcome.ok ? '✓' : '✗'} ${name}: ${outcome.text}`);
    if (!outcome.ok) problems.push(`step failed: ${name}`);
  }
  // Snapshot what the page itself produced; the probe below deliberately triggers a
  // Trusted Types violation to prove enforcement, and must not count as a page problem.
  const pageProblems = [...problems];
  const { result } = await cdp.send('Runtime.evaluate', { expression: PROBE, returnByValue: true }, sessionId);
  const probe = JSON.parse(result.value);
  await cdp.send('Target.closeTarget', { targetId });
  problems.length = 0;
  problems.push(...pageProblems);

  const foreign = requests.filter((r) => !r.startsWith(`${origin}/`) && !r.startsWith('blob:'));
  for (const request of foreign) problems.push(`request to another origin: ${request}`);
  if (probe.heading === null) problems.push('page did not render (no <h1>)');
  const workers = [...sessions.values()].filter((w) => w !== 'page');
  return { path, probe, steps, workers, requests: [...new Set(requests.map((r) => r.replace(origin, '')))], problems };
}

let failed = false;
try {
  const cdp = connect(await devtoolsUrl());
  await cdp.ready;
  for (const path of PAGES) {
    const report = await checkPage(cdp, path);
    const ok = report.problems.length === 0;
    failed ||= !ok;
    console.log(`\n${ok ? 'PASS' : 'FAIL'}  ${report.path}`);
    console.log(`  heading: ${report.probe.heading}`);
    console.log(`  crossOriginIsolated: ${report.probe.crossOriginIsolated} · ${report.probe.trustedTypes}`);
    console.log(`  requests (${report.requests.length}): ${report.requests.join(', ')}`);
    if (report.workers.length > 0) console.log(`  workers started (${report.workers.length}): ${report.workers.join(', ')}`);
    for (const step of report.steps) console.log(`  ${step}`);
    for (const problem of report.problems) console.log(`  ✗ ${problem}`);
  }
  cdp.close();
} catch (error) {
  failed = true;
  console.error(`Browser check could not run: ${error.message}`);
  console.error(`Is the preview server running at ${BASE}? (npm run preview)`);
} finally {
  if (peakRssKb > 0) console.log(`\nPeak memory, all Chrome processes: ${(peakRssKb / 1024).toFixed(0)} MB`);
  await cleanup();
}
process.exit(failed ? 1 : 0);
