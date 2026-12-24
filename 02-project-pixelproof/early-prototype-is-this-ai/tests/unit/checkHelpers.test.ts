import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckResult } from '../../src/engine/result';
import { pickFromClipboard, pickFromList } from '../../src/pages/check/fileSources';
import { formatCheckedDate, resultSummaryText } from '../../src/pages/check/summary';
import { dismissIntro, isIntroDismissed } from '../../src/shared/prefs';
import { STRINGS } from '../../src/shared/strings.en';

const file = (name = 'a.png'): File => new File(['x'], name);

describe('file sources', () => {
  it('accepts exactly one file', () => {
    expect(pickFromList(null)).toBeNull();
    expect(pickFromList([])).toBeNull();
    const one = file();
    expect(pickFromList([one])).toEqual({ file: one });
    expect(pickFromList([file(), file()])).toEqual({ error: 'one_at_a_time' });
  });

  it('reads only files from a paste, never text', () => {
    expect(pickFromClipboard(null)).toEqual({ error: 'no_image_in_paste' });
    const pasted = file();
    const getData = vi.fn();
    const fromFiles = { files: [pasted], items: [], getData } as unknown as DataTransfer;
    expect(pickFromClipboard(fromFiles)).toEqual({ file: pasted });
    const item = { kind: 'file', getAsFile: () => pasted };
    const textItem = { kind: 'string', getAsFile: () => null };
    const fromItems = { files: [], items: [textItem, item], getData } as unknown as DataTransfer;
    expect(pickFromClipboard(fromItems)).toEqual({ file: pasted });
    const nullItem = { kind: 'file', getAsFile: () => null };
    expect(pickFromClipboard({ files: [], items: [nullItem], getData } as unknown as DataTransfer)).toEqual({ error: 'no_image_in_paste' });
    expect(getData).not.toHaveBeenCalled();
  });
});

describe('copied summary', () => {
  const base = {
    headline: STRINGS.verdicts.CANT_TELL.headline,
    subtext: STRINGS.verdicts.CANT_TELL.subtext,
    reasons: [STRINGS.reasons.noClearSigns],
    nextSteps: [...STRINGS.nextSteps],
    verdict: 'CANT_TELL',
    appVersion: '0.4.0',
    thresholdsVersion: 't-1',
    modelsVersion: 'm-1',
    checkedAt: '2026-10-01T12:00:00.000Z',
  } as unknown as CheckResult;

  it('keeps the verdict, reasons, next steps, caveat, date and versions', () => {
    expect(resultSummaryText(base)).toBe(
      [
        "Is This AI? result: Can't tell",
        STRINGS.verdicts.CANT_TELL.subtext,
        '',
        'Why:',
        `- ${STRINGS.reasons.noClearSigns}`,
        '',
        'What you can do:',
        ...STRINGS.nextSteps.map((s) => `- ${s}`),
        '',
        STRINGS.summary.caveat,
        'Checked on 1 October 2026. Checker version 0.4.0, settings t-1, detectors m-1.',
      ].join('\n'),
    );
  });

  it('omits empty sections for errors', () => {
    const text = resultSummaryText({ ...base, verdict: 'ERROR', reasons: [] });
    expect(text).not.toContain('Why:');
    expect(text).not.toContain('What you can do:');
  });

  it('falls back to the raw date text if it is not a date', () => {
    expect(formatCheckedDate('not a date')).toBe('not a date');
  });
});

describe('prefs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('remembers the intro dismissal', () => {
    expect(isIntroDismissed()).toBe(false);
    dismissIntro();
    expect(isIntroDismissed()).toBe(true);
  });

  it('works when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(isIntroDismissed()).toBe(false);
    expect(() => {
      dismissIntro();
    }).not.toThrow();
  });
});
