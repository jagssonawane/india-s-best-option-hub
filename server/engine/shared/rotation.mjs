/**
 * Sector rotation (relative rotation graph) and stock leaders. Pure.
 *
 * A sector is an equal-weight basket of its F&O stocks: the average daily return of the members that
 * traded, chained from 100. Against NIFTY:  RS = 100 × basket ÷ NIFTY;  RS-Ratio = 100 × RS ÷ EMA(RS, a);
 * RS-Momentum = 100 × RS-Ratio ÷ EMA(RS-Ratio, b). These are open approximations of the JdK measures.
 * A score is worked out only when all its inputs exist; missing inputs are never re-weighted away.
 */

const IST_OFFSET_SEC = 19_800;
const barDay = (b) => new Date((b.time + IST_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
/** Friday of an ISO day's week (a Saturday or Sunday session counts to the Friday before or after it, as in the app). */
const fridayOf = (iso) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return new Date(t + (5 - new Date(t).getUTCDay()) * 86_400_000).toISOString().slice(0, 10);
};
const emaFromFirst = (values, n) => {
  const a = 2 / (n + 1);
  const out = [];
  for (const v of values) out.push(out.length ? a * v + (1 - a) * out[out.length - 1] : v);
  return out;
};

/** Meaning-colour token of each quadrant. */
export const QUADRANT_TOKEN = {
  Leading: "bullish",
  Improving: "info",
  Weakening: "warning",
  Lagging: "bearish",
};
export const RETURN_LABELS = ["1W", "1M", "3M", "6M", "1Y"];

export const SETTINGS = {
  daily: { ratio: 30, momentum: 10, returns: [5, 21, 63, 126, 252], averages: [20, 50, 200], volume: 20 },
  weekly: { ratio: 10, momentum: 4, returns: [1, 4, 13, 26, 52], averages: [4, 10, 40], volume: 10 },
};
const TRAIL = 30;
const MIN_MEMBERS = 3;
const MIN_VALID_SHARE = 0.8;

export const quadrant = (ratio, momentum) =>
  ratio >= 100 ? (momentum >= 100 ? "Leading" : "Weakening") : momentum >= 100 ? "Improving" : "Lagging";

/** 0–100 across the keys that have a value. Ties share their average rank; a lone value is 50. */
export function percentileRanks(values) {
  const present = [...values].flatMap(([k, v]) => (v === null ? [] : [[k, v]]));
  return new Map(
    [...values].map(([k, v]) => {
      if (v === null) return [k, null];
      if (present.length === 1) return [k, 50];
      const below = present.filter(([, x]) => x < v).length;
      const ties = present.filter(([, x]) => x === v).length;
      return [k, ((below + (ties - 1) / 2) / (present.length - 1)) * 100];
    }),
  );
}

/** Weighted mean, or null when any part is missing. */
export function weighted(parts) {
  let sum = 0;
  let total = 0;
  for (const [v, w] of parts) {
    if (v === null) return null;
    sum += v * w;
    total += w;
  }
  return total ? sum / total : null;
}

export function toLine(bars) {
  return { days: bars.map(barDay), close: bars.map((b) => b.close), volume: bars.map((b) => b.volume ?? 0) };
}

/** Completed weeks: last close, summed volume. A week counts once its Friday is on or before `final`. */
export function toWeekly(l, final) {
  const out = { days: [], close: [], volume: [] };
  let week = "";
  l.days.forEach((d, i) => {
    const friday = fridayOf(d);
    if (friday > final) return;
    if (friday !== week) {
      out.volume.push(0);
      week = friday;
      out.days.push(friday);
      out.close.push(0);
    }
    const n = out.days.length - 1;
    out.close[n] = l.close[i];
    out.volume[n] += l.volume[i];
  });
  return out;
}

/** Equal-weight basket on the benchmark's days. A day with under half of the members is flat. */
export function basket(members, days) {
  const maps = members.map((m) => new Map(m.days.map((d, i) => [d, m.close[i]])));
  let level = 100;
  return days.map((d, i) => {
    if (i > 0) {
      const moves = maps.flatMap((m) => {
        const a = m.get(days[i - 1]);
        const b = m.get(d);
        return a && b ? [b / a - 1] : [];
      });
      if (moves.length * 2 >= maps.length && moves.length) level *= 1 + moves.reduce((x, y) => x + y, 0) / moves.length;
    }
    return level;
  });
}

const ret = (xs, n, end = xs.length - 1) => (end >= n && xs[end - n] > 0 ? (xs[end] / xs[end - n] - 1) * 100 : null);
const avg = (xs, n, end = xs.length) => (end >= n ? xs.slice(end - n, end).reduce((a, b) => a + b, 0) / n : null);
const relVolume = (l, n) => {
  const base = avg(l.volume, n, l.volume.length - 1);
  const v = l.volume[l.volume.length - 1];
  return base && v > 0 ? v / base : null;
};
const minus = (a, b) => (a === null || b === null ? null : a - b);
const share = (flags) => (flags.length ? (flags.filter(Boolean).length / flags.length) * 100 : null);

function rankBy(rows) {
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  rows.forEach((r, i) => {
    r.rank = r.score === null ? null : i > 0 && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1;
  });
  return rows;
}

/** `stocks` and `nifty` hold finished daily candles; `sectorOf` gives each stock's sector. */
export function rotation(stocks, nifty, sectorOf, period) {
  const s = SETTINGS[period];
  const dailyBench = toLine(nifty);
  const final = dailyBench.days[dailyBench.days.length - 1];
  if (!final) return null;
  const prepare = (l) => (period === "weekly" ? toWeekly(l, final) : l);
  const bench = prepare(dailyBench);
  const day = bench.days[bench.days.length - 1];
  if (bench.days.length < Math.max(2 * s.ratio, s.momentum + 10)) return null;

  const groups = new Map();
  for (const [symbol, bars] of stocks) {
    const line = prepare(toLine(bars));
    if (line.days[line.days.length - 1] !== day) continue; // no price on the day: not counted
    const sector = sectorOf(symbol);
    groups.set(sector, [...(groups.get(sector) ?? []), { symbol, line }]);
  }
  const usable = [...groups].filter(
    ([sector, m]) => sector !== "Other" && sector !== "Index" && m.length >= MIN_MEMBERS,
  );
  const benchReturns = s.returns.map((n) => ret(bench.close, n));

  const built = usable.map(([sector, members]) => {
    const line = basket(
      members.map((m) => m.line),
      bench.days,
    );
    const rs = line.map((x, i) => (100 * x) / bench.close[i]);
    const slow = emaFromFirst(rs, s.ratio);
    const ratio = rs.map((x, i) => (100 * x) / slow[i]);
    const signal = emaFromFirst(ratio, s.momentum);
    const momentum = ratio.map((x, i) => (100 * x) / signal[i]);
    const returns = s.returns.map((n) => ret(line, n));
    const above = s.averages.map((n) =>
      members.flatMap((m) => {
        const a = avg(m.line.close, n);
        return a === null ? [] : [m.line.close[m.line.close.length - 1] > a];
      }),
    );
    const vols = members.flatMap((m) => {
      const v = relVolume(m.line, s.volume);
      return v === null ? [] : [v > 1];
    });
    const end = bench.days.length;
    const row = {
      sector,
      members: members.length,
      ratio: ratio[end - 1],
      momentum: momentum[end - 1],
      quadrant: quadrant(ratio[end - 1], momentum[end - 1]),
      trail: bench.days
        .slice(-TRAIL)
        .map((d, k, t) => ({ day: d, ratio: ratio[end - t.length + k], momentum: momentum[end - t.length + k] })),
      returns,
      relative: returns.map((r, i) => minus(r, benchReturns[i])),
      breadth: above.map(share),
      score: null,
      rank: null,
      partial: above[0].length < MIN_VALID_SHARE * members.length,
    };
    return { row, volume: share(vols), members };
  });

  const pct = (pick) => percentileRanks(new Map(built.map((b) => [b.row.sector, pick(b)])));
  const pr = pct((b) => b.row.ratio);
  const pm = pct((b) => b.row.momentum);
  const pv = pct((b) => b.volume);
  const perf = [0, 1, 2, 3].map((i) => pct((b) => b.row.relative[i]));
  for (const { row } of built) {
    const k = row.sector;
    const at = (m) => m.get(k) ?? null;
    row.score = weighted([
      [at(pr), 0.3],
      [at(pm), 0.25],
      [
        weighted([
          [row.breadth[0], 0.3],
          [row.breadth[1], 0.4],
          [row.breadth[2], 0.3],
        ]),
        0.2,
      ],
      [
        weighted([
          [at(perf[0]), 0.1],
          [at(perf[1]), 0.2],
          [at(perf[2]), 0.35],
          [at(perf[3]), 0.35],
        ]),
        0.15,
      ],
      [at(pv), 0.1],
    ]);
  }

  // Leaders: percentiles inside the sector, so a stock is compared with its own peers.
  const leaders = built.flatMap(({ row, members }) => {
    const blend = (m, q) =>
      weighted([
        [m, 0.4],
        [q, 0.6],
      ]);
    const raw = members.map(({ symbol, line }) => {
      const returns = s.returns.map((n) => ret(line.close, n));
      const [, mid, long] = s.averages.map((n) => avg(line.close, n));
      const price = line.close[line.close.length - 1];
      return {
        symbol,
        price,
        returns,
        vsSector: blend(minus(returns[1], row.returns[1]), minus(returns[2], row.returns[2])),
        vsNifty: blend(minus(returns[1], benchReturns[1]), minus(returns[2], benchReturns[2])),
        // Without the long average the trend is the price against the medium one only.
        trend:
          mid === null
            ? null
            : long === null
              ? (price / mid - 1) * 100
              : ((price / mid - 1) * 100 + (mid / long - 1) * 100) / 2,
        momentum: weighted([
          [returns[0], 0.5],
          [returns[1], 0.5],
        ]),
        relVolume: relVolume(line, s.volume),
      };
    });
    const ok = raw.filter(
      (x) =>
        x.vsSector !== null && x.vsNifty !== null && x.trend !== null && x.momentum !== null && x.relVolume !== null,
    );
    const p = (key) => percentileRanks(new Map(ok.map((x) => [x.symbol, x[key]])));
    const [a, b, c, d, e] = [p("vsSector"), p("vsNifty"), p("trend"), p("relVolume"), p("momentum")];
    return rankBy(
      raw.map((x) => ({
        symbol: x.symbol,
        sector: row.sector,
        price: x.price,
        returns: x.returns,
        vsSector: x.vsSector,
        vsNifty: x.vsNifty,
        relVolume: x.relVolume,
        rank: null,
        score: weighted([
          [a.get(x.symbol) ?? null, 0.3],
          [b.get(x.symbol) ?? null, 0.2],
          [c.get(x.symbol) ?? null, 0.2],
          [d.get(x.symbol) ?? null, 0.15],
          [e.get(x.symbol) ?? null, 0.15],
        ]),
      })),
    );
  });

  return { day, sectors: rankBy(built.map((b) => b.row)), leaders };
}

const CORPORATE_GAP = 0.3;

/**
 * Yahoo adjusts for splits but not for demergers and some bonus issues, which then look like a crash. An
 * overnight gap over 30% is taken as one of those and the earlier prices are scaled to match. Returns the
 * changed symbols, because a real shock of that size would be adjusted away too and pages must say so.
 */
export function adjustGaps(series) {
  const adjusted = [];
  const out = new Map();
  for (const [symbol, bars] of series) {
    let factor = 1;
    const scaled = new Array(bars.length);
    for (let i = bars.length - 1; i >= 0; i--) {
      const b = bars[i];
      scaled[i] =
        factor === 1
          ? b
          : {
              ...b,
              open: b.open * factor,
              high: b.high * factor,
              low: b.low * factor,
              close: b.close * factor,
              volume: (b.volume ?? 0) / factor,
            };
      const gap = i > 0 ? b.open / bars[i - 1].close : 1;
      if (Math.abs(gap - 1) > CORPORATE_GAP) factor *= gap;
    }
    if (factor !== 1) adjusted.push(symbol);
    out.set(symbol, scaled);
  }
  return { series: out, adjusted };
}

const ALIGNMENTS = {
  "Leading/Leading": "strong alignment",
  "Leading/Improving": "possible continuation after a short-term reset",
  "Improving/Leading": "emerging, with short-term confirmation",
  "Leading/Weakening": "watch for loss of momentum",
  "Lagging/Leading": "short-term recovery, caution",
  "Lagging/Lagging": "weak alignment",
};
const SCORE_LEVELS = [70, 30];

/**
 * What changed in the last session: quadrant moves, scores crossing 70 or 30, and new weekly/daily
 * alignments. Weekly changes appear on the day that completes a week. Null without enough history.
 */
export function rotationChanges(stocks, nifty, sectorOf) {
  const day = nifty.length ? barDay(nifty[nifty.length - 1]) : null;
  if (!day) return null;
  const upTo = (bars) => bars.filter((b) => barDay(b) < day);
  const earlier = new Map([...stocks].map(([s, bars]) => [s, upTo(bars)]));
  const now = {};
  const was = {};
  for (const p of ["daily", "weekly"]) {
    now[p] = rotation(stocks, nifty, sectorOf, p);
    was[p] = rotation(earlier, upTo(nifty), sectorOf, p);
  }
  if (!now.daily || !was.daily) return null;
  const find = (r, sector) => r?.sectors.find((x) => x.sector === sector) ?? null;
  const label = (sector, r) =>
    ALIGNMENTS[`${find(r.weekly, sector)?.quadrant}/${find(r.daily, sector)?.quadrant}`] ?? null;
  const changes = [];
  for (const p of ["daily", "weekly"]) {
    for (const row of now[p]?.sectors ?? []) {
      const old = find(was[p], row.sector);
      if (!old) continue;
      if (old.quadrant !== row.quadrant) changes.push(`${row.sector}: ${old.quadrant} to ${row.quadrant} (${p})`);
      if (old.score === null || row.score === null) continue;
      for (const level of SCORE_LEVELS) {
        if (old.score < level !== row.score < level)
          changes.push(
            `${row.sector}: score ${row.score < level ? "below" : "above"} ${level}, now ${Math.round(row.score)} (${p})`,
          );
      }
    }
  }
  for (const { sector } of now.daily.sectors) {
    const a = label(sector, now);
    if (a && a !== label(sector, was))
      changes.push(
        `${sector}: weekly ${find(now.weekly, sector).quadrant}, daily ${find(now.daily, sector).quadrant}, ${a}`,
      );
  }
  return {
    day,
    changes,
    sectors: now.daily.sectors.map(({ sector, quadrant: q, score }) => ({ sector, quadrant: q, score })),
  };
}
