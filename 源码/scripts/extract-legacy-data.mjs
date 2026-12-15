/**
 * 一次性工具：从旧版单文件原型中抽取剧情与数值数据，输出为结构化 JSON。
 * 旧版文件只读，不会被修改。
 *
 * 用法：node scripts/extract-legacy-data.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const legacyPath = 'D:/DMGAME/大学四年游戏设计文档/90_原型/大学四年_大一上_可玩版.html';
const outDir = path.join(projectRoot, 'src', 'data');

const html = fs.readFileSync(legacyPath, 'utf8');

/** 从声明处开始，按括号配对截取一段（字符串感知）。 */
function extractDecl(name) {
  const key = `const ${name} =`;
  const start = html.indexOf(key);
  if (start < 0) throw new Error(`找不到声明 ${name}`);
  let i = start + key.length;
  while (i < html.length && !'[{'.includes(html[i])) i++;
  const open = html[i];
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let j = i; j < html.length; j++) {
    const ch = html[j];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        return html.slice(start, j + 1) + ';';
      }
    }
  }
  throw new Error(`声明 ${name} 括号不闭合`);
}

// EVENTS 由数组字面量 + 后续 EVENTS.push(...) 组成，单独处理
const eventsStart = html.indexOf('const EVENTS =');
const eventsEnd = html.indexOf('/* ==================== 事件调度');
if (eventsStart < 0 || eventsEnd < 0) throw new Error('找不到 EVENTS 区块');
const eventsCode = html.slice(eventsStart, eventsEnd);

const code = [
  extractDecl('PLANS'),
  extractDecl('COURSES'),
  extractDecl('REL_META'),
  extractDecl('STAT_META'),
  extractDecl('ENDING_META'),
  eventsCode
].join('\n');

const load = new Function(
  code + '\nreturn { PLANS, COURSES, REL_META, STAT_META, ENDING_META, EVENTS, FILLER_EVENT };'
);
const { PLANS, COURSES, REL_META, STAT_META, ENDING_META, EVENTS, FILLER_EVENT } = load();

const PLAN_KEYS = ['study', 'english', 'energy', 'pressure', 'focus', 'boundary', 'selfTrust', 'money', 'sleep', 'stability'];

function cleanPlan(p) {
  const out = { id: p.id, group: p.group, name: p.name, desc: p.desc, effects: {} };
  for (const k of PLAN_KEYS) if (typeof p[k] === 'number') out.effects[k] = p[k];
  if (p.rel) out.effects.rel = p.rel;
  return out;
}

function cleanEffects(eff = {}) {
  const out = { ...eff };
  if (out.rel) out.rel = { ...out.rel };
  if (out.flags) out.flags = { ...out.flags };
  if (Array.isArray(out.unflag)) out.unflag = [...out.unflag];
  return out;
}

function cleanEvent(e) {
  const out = {
    id: e.id,
    title: e.title,
    weeks: e.weeks ? [e.weeks[0], e.weeks[1]] : [1, 16],
    scene: e.scene,
    time: e.time,
    weather: e.weather,
    lines: e.lines.map((l) => {
      const line = { who: l.who, text: l.text };
      if (l.ch) line.ch = l.ch;
      if (l.expr) line.expr = l.expr;
      return line;
    }),
    choices: e.choices.map((c) => ({
      text: c.text,
      effects: cleanEffects(c.effects),
      result: c.result
    }))
  };
  if (e.forced) out.forced = true;
  if (e.req) out.req = e.req;
  return out;
}

const characters = REL_META.map((r) => ({ id: r.id, name: r.name, role: r.type, relatable: true }));
for (const extra of [
  { id: 'mom', name: '母亲', role: '家人', relatable: false },
  { id: 'dad', name: '父亲', role: '家人', relatable: false }
]) {
  if (!characters.some((c) => c.id === extra.id)) characters.push(extra);
}

const scenes = [
  ['dorm', '宿舍'], ['classroom', '教室'], ['library', '图书馆'], ['canteen', '食堂'],
  ['sports', '操场'], ['club', '社团活动室'], ['lab', '机房'], ['office', '办公室'],
  ['gate', '校门'], ['city', '城市'], ['home', '家'], ['online', '线上']
].map(([id, name]) => ({ id, name }));

const courses = COURSES.map((c) => ({
  id: c.id,
  name: c.name,
  type: c.type,
  credits: c.credits,
  weights: { process: c.wp, mid: c.wm, final: c.wf },
  initial: {
    mastery: c.mastery,
    recentPractice: c.recentPractice,
    stability: c.stability,
    confidence: c.confidence,
    attendance: c.attendance,
    homework: c.homework,
    quiz: c.quiz,
    curve: c.curve
  }
}));

const config = {
  totalWeeks: 16,
  midtermWeek: 8,
  finalWeek: 16,
  semesterGpaCap: 3.3,
  cohortSize: 120,
  classSize: 30,
  initialStats: {
    energy: 74, pressure: 28, focus: 58, selfTrust: 45, boundary: 42, money: 2000, sleepDebt: 0
  },
  initialRelations: {
    chen: 40, zhao: 45, lin: 38, su: 35, ke: 32, zhou: 30, family: 60, lover: 25, teacher: 30
  },
  loverNames: ['沈知夏', '江叙'],
  baseline: {
    pressureBase: 1.5,
    pressureSleepDebt: 2,
    sleepDebtDanger: 3,
    energyRecover: 5,
    focusBase: 1.5,
    focusSleepDebt: 1,
    weeklyAllowance: 480
  },
  relationDecay: {
    chen: 0.3, zhao: 0.3, lin: 0.3, su: 0.6, zhou: 0.8, ke: 0.6, family: 0.4, lover: 1.2, teacher: 0.2
  },
  endings: ENDING_META.map((e) => ({ id: e.id, title: e.title, hint: e.hint }))
};

const events = EVENTS.map(cleanEvent);
const ids = new Set(events.map((e) => e.id));
if (events.length !== 64) throw new Error(`事件数量不是 64，而是 ${events.length}`);
if (ids.size !== events.length) throw new Error('事件 id 有重复');

fs.mkdirSync(outDir, { recursive: true });
const write = (name, data) => {
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`写出 ${name}: ${Array.isArray(data) ? data.length + ' 条' : 'ok'}`);
};

write('plans.json', PLANS.map(cleanPlan));
write('events.json', events);
write('filler-event.json', cleanEvent(FILLER_EVENT));
write('courses.json', courses);
write('characters.json', characters);
write('scenes.json', scenes);
write('config.json', config);
console.log('完成。');
