// @vitest-environment node
/**
 * C2 / P1 / P2: proves the ESLint security bans actually fire, so a config change that
 * silently weakens them fails the test suite. Also proves inline disable comments are ignored.
 */
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const PRELUDE = 'declare const x: string;\ndeclare const node: HTMLElement;\n';
const APP_FILE = 'src/shared/types.ts';

let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint();
});

async function ruleIds(code: string, filePath = APP_FILE): Promise<string[]> {
  const [result] = await eslint.lintText(`${PRELUDE}${code}\nexport {};\n`, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? 'fatal');
}

describe('banned in app code', () => {
  it.each([
    ['innerHTML', 'node.innerHTML = x;', 'no-restricted-syntax'],
    ['outerHTML', 'node.outerHTML = x;', 'no-restricted-syntax'],
    ['computed innerHTML', "node['innerHTML'] = x;", 'no-restricted-syntax'],
    ['insertAdjacentHTML', "node.insertAdjacentHTML('beforeend', x);", 'no-restricted-syntax'],
    ['document.write', 'document.write(x);', 'no-restricted-syntax'],
    ['DOMParser', "new DOMParser().parseFromString(x, 'text/html');", 'no-restricted-syntax'],
    ['eval', 'eval(x);', 'no-eval'],
    ['new Function', 'new Function(x);', 'no-new-func'],
    ['string setTimeout', "setTimeout('alert(1)', 1);", 'no-restricted-syntax'],
    ['javascript: URL', "export const u = 'javascript:alert(1)';", 'no-restricted-syntax'],
    ['setAttribute', "node.setAttribute('onclick', x);", 'no-restricted-syntax'],
    ['fetch', "void fetch('/x');", 'no-restricted-globals'],
    ['window.fetch', "void window.fetch('/x');", 'no-restricted-properties'],
    ['localStorage', "localStorage.setItem('a', x);", 'no-restricted-globals'],
    ['indexedDB', "indexedDB.open('x');", 'no-restricted-globals'],
    ['WebSocket', "new WebSocket('ws://x');", 'no-restricted-globals'],
    ['cookie', "document.cookie = 'a=b';", 'no-restricted-syntax'],
    ['sendBeacon', "navigator.sendBeacon('/x');", 'no-restricted-syntax'],
    ['new Worker', "new Worker('/x.js');", 'no-restricted-syntax'],
    ['console', 'console.log(x);', 'no-console'],
    ['onnxruntime import', "import 'onnxruntime-web';", 'no-restricted-imports'],
  ])('%s', async (_label, code, expectedRule) => {
    expect(await ruleIds(code)).toContain(expectedRule);
  });

  it('ignores inline eslint-disable comments', async () => {
    const ids = await ruleIds('// eslint-disable-next-line\nnode.innerHTML = x;');
    expect(ids).toContain('no-restricted-syntax');
  });
});

describe('reviewed per-file exceptions', () => {
  it('allows setAttribute only in el.ts', async () => {
    expect(await ruleIds("node.setAttribute('title', x);", 'src/shared/el.ts')).not.toContain('no-restricted-syntax');
  });

  it('still bans innerHTML in el.ts', async () => {
    expect(await ruleIds('node.innerHTML = x;', 'src/shared/el.ts')).toContain('no-restricted-syntax');
  });

  it('allows fetch only in the model loader, where every other global ban stays', async () => {
    // calculateConfigForFile works before the file exists (it is created in M1).
    const bannedIn = async (filePath: string): Promise<string[]> => {
      const config = (await eslint.calculateConfigForFile(filePath)) as {
        rules: Record<string, [unknown, ...{ name: string }[]]>;
      };
      return (config.rules['no-restricted-globals'] ?? [null]).slice(1).map((entry) => (entry as { name: string }).name);
    };
    const loader = await bannedIn('src/engine/worker/modelLoader.ts');
    expect(loader).not.toContain('fetch');
    expect(loader).toEqual(expect.arrayContaining(['localStorage', 'indexedDB', 'WebSocket', 'XMLHttpRequest']));
    expect(await bannedIn('src/engine/worker/other.ts')).toContain('fetch');
    expect(await bannedIn('src/engine/worker/modelLoader.test.ts')).toContain('fetch');
  });
}, 60_000);
