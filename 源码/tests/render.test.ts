import { describe, expect, it } from 'vitest';
import { createGame, rankFromScore } from '../src/core/engine';
import { gameData } from '../src/data/index';
import { experienceTypeLabel, gradeClass, metricLabel, settleAtLabel } from '../src/renderer/ui';
import { midReportHTML } from '../src/renderer/views';
import { FIXED_NOW } from './helpers';

describe('展示口径一致性', () => {
  it('颜色档位与字母等级同阈值：78 分是 B，不再套用 A 色', () => {
    expect(gradeClass(78)).toBe('g-B');
    expect(gradeClass(85)).toBe('g-A');
    expect(gradeClass(68)).toBe('g-C');
    expect(gradeClass(60)).toBe('g-C');
    expect(gradeClass(59)).toBe('g-F');
  });

  it('期中班级排名使用学期常规分布，与期末一致', () => {
    const state = createGame(gameData, 11, FIXED_NOW);
    state.semesterIndex = gameData.semesters.length - 1;
    const semester = gameData.semesters[state.semesterIndex];
    state.midAvg = 75;
    const html = midReportHTML(state, gameData);
    const expected = rankFromScore(75, semester.routineMean, semester.routineSd, gameData.config.classSize);
    expect(html).toContain(`<div class="v">${expected}<small>/ ${gameData.config.classSize}</small></div>`);
  });

  it('内部枚举显示为中文', () => {
    expect(experienceTypeLabel('internship')).toBe('实习');
    expect(settleAtLabel('juniorSpring')).toBe('大三下结算');
    expect(metricLabel('counter.english')).toBe('英语');
    expect(experienceTypeLabel('unknown')).toBe('unknown');
  });
});
