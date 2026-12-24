// ESLint configuration (SPEC §10.3, control C2).
//
// Security bans live here so that they are enforced on every `npm run check`.
// Inline `// eslint-disable` comments are switched OFF (linterOptions.noInlineConfig):
// the only way to grant an exception is a reviewed per-file override in THIS file.
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import security from 'eslint-plugin-security';

// ---------------------------------------------------------------------------
// DOM-XSS and code-execution bans (no-restricted-syntax). Each has an id so a
// per-file override can lift exactly one ban and nothing else.
// ---------------------------------------------------------------------------
const SYNTAX_BANS = {
  htmlProps: [
    {
      selector: 'MemberExpression[property.name=/^(innerHTML|outerHTML|srcdoc)$/]',
      message: 'HTML-string sinks are banned (C2). Use el() or textContent.',
    },
    {
      selector: 'MemberExpression[computed=true][property.value=/^(innerHTML|outerHTML|srcdoc)$/]',
      message: 'HTML-string sinks are banned (C2). Use el() or textContent.',
    },
  ],
  htmlCalls: [
    {
      selector:
        'CallExpression[callee.property.name=/^(insertAdjacentHTML|setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment|parseFromString)$/]',
      message: 'HTML-parsing APIs are banned (C2). Build nodes with el().',
    },
    {
      selector: 'CallExpression[callee.object.name="document"][callee.property.name=/^(write|writeln)$/]',
      message: 'document.write is banned (C2).',
    },
  ],
  jsUrls: [
    {
      selector: 'Literal[value=/^\\s*javascript:/i]',
      message: 'javascript: URLs are banned (C2).',
    },
    {
      selector: 'TemplateElement[value.raw=/^\\s*javascript:/i]',
      message: 'javascript: URLs are banned (C2).',
    },
  ],
  stringTimers: [
    {
      selector:
        'CallExpression[callee.name=/^(setTimeout|setInterval)$/][arguments.0.type=/^(Literal|TemplateLiteral|BinaryExpression)$/]',
      message: 'String arguments to setTimeout/setInterval are banned (C2).',
    },
    {
      selector:
        'CallExpression[callee.property.name=/^(setTimeout|setInterval)$/][arguments.0.type=/^(Literal|TemplateLiteral|BinaryExpression)$/]',
      message: 'String arguments to setTimeout/setInterval are banned (C2).',
    },
  ],
  setAttribute: [
    {
      selector: 'CallExpression[callee.property.name=/^(setAttribute|setAttributeNS|setAttributeNode)$/]',
      message: 'Set attributes only through el() / setSafeAttr() in src/shared/el.ts (allowlist, C2).',
    },
  ],
  workers: [
    {
      selector: 'NewExpression[callee.name=/^(Worker|SharedWorker)$/]',
      message: 'Create workers only in the dedicated worker client module (Trusted Types, C1).',
    },
  ],
  cookies: [
    {
      selector: 'MemberExpression[object.name="document"][property.name="cookie"]',
      message: 'Cookies are banned (P3).',
    },
  ],
  beacon: [
    {
      selector: 'MemberExpression[property.name="sendBeacon"]',
      message: 'sendBeacon is banned: nothing may leave the device (P1).',
    },
  ],
};

/** All syntax bans except the listed ids. */
function syntaxBans(...except) {
  return [
    'error',
    ...Object.entries(SYNTAX_BANS)
      .filter(([id]) => !except.includes(id))
      .flatMap(([, rules]) => rules),
  ];
}

// ---------------------------------------------------------------------------
// Network and storage APIs: allowed only in the one module that needs each.
// This makes privacy promises P1/P2 checkable by reading this file.
// ---------------------------------------------------------------------------
const GLOBAL_BANS = {
  fetch: 'Network access only in src/engine/worker/modelLoader.ts (same-origin model files, P1).',
  XMLHttpRequest: 'XMLHttpRequest is banned (P1).',
  WebSocket: 'WebSocket is banned (P1).',
  EventSource: 'EventSource is banned (P1).',
  localStorage: 'localStorage only in src/shared/prefs.ts, for non-sensitive flags (P2).',
  sessionStorage: 'sessionStorage is banned (P2).',
  indexedDB: 'IndexedDB only in src/shared/db.ts, for study/lab data, never images (P2).',
  caches: 'Cache Storage is banned until the M9 service worker (P4).',
  eval: 'eval is banned (C2).',
};

function globalBans(...except) {
  const allowed = Object.entries(GLOBAL_BANS).filter(([name]) => !except.includes(name));
  return {
    'no-restricted-globals': ['error', ...allowed.map(([name, message]) => ({ name, message }))],
    'no-restricted-properties': [
      'error',
      ...allowed.flatMap(([property, message]) =>
        ['window', 'self', 'globalThis'].map((object) => ({ object, property, message })),
      ),
    ],
  };
}

export default defineConfig(
  {
    ignores: [
      'dist/',
      'coverage/',
      'node_modules/',
      'public/',
      'study-packs/',
      'course work */',
      'colab/',
    ],
  },
  {
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
  },

  // --- TypeScript (app, tests, config) -------------------------------------
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { security },
    rules: {
      // Code execution
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-restricted-syntax': syntaxBans(),
      ...globalBans(),
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'onnxruntime-web',
              message: 'Import onnxruntime-web only inside src/engine/worker/ (keeps models off the main thread).',
            },
            {
              name: '@contentauth/c2pa-wasm',
              message: 'Import c2pa-wasm only inside src/engine/worker/ (hostile files are parsed off the main thread).',
            },
          ],
        },
      ],

      // Logging: only through src/shared/log.ts, which is stripped from production builds (P5).
      'no-console': 'error',
      'no-debugger': 'error',

      // Regex safety for parsers of untrusted data
      'security/detect-unsafe-regex': 'error',
      'security/detect-non-literal-regexp': 'error',
      'security/detect-bidi-characters': 'error',
      'security/detect-eval-with-expression': 'error',

      // General correctness
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-empty': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unsafe-finally': 'error',
      'no-prototype-builtins': 'error',
      'no-param-reassign': 'error',
      curly: ['error', 'multi-line'],
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },

  // --- Reviewed per-file exceptions (each lifts exactly one ban) ------------
  {
    files: ['src/shared/el.ts'],
    rules: { 'no-restricted-syntax': syntaxBans('setAttribute') },
  },
  {
    files: ['src/shared/log.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['src/shared/prefs.ts'],
    rules: globalBans('localStorage'),
  },
  {
    files: ['src/shared/db.ts'],
    rules: globalBans('indexedDB'),
  },
  {
    files: ['src/engine/worker/modelLoader.ts'],
    rules: globalBans('fetch'),
  },
  {
    files: ['src/engine/worker/**/*.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // SPEC C9: the public Check page ignores all URL parameters. Reading them is banned here.
    files: ['src/pages/check/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        ...syntaxBans(),
        {
          selector: 'MemberExpression[property.name=/^(search|hash|searchParams)$/]',
          message: 'The Check page must ignore URL parameters (C9).',
        },
        {
          selector: 'Identifier[name="URLSearchParams"]',
          message: 'The Check page must ignore URL parameters (C9).',
        },
      ],
    },
  },
  {
    // The single place a Worker is created, through the "detector-worker" Trusted Types policy.
    files: ['src/engine/detectorClient.ts'],
    rules: { 'no-restricted-syntax': syntaxBans('workers') },
  },

  // --- Tests: may probe banned APIs to prove they are handled safely -------
  {
    files: ['tests/**/*.ts'],
    rules: {
      'no-restricted-syntax': syntaxBans('htmlProps', 'setAttribute', 'jsUrls', 'workers'),
      ...globalBans('fetch', 'localStorage', 'indexedDB'),
      'no-script-url': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },

  // --- Plain JS files (this config, Node scripts) ---------------------------
  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        WebSocket: 'readonly',
        setTimeout: 'readonly',
      },
    },
    rules: {
      'no-eval': 'error',
      'no-new-func': 'error',
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
);
