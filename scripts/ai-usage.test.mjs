import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodeProjectDir, parseJsonl, renderUsageBlock, summarizeSession, updateReadme } from './ai-usage.mjs';

const at = (minutes) => new Date(Date.UTC(2026, 0, 1, 12, minutes)).toISOString();

const assistant = (id, minutes, usage, content = []) => ({
  type: 'assistant',
  sessionId: 's1',
  timestamp: at(minutes),
  message: { id, usage, content },
});

const usage = (input, output, cacheRead = 0, cacheWrite = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: cacheRead,
  cache_creation_input_tokens: cacheWrite,
});

const toolUse = (id, name) => ({ type: 'tool_use', id, name });

describe('summarizeSession', () => {
  it('counts a streamed message once', () => {
    const lines = [assistant('m1', 0, usage(10, 5, 100, 20)), assistant('m1', 0, usage(10, 5, 100, 20))];
    const s = summarizeSession(lines);
    expect(s.requests).toBe(1);
    expect(s.tokens.main).toEqual({ input: 10, output: 5, cacheRead: 100, cacheWrite: 20 });
  });

  it('folds MCP tools into one bucket so connected services stay private', () => {
    const lines = [assistant('m1', 0, usage(1, 1), [toolUse('t1', 'mcp__crm__lookup'), toolUse('t2', 'mcp__mail__send')])];
    expect(summarizeSession(lines).toolCalls).toEqual({ MCP: 2 });
  });

  it('counts tool calls by name, once per tool_use id, sorted', () => {
    const lines = [
      assistant('m1', 0, usage(1, 1), [toolUse('t1', 'Read'), toolUse('t2', 'Bash')]),
      assistant('m1', 0, usage(1, 1), [toolUse('t1', 'Read')]),
      assistant('m2', 1, usage(1, 1), [toolUse('t3', 'Read')]),
    ];
    const { toolCalls } = summarizeSession(lines);
    expect(toolCalls).toEqual({ Bash: 1, Read: 2 });
    expect(Object.keys(toolCalls)).toEqual(['Bash', 'Read']);
  });

  it('counts only genuine typed prompts', () => {
    const user = (extra) => ({ type: 'user', sessionId: 's1', timestamp: at(0), ...extra });
    const lines = [
      user({ message: { content: 'typed' } }),
      user({ message: { content: [{ type: 'text', text: 'typed too' }] } }),
      user({ message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }] } }),
      user({ isMeta: true, message: { content: 'synthetic' } }),
      user({ origin: { kind: 'peer' }, message: { content: 'from another agent' } }),
    ];
    expect(summarizeSession(lines).prompts).toBe(2);
  });

  it('sums gaps between events, ignoring gaps over five minutes', () => {
    const lines = [assistant('m1', 0, usage(1, 1)), assistant('m2', 3, usage(1, 1)), assistant('m3', 20, usage(1, 1))];
    const sub = [[assistant('a1', 21, usage(1, 1))]];
    const s = summarizeSession(lines, sub);
    expect(s.wallMinutes).toBe(21);
    expect(s.activeMinutes).toBe(4);
  });

  it('keeps subagent tokens separate from the main session', () => {
    const lines = [assistant('m1', 0, usage(10, 10))];
    const sub = [[assistant('a1', 1, usage(1, 2, 3, 4))], [assistant('a2', 2, usage(5, 5))]];
    const s = summarizeSession(lines, sub);
    expect(s.tokens.main.input).toBe(10);
    expect(s.tokens.subagents).toEqual({ input: 6, output: 7, cacheRead: 3, cacheWrite: 4 });
    expect(s.subagents).toBe(2);
    expect(s.requests).toBe(3);
  });

  it('uses the last cost-state, or null when absent', () => {
    const cost = (usd, added) => ({ type: 'cost-state', totalCostUSD: usd, totalLinesAdded: added, totalLinesRemoved: 1 });
    const s = summarizeSession([assistant('m1', 0, usage(1, 1)), cost(1.234, 5), cost(2.346, 9)]);
    expect(s.costUSD).toBe(2.35);
    expect(s.linesAdded).toBe(9);
    expect(summarizeSession([assistant('m1', 0, usage(1, 1))]).costUSD).toBeNull();
  });

  it('writes no model names, prompt text or paths', () => {
    const lines = [
      { type: 'user', sessionId: 's1', cwd: '/home/me/project', timestamp: at(0), message: { content: 'secret prompt' } },
      { ...assistant('m1', 1, usage(1, 1), [{ type: 'text', text: 'secret answer' }]), message: { id: 'm1', model: 'claude-x-1', usage: usage(1, 1), content: [{ type: 'text', text: 'secret answer' }] } },
      { type: 'cost-state', totalCostUSD: 1, modelUsage: { 'claude-x-1': { costUSD: 1 } } },
    ];
    const json = JSON.stringify(summarizeSession(lines));
    for (const forbidden of ['claude-x-1', 'secret', '/home/me', 'modelUsage']) expect(json).not.toContain(forbidden);
  });
});

describe('cost estimate', () => {
  const rates = { input: 1, output: 2, cacheWrite5m: 3, cacheWrite1h: 4, cacheRead: 0.5 };
  const pricing = {
    asOf: '2026-01-01',
    fastMultiplier: 2,
    models: {
      'model-a': rates,
      'model-b': { ...rates, longPrompt: { above: 1000, input: 10, output: 20, cacheWrite5m: 30, cacheWrite1h: 40, cacheRead: 5 } },
    },
  };
  const priced = (id, model, usageFields) => ({
    ...assistant(id, 0, usageFields),
    message: { id, model, usage: usageFields, content: [] },
  });
  const cost = (lines, table = pricing) => summarizeSession(lines, [], table);
  // 1M tokens of each class costs exactly its price, so numbers below read as dollars.
  const M = 1e6;

  it('prices all four token classes', () => {
    const s = cost([priced('m1', 'model-a', usage(M, M, M, M))]);
    expect(s.costUSD).toBe(1 + 2 + 0.5 + 3);
    expect(s.costSource).toBe('tokens');
    expect(s.pricingAsOf).toBe('2026-01-01');
    expect(s.unpricedRequests).toBe(0);
  });

  it('prices 5m and 1h cache writes separately', () => {
    const split = { ...usage(0, 0, 0, 2 * M), cache_creation: { ephemeral_5m_input_tokens: M, ephemeral_1h_input_tokens: M } };
    expect(cost([priced('m1', 'model-a', split)]).costUSD).toBe(3 + 4);
  });

  it('treats cache writes as 5m when the split is missing', () => {
    expect(cost([priced('m1', 'model-a', usage(0, 0, 0, 2 * M))]).costUSD).toBe(6);
  });

  it('switches to the long-prompt tier above the threshold', () => {
    const at = cost([priced('m1', 'model-b', usage(1000, 0))]);
    const over = cost([priced('m1', 'model-b', usage(500, 0, 400, 101))]);
    expect(at.costUSD).toBe(0);
    expect(over.costUSD).toBe(0.01);
    expect(cost([priced('m1', 'model-b', usage(M, 0))]).costUSD).toBe(10);
  });

  it('multiplies fast messages', () => {
    const fast = { ...usage(M, 0), speed: 'fast' };
    expect(cost([priced('m1', 'model-a', fast)]).costUSD).toBe(2);
  });

  it('counts requests with unknown models and keeps pricing the rest', () => {
    const s = cost([priced('m1', 'model-a', usage(M, 0)), priced('m2', 'model-z', usage(M, 0)), priced('m3', 'model-z', usage(0, 0))]);
    expect(s.costUSD).toBe(1);
    expect(s.costSource).toBe('tokens');
    expect(s.unpricedRequests).toBe(1);
  });

  it('counts requests with incomplete prices as unpriced', () => {
    const table = { ...pricing, fastMultiplier: undefined, models: { ...pricing.models, 'model-c': { input: 1 } } };
    const fast = { ...usage(M, 0), speed: 'fast' };
    const s = cost([priced('m1', 'model-a', usage(M, 0)), priced('m2', 'model-c', usage(M, M)), priced('m3', 'model-a', fast)], table);
    expect(s).toMatchObject({ costUSD: 1, unpricedRequests: 2 });
  });

  it('falls back to the checkpoint without a price table', () => {
    const lines = [priced('m1', 'model-a', usage(M, 0)), { type: 'cost-state', totalCostUSD: 3.456 }];
    const s = cost(lines, null);
    expect(s).toMatchObject({ costUSD: 3.46, costSource: 'checkpoint', pricingAsOf: null, unpricedRequests: 0 });
    expect(cost([priced('m1', 'model-a', usage(M, 0))], null)).toMatchObject({ costUSD: null, costSource: null });
  });

  it('does not double-count a streamed message', () => {
    const line = priced('m1', 'model-a', usage(M, 0));
    expect(cost([line, line]).costUSD).toBe(1);
    expect(summarizeSession([line], [[line]], pricing).costUSD).toBe(1);
  });

  it('leaks no model ids into the entry', () => {
    const json = JSON.stringify(cost([priced('m1', 'model-a', usage(M, 0)), priced('m2', 'model-z', usage(1, 1))]));
    for (const id of ['model-a', 'model-b', 'model-z']) expect(json).not.toContain(id);
  });
});

const usageTotals = (n) => ({ input: n, output: n, cacheRead: n, cacheWrite: n });
const entry = (extra) => ({
  activeMinutes: 30,
  tokens: { main: usageTotals(1000), subagents: usageTotals(500) },
  costUSD: 1.5,
  unpricedRequests: 0,
  ...extra,
});
const row = (entries) => renderUsageBlock(entries).split('\n')[2];

describe('renderUsageBlock', () => {
  it('totals every session', () => {
    expect(row([entry(), entry({ activeMinutes: 60, costUSD: 43.49 })])).toBe('| 2 | 1.5 h | 12K | $44.99 |');
    expect(row([entry()])).toBe('| 1 | 30 min | 6K | $1.50 |');
  });

  it('footnotes unpriced requests and accepts entries without the count', () => {
    const block = renderUsageBlock([entry({ unpricedRequests: 1234 }), entry({ unpricedRequests: undefined })]);
    expect(block).toContain('| $3.00\\* |');
    expect(block).toContain('\n\n\\* Excludes requests with no known price (1,234).');
    expect(renderUsageBlock([entry()])).not.toContain('*');
  });

  it('shows n/a when no session has a known cost', () => {
    expect(row([entry({ costUSD: null }), entry({ costUSD: undefined }), entry({ costUSD: 0, unpricedRequests: 2 })])).toContain('| n/a\\* |');
  });
});

describe('updateReadme', () => {
  let dir, readme, ledger;
  const before = '# Title\n\nMention of `<!-- ai-usage:start -->`.\n\n';
  const markers = '<!-- ai-usage:start -->\nstale\n<!-- ai-usage:end -->';
  const after = '\n\nAfter.\n';
  const update = (text) => {
    writeFileSync(readme, text);
    updateReadme(readme, ledger);
    return readFileSync(readme, 'utf8');
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ai-usage-'));
    readme = join(dir, 'README.md');
    ledger = join(dir, 'sessions');
    mkdirSync(ledger);
    writeFileSync(join(ledger, 'a.json'), JSON.stringify(entry({ costUSD: 44.99 })));
    writeFileSync(join(ledger, 'broken.json'), '<<<<<<< HEAD');
    writeFileSync(join(ledger, 'misshapen.json'), JSON.stringify(entry({ tokens: { main: { input: 'x' }, subagents: {} } })));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('replaces only the marked block, keeping dollar amounts intact and skipping bad ledger files', () => {
    const block = renderUsageBlock([entry({ costUSD: 44.99 })]);
    expect(block).toContain('$44.99');
    expect(update(before + markers + after)).toBe(`${before}<!-- ai-usage:start -->\n${block}\n<!-- ai-usage:end -->${after}`);
  });

  it('preserves CRLF line endings', () => {
    const text = update((before + markers + after).replaceAll('\n', '\r\n'));
    expect(text).toContain('| 1 |');
    expect(text.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('writes only when the content changes', () => {
    update(before + markers + after);
    expect(updateReadme(readme, ledger)).toBe(false);
  });

  it('ignores a marker that shares its line with prose', () => {
    const prose = '<!-- ai-usage:start --> opens the block.\nKeep.\n';
    expect(update(prose + markers)).toContain(prose);
  });

  it('does nothing without a README or markers', () => {
    expect(updateReadme(readme, ledger)).toBe(false);
    expect(update(before)).toBe(before);
  });
});

describe('helpers', () => {
  it('encodes project dirs like Claude Code', () => {
    expect(encodeProjectDir('/home/user/PortfolioProject')).toBe('-home-user-PortfolioProject');
    expect(encodeProjectDir('C:\\Users\\x\\Portfolio')).toBe('C--Users-x-Portfolio');
  });

  it('skips malformed jsonl lines', () => {
    expect(parseJsonl('{"a":1}\nnot json\n\n{"b":2}')).toEqual([{ a: 1 }, { b: 2 }]);
  });
});
