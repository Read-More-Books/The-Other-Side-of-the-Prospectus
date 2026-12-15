import { gameData } from '../src/data/index';
import { simulate } from '../tests/helpers';

const state = simulate({ seed: 20260831 });
const seen = new Set(Object.keys(state.seen));
const later = gameData.events.filter((e) => e.semesterId !== 's1');
const missing = later.filter((e) => !seen.has(e.id)).map((e) => ({ id: e.id, title: e.title, semesterId: e.semesterId, slot: e.slot }));
const s1Missing = gameData.events.filter((e) => e.semesterId === 's1' && !seen.has(e.id)).map((e) => e.id);
console.log(JSON.stringify({ total: later.length, seen: later.length - missing.length, missing, s1Missing }, null, 2));
