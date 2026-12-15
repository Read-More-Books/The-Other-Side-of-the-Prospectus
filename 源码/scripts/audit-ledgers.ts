import fs from 'node:fs';

/** 只读审计：ledgers.json 条件里引用的 flag，是否在数据或引擎里有写入点。 */
const read = (path: string): unknown => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));

function flagsInCondition(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) flagsInCondition(item, out);
    return;
  }
  const record = node as Record<string, unknown>;
  if (typeof record.flag === 'string') out.add(record.flag);
  for (const value of Object.values(record)) flagsInCondition(value, out);
}

const ledgers = read('../src/data/ledgers.json') as { id: string; recordCondition?: unknown }[];
const referenced = new Map<string, string[]>();
for (const ledger of ledgers) {
  const set = new Set<string>();
  flagsInCondition(ledger.recordCondition, set);
  for (const flag of set) {
    if (!referenced.has(flag)) referenced.set(flag, []);
    referenced.get(flag)!.push(ledger.id);
  }
}

const written = new Set<string>();
const dataFiles = ['events.json', 'events-later.json', 'windows.json', 'holidays.json', 'checkpoints.json', 'items.json'];
for (const file of dataFiles) {
  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const record = value as Record<string, unknown>;
    if (record.flags && typeof record.flags === 'object') {
      for (const key of Object.keys(record.flags as Record<string, unknown>)) written.add(key);
    }
    for (const item of Object.values(record)) walk(item);
  };
  walk(read(`../src/data/${file}`));
}

const engineSource = fs.readFileSync(new URL('../src/core/engine.ts', import.meta.url), 'utf8');
for (const match of engineSource.matchAll(/flags(?:\.|\[['"])([A-Za-z0-9_]+)/g)) written.add(match[1]);

const missing = [...referenced.entries()]
  .filter(([flag]) => !written.has(flag))
  .map(([flag, ledgerIds]) => ({ flag, ledgers: [...new Set(ledgerIds)] }));

console.log(
  JSON.stringify(
    {
      ledgers: ledgers.length,
      referencedFlags: referenced.size,
      writtenFlags: written.size,
      missingCount: missing.length,
      missing
    },
    null,
    2
  )
);
