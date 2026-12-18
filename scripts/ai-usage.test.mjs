import { describe, expect, it } from 'vitest';
import { encodeProjectDir, parseJsonl, summarizeSession } from './ai-usage.mjs';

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

describe('helpers', () => {
  it('encodes project dirs like Claude Code', () => {
    expect(encodeProjectDir('/home/user/PortfolioProject')).toBe('-home-user-PortfolioProject');
    expect(encodeProjectDir('C:\\Users\\x\\Portfolio')).toBe('C--Users-x-Portfolio');
  });

  it('skips malformed jsonl lines', () => {
    expect(parseJsonl('{"a":1}\nnot json\n\n{"b":2}')).toEqual([{ a: 1 }, { b: 2 }]);
  });
});
