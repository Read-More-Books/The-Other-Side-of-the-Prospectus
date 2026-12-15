import { describe, expect, it } from 'vitest';
import { gradePoint } from '../src/core/engine';

/** 分段曲线：低分段平缓、高分段陡升；默认斜率下逐位比对。 */
describe('gradePoint 分段曲线', () => {
  it('默认斜率与分段表逐位一致', () => {
    const table: [number, number][] = [
      [45, 0],
      [50, 1.5],
      [55, 1.9],
      [60, 2.3],
      [65, 2.85],
      [70, 3.2],
      [75, 3.2],
      [80, 3.5],
      [85, 3.8],
      [90, 4],
      [100, 4]
    ];
    for (const [score, expected] of table) expect(gradePoint(score)).toBe(expected);
  });

  it('0–100 单调不减，且不突破 4.0', () => {
    let last = -1;
    for (let score = 0; score <= 100; score += 1) {
      const gp = gradePoint(score);
      expect(gp).toBeGreaterThanOrEqual(last);
      expect(gp).toBeLessThanOrEqual(4);
      last = gp;
    }
  });
});
