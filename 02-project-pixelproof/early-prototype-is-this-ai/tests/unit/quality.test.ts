// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  assessQuality,
  estimateJpegQuality,
  isLikelyScreenshot,
  jpegQualityOf,
} from '../../src/engine/quality';
import { STRINGS } from '../../src/shared/strings.en';
import { buildJpeg, buildPng, ijgLuminanceTable, toZigzag } from '../helpers/imageBuilders';

describe('JPEG quality estimate (IJG table scaling)', () => {
  it.each([5, 10, 25, 40, 50, 59, 60, 70, 75, 85, 90, 95, 99])('recovers quality %i exactly', (q) => {
    expect(estimateJpegQuality(toZigzag(ijgLuminanceTable(q)))).toBe(q);
  });

  it('handles the extremes and bad tables', () => {
    expect(estimateJpegQuality(new Array<number>(64).fill(1))).toBe(100);
    expect(estimateJpegQuality(new Array<number>(64).fill(255))).toBeLessThanOrEqual(2);
    // Natural-order input is a different table: the estimate is only approximate.
    expect(Math.abs((estimateJpegQuality(ijgLuminanceTable(75)) ?? 0) - 75)).toBeLessThan(15);
    expect(estimateJpegQuality([1, 2, 3])).toBeNull();
    expect(estimateJpegQuality(new Array<number>(64).fill(0))).toBeNull();
  });

  it('reads the luminance table from a file', () => {
    expect(jpegQualityOf(buildJpeg({ quality: 40 }))).toBe(40);
    expect(jpegQualityOf(buildJpeg({ quality: null }))).toBeNull();
    expect(jpegQualityOf(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
});

describe('screenshot heuristic', () => {
  it('matches common screen sizes in either orientation, only without camera EXIF', () => {
    expect(isLikelyScreenshot(1170, 2532, 'jpeg', false)).toBe(true);
    expect(isLikelyScreenshot(2532, 1170, 'jpeg', false)).toBe(true);
    expect(isLikelyScreenshot(2880, 1800, 'png', false)).toBe(true);
    expect(isLikelyScreenshot(1170, 2532, 'jpeg', true)).toBe(false);
    expect(isLikelyScreenshot(4032, 3024, 'jpeg', false)).toBe(false);
  });

  it('matches exact screen aspect ratios for PNGs only', () => {
    expect(isLikelyScreenshot(1280, 720, 'png', false)).toBe(true); // 16:9
    expect(isLikelyScreenshot(1280, 720, 'jpeg', false)).toBe(false);
    expect(isLikelyScreenshot(1281, 720, 'png', false)).toBe(false);
    expect(isLikelyScreenshot(0, 720, 'png', false)).toBe(false);
  });
});

describe('assessQuality', () => {
  it('reports normal reliability for a clean photo', () => {
    const report = assessQuality({ bytes: buildJpeg({ quality: 92 }), format: 'jpeg', width: 4032, height: 3024, hasCameraExif: true });
    expect(report).toEqual({ flags: [], reliability: 'normal', jpegQuality: 92 });
  });

  it('flags small, heavily compressed screenshots with plain-English reasons', () => {
    const report = assessQuality({ bytes: buildJpeg({ quality: 35 }), format: 'jpeg', width: 200, height: 200, hasCameraExif: false });
    expect(report.flags.map((f) => f.flag)).toEqual(['too_small', 'heavily_compressed']);
    expect(report.flags[1]?.reason).toBe(STRINGS.quality.heavily_compressed);
    expect(report.reliability).toBe('reduced');
    const screenshot = assessQuality({ bytes: buildPng(), format: 'png', width: 1179, height: 2556, hasCameraExif: false });
    expect(screenshot.flags.map((f) => f.flag)).toEqual(['likely_screenshot']);
    expect(screenshot.jpegQuality).toBeNull();
  });

  it('does not flag quality 60 or above', () => {
    const report = assessQuality({ bytes: buildJpeg({ quality: 60 }), format: 'jpeg', width: 1000, height: 800, hasCameraExif: false });
    expect(report.flags).toEqual([]);
  });
});
