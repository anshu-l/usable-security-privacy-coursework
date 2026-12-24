import { describe, expect, it, vi } from 'vitest';
import { parseExpected } from '../../src/pages/lab/fixtures';
import { renderTabs, tabFromUrl } from '../../src/pages/lab/tabs';
import { el } from '../../src/shared/el';
import { ValidationError } from '../../src/shared/validate';

const row = { pytorch: 0.2, onnx_fp32: 0.2, onnx_int8: 0.21, pixelMean: [0.1, 0.2, 0.3], probe: [[0], [0], [0]] };
const expected = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema: 1,
  generatedAt: '2026-10-01T10:00:00+00:00',
  environment: { python: '3.12' },
  probeFractions: [[0, 0]],
  fixtures: [{ file: 'fx01_gradient_h_224x224.png', width: 224, height: 224 }],
  models: {
    ateeqq: {
      repo: 'Ateeqq/ai-vs-human-image-detector',
      revision: '60e82406916921b823616bee33397baab38af3f0',
      labels: ['ai', 'hum'],
      aiIndex: 0,
      chosenVariant: 'onnx_int8',
      maxDeltaFp32: 0.001,
      maxDeltaInt8: 0.02,
      argmaxMatchInt8: true,
      results: { 'fx01_gradient_h_224x224.png': row },
    },
  },
  ...overrides,
});

describe('expected.json parsing', () => {
  it('accepts the notebook format', () => {
    const parsed = parseExpected(expected());
    expect(parsed.models.get('ateeqq')?.results.get('fx01_gradient_h_224x224.png')?.onnx_int8).toBe(0.21);
  });

  it.each([
    ['a wrong schema', expected({ schema: 2 })],
    ['a bad fixture name', expected({ fixtures: [{ file: '../x.png', width: 1, height: 1 }] })],
    ['an unknown top-level field', expected({ extra: true })],
    ['a bad model id', expected({ models: { '<b>': {} } })],
    ['a result for an unknown image', expected({ models: { ateeqq: { ...(expected()['models'] as { ateeqq: object }).ateeqq, results: { 'fx09_x.png': row } } } })],
    ['a score above 1', expected({ models: { ateeqq: { ...(expected()['models'] as { ateeqq: object }).ateeqq, results: { 'fx01_gradient_h_224x224.png': { ...row, pytorch: 2 } } } } })],
  ])('rejects %s', (_label, value) => {
    expect(() => parseExpected(value)).toThrow(ValidationError);
  });
});

describe('lab tabs (C9)', () => {
  const ids = ['diagnostics', 'evaluate', 'variants', 'study'] as const;

  it('accepts only allowlisted ?tab= values', () => {
    expect(tabFromUrl('?tab=evaluate', ids, 'diagnostics')).toBe('evaluate');
    expect(tabFromUrl('?tab=<script>', ids, 'diagnostics')).toBe('diagnostics');
    expect(tabFromUrl('?tab=javascript:alert(1)&x=1', ids, 'diagnostics')).toBe('diagnostics');
    expect(tabFromUrl('', ids, 'diagnostics')).toBe('diagnostics');
  });

  it('shows one panel at a time and supports arrow keys', () => {
    const panels = ids.map(() => el('div'));
    const onChange = vi.fn();
    const list = renderTabs(ids.map((id, i) => ({ id, label: id, panel: panels[i] ?? el('div') })), 'evaluate', onChange);
    document.body.replaceChildren(list, ...panels);
    expect(panels.map((p) => p.hidden)).toEqual([true, false, true, true]);
    const buttons = [...list.querySelectorAll('button')];
    expect(buttons[1]?.getAttribute('aria-selected')).toBe('true');
    buttons[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(panels.map((p) => p.hidden)).toEqual([true, true, false, true]);
    buttons[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    buttons[3]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(onChange).toHaveBeenLastCalledWith('diagnostics');
    buttons[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    buttons[3]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    buttons[2]?.click();
    expect(onChange).toHaveBeenLastCalledWith('variants');
    expect(document.activeElement).toBe(buttons[0]);
  });
});

describe('installed Colab outputs', () => {
  it('expected.json is valid and was made from the same model versions as models.json', async () => {
    const { installedExpected } = await import('../../src/pages/lab/fixtures');
    const { MODELS_CONFIG } = await import('../../src/engine/config');
    const expectedScores = installedExpected();
    if (expectedScores === null) return; // not installed in this checkout
    expect(expectedScores.fixtures).toHaveLength(8);
    for (const model of MODELS_CONFIG.models) {
      const exp = expectedScores.models.get(model.id);
      expect(exp, model.id).toBeDefined();
      expect(exp?.revision).toBe(model.source.revision);
      expect(exp?.aiIndex).toBe(model.aiIndex);
      expect(exp?.chosenVariant).toBe(`onnx_${model.variant}`);
      expect(exp?.results.size).toBe(8);
    }
  });
});
