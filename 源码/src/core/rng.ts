/** mulberry32：状态可序列化，读档后继续抽随机数结果一致。 */
export interface RngStep {
  state: number;
  value: number;
}

export function nextRandom(state: number): RngStep {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { state: next, value };
}

/** Box–Muller，消费两个均匀随机数。 */
export function nextGaussian(state: number): RngStep {
  const a = nextRandom(state);
  const b = nextRandom(a.state);
  const u = a.value > 0 ? a.value : 1e-9;
  const value = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * b.value);
  return { state: b.state, value };
}

/** 从任意字符串派生种子，便于测试与“固定种子重放”。 */
export function seedFromString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
