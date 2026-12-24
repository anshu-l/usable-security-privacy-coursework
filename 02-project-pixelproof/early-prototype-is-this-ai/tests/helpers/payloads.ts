/** Hostile strings reused by every security test that feeds text into the UI (SPEC §10.5). */
export const XSS_PAYLOADS = [
  '<img src=x onerror=alert(1)>',
  '"><script>alert(1)</script>',
  'javascript:alert(1)',
  '<svg onload=alert(1)>',
  "';alert(1)//",
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<a href="javascript:alert(1)">x</a>',
  '{{constructor.constructor("alert(1)")()}}',
  // Right-to-left override (U+202E), built at runtime so the source stays free of bidi characters.
  `${String.fromCodePoint(0x202e)}gnp.exe`,
] as const;
