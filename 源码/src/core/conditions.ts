import type { Condition, GameState, RelationField } from '../shared/gameTypes';

export function turnOf(state: GameState): number {
  return state.semesterIndex * 16 + state.week;
}

export function relationValue(state: GameState, id: string, field: RelationField): number {
  const rel = state.relationshipStates[id];
  if (rel) return rel[field];
  if (field === 'affection') return state.relations[id] ?? 0;
  return 0;
}

function relationships(state: GameState) {
  return Object.values(state.relationshipStates);
}

function maxSilentWeeks(state: GameState): number {
  const turn = turnOf(state);
  return relationships(state).reduce((max, rel) => Math.max(max, Math.max(0, turn - rel.lastContactTurn)), 0);
}

export function getMetric(state: GameState, key: string): number | string | boolean {
  if (key.startsWith('stat.')) {
    const stat = key.slice(5) as keyof GameState['stats'];
    return typeof state.stats[stat] === 'number' ? (state.stats[stat] as number) : 0;
  }
  if (key.startsWith('rel.')) {
    const [, id, field] = key.split('.');
    return relationValue(state, id, (field || 'affection') as RelationField);
  }
  if (key.startsWith('counter.')) {
    return state.counters[key.slice(8)] ?? 0;
  }
  if (key.startsWith('silent.')) {
    const id = key.slice(7);
    return Math.max(0, turnOf(state) - (state.relationshipStates[id]?.lastContactTurn ?? 0));
  }
  if (key.startsWith('tension.')) {
    return state.relationshipStates[key.slice(8)]?.tension ?? 0;
  }
  if (key.startsWith('flag.')) {
    return Boolean(state.flags[key.slice(5)]);
  }
  switch (key) {
    case 'gpa':
      return state.cumulativeGpa;
    case 'semesterGpa':
      return state.transcript?.gpa ?? 0;
    case 'credits':
      return state.totalCredits;
    case 'failedCount':
      return state.counters.failedCount ?? 0;
    case 'maxAffection':
      return relationships(state).reduce((max, rel) => Math.max(max, rel.affection), 0);
    case 'minAffection':
      return relationships(state).reduce((min, rel) => Math.min(min, rel.affection), 100);
    case 'maxTension':
      return relationships(state).reduce((max, rel) => Math.max(max, rel.tension), 0);
    case 'maxSilentWeeks':
      return maxSilentWeeks(state);
    case 'avgAffection': {
      const all = relationships(state);
      return all.length ? all.reduce((sum, rel) => sum + rel.affection, 0) / all.length : 0;
    }
    case 'avgRel':
      return getMetric(state, 'avgAffection');
    case 'semester.index':
      return state.semesterIndex;
    case 'semester.week':
      return state.week;
    case 'week':
      return state.week;
    case 'runNo':
      return state.runNo;
    case 'ngPlus':
      return state.ngPlus;
    default:
      return 0;
  }
}

function compare(actual: number | string | boolean, op: 'gte' | 'lte' | 'gt' | 'lt', value: number): boolean {
  if (typeof actual !== 'number') return false;
  if (op === 'gte') return actual >= value;
  if (op === 'lte') return actual <= value;
  if (op === 'gt') return actual > value;
  return actual < value;
}

export function evalCondition(state: GameState, condition: Condition | undefined): boolean {
  if (!condition) return true;
  if ('all' in condition) return condition.all.every((c) => evalCondition(state, c));
  if ('any' in condition) return condition.any.some((c) => evalCondition(state, c));
  if ('not' in condition) return !evalCondition(state, condition.not);
  if ('flag' in condition) {
    const value = Boolean(state.flags[condition.flag]);
    return condition.value === undefined ? value : value === condition.value;
  }
  if ('promise' in condition) {
    return (state.promises ?? []).some(
      (p) =>
        (p.id === condition.promise || p.id.startsWith(`${condition.promise}:`)) &&
        (!condition.status || p.status === condition.status)
    );
  }
  if ('memory' in condition) return (state.memories ?? []).some((m) => m.id === condition.memory);
  if ('route' in condition) return Boolean(state.flags[`route:${condition.route}`]);
  const actual = getMetric(state, condition.metric);
  if (condition.eq !== undefined) return actual === condition.eq;
  if (condition.gte !== undefined && !compare(actual, 'gte', condition.gte)) return false;
  if (condition.lte !== undefined && !compare(actual, 'lte', condition.lte)) return false;
  if (condition.gt !== undefined && !compare(actual, 'gt', condition.gt)) return false;
  if (condition.lt !== undefined && !compare(actual, 'lt', condition.lt)) return false;
  return true;
}
