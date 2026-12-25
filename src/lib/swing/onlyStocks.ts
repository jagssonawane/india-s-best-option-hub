import type { SmLive } from "./api";

/** The Smart money board cut down to these stocks: ranks, sides and sectors are counted again among them. */
export function onlyStocks(d: SmLive, symbols: ReadonlySet<string>): SmLive {
  const kept = d.stocks.filter((s) => symbols.has(s.sym));
  const list = (syms: readonly string[]) => syms.filter((s) => symbols.has(s));
  const [bull, bear] = [list(d.bull), list(d.bear)];
  const rank = new Map([...bull.map((s, i) => [s, i + 1] as const), ...bear.map((s, i) => [s, i + 1] as const)]);
  const stocks = kept.map((s) => ({ ...s, rank: rank.get(s.sym) ?? s.rank }));
  const groups = new Map<string, number[]>();
  for (const s of stocks) groups.set(s.sector, [...(groups.get(s.sector) ?? []), s.pct]);
  const sectors = [...groups]
    .map(([name, p]) => ({ name, pct: Math.round((p.reduce((a, b) => a + b, 0) / p.length) * 100) / 100, up: p.filter((v) => v > 0).length, down: p.filter((v) => v < 0).length, n: p.length }))
    .sort((a, b) => b.pct - a.pct);
  return { ...d, stocks, bull, bear, sectors };
}
