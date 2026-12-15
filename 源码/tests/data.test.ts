import { describe, expect, it } from 'vitest';
import { validateGameData } from '../src/data/schema';
import { gameData } from '../src/data/index';
import plans from '../src/data/plans.json';
import events from '../src/data/events.json';
import eventsLater from '../src/data/events-later.json';
import fillerEvent from '../src/data/filler-event.json';
import courses from '../src/data/courses.json';
import characters from '../src/data/characters.json';
import scenes from '../src/data/scenes.json';
import semesters from '../src/data/semesters.json';
import windows from '../src/data/windows.json';
import ledgers from '../src/data/ledgers.json';
import endings from '../src/data/endings.json';
import holidays from '../src/data/holidays.json';
import checkpoints from '../src/data/checkpoints.json';
import experiences from '../src/data/experiences.json';
import relations from '../src/data/relations.json';
import items from '../src/data/items.json';
import annualNodes from '../src/data/calendar.json';
import config from '../src/data/config.json';

const allEvents = [...events, ...eventsLater];
const raw = {
  plans,
  events: allEvents,
  fillerEvent,
  courses,
  characters,
  scenes,
  semesters,
  windows,
  ledgers,
  endings,
  holidays,
  checkpoints,
  experiences,
  relations,
  items,
  annualNodes,
  config
};

describe('数据完整性', () => {
  it('schema 与引用完整性校验通过', () => {
    const result = validateGameData(raw);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('二期内容数量符合框架口径', () => {
    expect(semesters.length).toBe(8);
    expect(windows.length).toBe(48);
    expect(ledgers.length).toBe(27);
    expect(endings.length).toBe(22);
    expect(plans.length).toBe(19);
    expect(holidays.length).toBe(7);
    expect(checkpoints.length).toBe(6);
    expect(experiences.length).toBeGreaterThanOrEqual(10);
    expect(characters.length).toBeGreaterThanOrEqual(15);
    expect(new Set(endings.map((e) => e.id)).size).toBe(22);
    expect(new Set(windows.map((w) => w.id)).size).toBe(48);
    expect(new Set(ledgers.map((l) => l.id)).size).toBe(27);
  });

  it('除大四下外每学期 4–6 门课，大四下不排课，且课程引用不悬空', () => {
    const ids = new Set(courses.map((c) => c.id));
    for (const semester of semesters) {
      expect(semester.courseIds.length).toBeLessThanOrEqual(6);
      if (semester.id === 's8') expect(semester.courseIds.length).toBe(0);
      else expect(semester.courseIds.length).toBeGreaterThanOrEqual(4);
      for (const id of semester.courseIds) expect(ids.has(id)).toBe(true);
    }
  });

  it('全程 8×14 周，12 教学周 + 2 考试周', () => {
    for (const semester of semesters) {
      expect(semester.weeks).toBe(14);
      expect(semester.midtermWeek).toBeLessThanOrEqual(12);
      expect(semester.finalWeek).toBe(14);
    }
  });

  it('事件 id 唯一，场景/角色/课程引用不悬空', () => {
    const ids = allEvents.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(events.length).toBe(65);
    expect(eventsLater.length).toBe(112);

    const sceneIds = new Set(scenes.map((s) => s.id));
    const characterIds = new Set(characters.map((c) => c.id));
    const courseIds = new Set(courses.map((c) => c.id));

    for (const event of allEvents as Array<{
      scene: string;
      lines: Array<{ ch?: string }>;
      choices: Array<{ effects: { target?: string; rel?: Record<string, number> } }>;
    }>) {
      expect(sceneIds.has(event.scene)).toBe(true);
      for (const line of event.lines) {
        if (line.ch) expect(characterIds.has(line.ch)).toBe(true);
      }
      for (const choice of event.choices) {
        if (choice.effects.target && choice.effects.target !== 'all') {
          expect(courseIds.has(choice.effects.target)).toBe(true);
        }
        for (const id of Object.keys(choice.effects.rel ?? {})) {
          expect(characterIds.has(id)).toBe(true);
        }
      }
    }
  });

  it('学期 GPA 上限随学年抬升，且累计 GPA 数据可计算', () => {
    const caps = semesters.map((s) => s.gpaCap);
    expect(caps[0]).toBeCloseTo(3.3, 5);
    for (let i = 1; i < caps.length; i += 1) expect(caps[i]).toBeGreaterThanOrEqual(caps[i - 1]);
    expect(caps[caps.length - 1]).toBeLessThanOrEqual(4);
  });

  it('48 个窗口都有互斥组、情报等级和错过后果', () => {
    for (const w of windows) {
      expect(w.group in config.windowGroupLimits).toBe(true);
      expect(w.baseInfo).toBeGreaterThanOrEqual(0);
      expect(w.baseInfo).toBeLessThanOrEqual(3);
      expect(w.missText.length).toBeGreaterThan(0);
      expect(w.infoText['1']).toBeTruthy();
    }
    expect(windows.some((w) => w.baseInfo === 0)).toBe(true);
  });

  it('27 条账本都在三个批次节点结算，22 个结局优先级唯一', () => {
    const points = new Set(ledgers.map((l) => l.settleAt));
    expect(points).toEqual(new Set(['juniorSpring', 'seniorFall', 'graduation']));
    const priorities = endings.map((e) => e.priority);
    expect(new Set(priorities).size).toBe(priorities.length);
  });

  it('gameData 汇总包含所有二期数据', () => {
    expect(gameData.events.length).toBe(177);
    expect(gameData.semesters.length).toBe(8);
    expect(gameData.windows.length).toBe(48);
    expect(gameData.ledgers.length).toBe(27);
    expect(gameData.endings.length).toBe(22);
    expect(gameData.relations.types.length).toBe(6);
    expect(gameData.items.length).toBe(13);
    expect(gameData.items.filter((item) => item.purchasable !== false).length).toBeGreaterThanOrEqual(10);
  });
});
