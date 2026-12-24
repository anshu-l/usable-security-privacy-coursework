/**
 * The ONLY use of localStorage in the app (enforced by ESLint): a non-sensitive
 * "first-visit intro dismissed" flag (SPEC §4.2 rule 7). Nothing about images or results is
 * ever stored. Storage can be blocked (private mode, settings), so every access is guarded
 * and the page works without it.
 */

const INTRO_DISMISSED_KEY = 'is-this-ai:intro-dismissed:v1';

export function isIntroDismissed(): boolean {
  try {
    return localStorage.getItem(INTRO_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissIntro(): void {
  try {
    localStorage.setItem(INTRO_DISMISSED_KEY, '1');
  } catch {
    // Storage unavailable: the intro simply shows again next time.
  }
}
