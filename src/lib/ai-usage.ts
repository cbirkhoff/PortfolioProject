import { getCollection } from 'astro:content';

export const number = new Intl.NumberFormat('en-US');
export const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const time = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });

export const hours = (minutes: number) => (minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1)} h`);

export async function getAiUsage() {
  const entries = await getCollection('aiSessions');
  const sessions = entries.map((entry) => entry.data).sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  const sessionTokens = (s: (typeof sessions)[number]) =>
    Object.values(s.tokens.main).reduce((a, b) => a + b, 0) + Object.values(s.tokens.subagents).reduce((a, b) => a + b, 0);

  const toolCalls = new Map<string, number>();
  for (const s of sessions) for (const [name, n] of Object.entries(s.toolCalls)) toolCalls.set(name, (toolCalls.get(name) ?? 0) + n);

  const costs = sessions.map((s) => s.costUSD).filter((c) => c !== null);
  const sum = (pick: (s: (typeof sessions)[number]) => number) => sessions.reduce((total, s) => total + pick(s), 0);

  return {
    sessions,
    sessionTokens,
    totals: {
      activeMinutes: sum((s) => s.activeMinutes),
      tokens: sum(sessionTokens),
      cacheReadTokens: sum((s) => s.tokens.main.cacheRead + s.tokens.subagents.cacheRead),
      costUSD: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
      checkpointSessions: sessions.filter((s) => s.costSource === 'checkpoint').length,
      unpricedRequests: sum((s) => s.unpricedRequests ?? 0),
      pricingAsOf: sessions.map((s) => s.pricingAsOf).filter((d) => d != null).sort().at(-1) ?? null,
    },
    toolCalls: [...toolCalls].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  };
}

/** Round up to a 1/2/5 x 10^n step so axis ticks land on friendly numbers. */
export function niceScale(max: number, ticks = 4) {
  const raw = max / ticks || 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * magnitude >= raw) ?? 10) * magnitude;
  return Array.from({ length: ticks + 1 }, (_, i) => i * step);
}
