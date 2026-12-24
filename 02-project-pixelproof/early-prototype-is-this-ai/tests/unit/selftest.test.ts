// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SELFTEST_MODEL, selftestExpectedLogits, selftestInput } from '../../src/engine/selftest';

describe('runtime self-test model', () => {
  it('has input channel means 0.2, -0.4, 0.5', () => {
    const input = selftestInput();
    const plane = SELFTEST_MODEL.width * SELFTEST_MODEL.height;
    expect(input).toHaveLength(3 * plane);
    const mean = (c: number): number => input.slice(c * plane, (c + 1) * plane).reduce((a, b) => a + b, 0) / plane;
    expect(mean(0)).toBeCloseTo(0.2, 5);
    expect(mean(1)).toBeCloseTo(-0.4, 5);
    expect(mean(2)).toBeCloseTo(0.5, 5);
  });

  it('expects the logits verified with onnxruntime when the model was made', () => {
    const [a, b] = selftestExpectedLogits();
    expect(a).toBeCloseTo(-0.2, 10);
    expect(b).toBeCloseTo(0.175, 10);
  });

  it('points at the committed model file', () => {
    expect(SELFTEST_MODEL.file).toBe('selftest/selftest.onnx');
    expect(SELFTEST_MODEL.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
