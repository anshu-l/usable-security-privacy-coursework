// Mirrors server/app/models.py clean_display_name so the app never offers a
// name the directory will refuse: NFC, 1–40 characters, no Unicode C* (controls,
// Cf such as ZWJ and bidi overrides, surrogates, private use, unassigned),
// no Zl/Zp, no blank-looking fillers, no stacked or leading combining marks,
// and at least one visible character.
const BAD = /[\p{C}\p{Zl}\p{Zp}]/u;
const BLANK_LOOKING = /[ᅟᅠㅤﾠ⠀]/;
const MARK = /\p{M}/u;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
const MAX_MARK_RUN = 4;

export type NameProblem = 'length' | 'invisible' | null;

export function displayNameProblem(s: string): NameProblem {
  const t = s.normalize('NFC').trim();
  const chars = [...t];
  if (chars.length < 1 || chars.length > 40) return 'length';
  let run = 0;
  let visible = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (BAD.test(ch) || BLANK_LOOKING.test(ch)) return 'invisible';
    if (MARK.test(ch)) {
      run++;
      if (i === 0 || run > MAX_MARK_RUN) return 'invisible';
    } else {
      run = 0;
      visible = visible || VISIBLE.test(ch);
    }
  }
  return visible ? null : 'invisible';
}

export function validDisplayName(s: string): boolean {
  return displayNameProblem(s) === null;
}
