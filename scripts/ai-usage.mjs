#!/usr/bin/env node
// Summarizes Claude Code transcripts into one JSON file per session (ai-usage/sessions)
// and keeps the totals table in README.md current.
// Only counts and timings are written: no prompts, responses, paths or model names.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ACTIVE_GAP_MS = 5 * 60 * 1000;
const SCHEMA = 2;

const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits;
const emptyTokens = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

export const parseJsonl = (text) =>
  text.split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });

/** A genuine typed prompt: not meta, not a peer/synthetic message, not a tool result. */
function isPrompt(line) {
  if (line.type !== 'user' || line.isMeta || line.isSidechain) return false;
  if (line.origin?.kind && line.origin.kind !== 'human') return false;
  const content = line.message?.content;
  if (typeof content === 'string') return content.trim() !== '';
  if (!Array.isArray(content)) return false;
  return content.length > 0 && !content.some((item) => item.type === 'tool_result');
}

/** USD for one message at list prices (per million tokens), or null when its model has no price. */
function messageCost(message, pricing) {
  const { usage, model } = message;
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  if (input + output + cacheRead + cacheWrite === 0) return 0;

  const price = Object.hasOwn(pricing.models, model) ? pricing.models[model] : null;
  if (!price) return null;
  const rates = price.longPrompt && input + cacheRead + cacheWrite > price.longPrompt.above ? price.longPrompt : price;

  const split = usage.cache_creation;
  const hasSplit = split && (split.ephemeral_5m_input_tokens != null || split.ephemeral_1h_input_tokens != null);
  const write5m = hasSplit ? (split.ephemeral_5m_input_tokens ?? 0) : cacheWrite;
  const write1h = hasSplit ? (split.ephemeral_1h_input_tokens ?? 0) : 0;

  const usd =
    (input * rates.input + output * rates.output + cacheRead * rates.cacheRead + write5m * rates.cacheWrite5m + write1h * rates.cacheWrite1h) / 1e6;
  const total = usage.speed === 'fast' ? usd * pricing.fastMultiplier : usd;
  // A rate missing from the table makes this NaN; count the request as unpriced rather than void the session.
  return Number.isFinite(total) ? total : null;
}

/** Adds each assistant message's usage once (streamed blocks repeat the message id). */
function addUsage(lines, tokens, seenMessages, seenTools, toolCalls, estimate, pricing) {
  for (const line of lines) {
    if (line.type !== 'assistant' || !line.message) continue;
    const { id, usage, content } = line.message;
    if (id && !seenMessages.has(id) && usage) {
      seenMessages.add(id);
      tokens.input += usage.input_tokens ?? 0;
      tokens.output += usage.output_tokens ?? 0;
      tokens.cacheRead += usage.cache_read_input_tokens ?? 0;
      tokens.cacheWrite += usage.cache_creation_input_tokens ?? 0;
      if (pricing) {
        const usd = messageCost(line.message, pricing);
        if (usd === null) estimate.unpriced++;
        else estimate.usd += usd;
      }
    }
    for (const item of Array.isArray(content) ? content : []) {
      if (item.type !== 'tool_use' || seenTools.has(item.id)) continue;
      seenTools.add(item.id);
      const name = item.name.startsWith('mcp__') ? 'MCP' : item.name;
      toolCalls[name] = (toolCalls[name] ?? 0) + 1;
    }
  }
}

function activeMs(timestamps) {
  const sorted = [...timestamps].sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap <= ACTIVE_GAP_MS) total += gap;
  }
  return total;
}

/** Pure: turns a session's transcript lines into its ledger entry. `pricing` is the price table, if any. */
export function summarizeSession(mainLines, subagentLines = [], pricing = null) {
  const all = [...mainLines, ...subagentLines.flat()];
  const seenMessages = new Set();
  const seenTools = new Set();
  const toolCalls = {};
  const main = emptyTokens();
  const subagents = emptyTokens();
  const estimate = { usd: 0, unpriced: 0 };
  addUsage(mainLines, main, seenMessages, seenTools, toolCalls, estimate, pricing);
  for (const lines of subagentLines) addUsage(lines, subagents, seenMessages, seenTools, toolCalls, estimate, pricing);

  const times = all.map((l) => Date.parse(l.timestamp)).filter(Number.isFinite);
  const cost = mainLines.findLast((l) => l.type === 'cost-state');
  const sessionId = mainLines.find((l) => l.sessionId)?.sessionId ?? null;
  const unique = (key) => [...new Set(mainLines.map((l) => l[key]).filter(Boolean))];
  const checkpointCost = typeof cost?.totalCostUSD === 'number' ? round(cost.totalCostUSD, 2) : null;
  const start = Math.min(...times);
  const end = Math.max(...times);

  return {
    schema: SCHEMA,
    sessionId,
    startedAt: times.length ? new Date(start).toISOString() : null,
    endedAt: times.length ? new Date(end).toISOString() : null,
    wallMinutes: times.length ? round((end - start) / 60000, 1) : 0,
    activeMinutes: round(activeMs(times) / 60000, 1),
    entrypoint: unique('entrypoint')[0] ?? null,
    claudeCodeVersion: unique('version').at(-1) ?? null,
    branches: unique('gitBranch').sort(),
    prompts: mainLines.filter(isPrompt).length,
    requests: seenMessages.size,
    tokens: { main, subagents },
    subagents: subagentLines.length,
    toolCalls: Object.fromEntries(Object.entries(toolCalls).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    costUSD: pricing ? round(estimate.usd, 2) : checkpointCost,
    costSource: pricing ? 'tokens' : checkpointCost === null ? null : 'checkpoint',
    pricingAsOf: pricing?.asOf ?? null,
    unpricedRequests: estimate.unpriced,
    linesAdded: cost?.totalLinesAdded ?? null,
    linesRemoved: cost?.totalLinesRemoved ?? null,
  };
}

export const encodeProjectDir = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-');

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');

/** The price table lives outside the repository so model names never reach it. Null when absent or unreadable. */
export function loadPricing() {
  const file = process.env.AI_USAGE_PRICING || join(claudeDir(), 'ai-usage', 'pricing.json');
  try {
    const pricing = JSON.parse(readFileSync(file, 'utf8'));
    return pricing?.models && typeof pricing.models === 'object' ? pricing : null;
  } catch {
    return null;
  }
}

const isInside = (child, parent) => {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

const readLines = (file) => parseJsonl(readFileSync(file, 'utf8'));

function subagentTranscripts(transcript) {
  const dir = join(dirname(transcript), basename(transcript, '.jsonl'), 'subagents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort()
    .map((f) => readLines(join(dir, f)));
}

/** Writes the session's ledger file unless unchanged. Returns true when it wrote. */
export function updateSession(transcript, projectDir, outDir, pricing = null) {
  const mainLines = readLines(transcript);
  const cwd = mainLines.find((l) => l.cwd)?.cwd;
  if (!cwd || !isInside(cwd, projectDir)) return false;
  const summary = summarizeSession(mainLines, subagentTranscripts(transcript), pricing);
  // The ledger schema needs both; a transcript without them has nothing worth recording.
  if (!summary.sessionId || !summary.startedAt) return false;
  const file = join(outDir, `${summary.sessionId}.json`);
  const json = JSON.stringify(summary, null, 2) + '\n';
  if (existsSync(file) && readFileSync(file, 'utf8') === json) return false;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, json);
  return true;
}

/** Every session transcript belonging to the project, including its worktrees. */
export function projectTranscripts(projectDir) {
  const root = join(claudeDir(), 'projects');
  if (!existsSync(root)) return [];
  const prefix = encodeProjectDir(resolve(projectDir));
  return readdirSync(root)
    .filter((d) => d === prefix || d.startsWith(`${prefix}-`))
    .flatMap((d) =>
      readdirSync(join(root, d))
        .filter((f) => f.endsWith('.jsonl'))
        .map((f) => join(root, d, f)),
    );
}

// Same formats as src/lib/ai-usage.ts, repeated so this script stays dependency-free.
const number = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const hours = (minutes) => (minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1)} h`);

const tokenCounts = ({ tokens }) => [...Object.values(tokens.main), ...Object.values(tokens.subagents)];

/** Pure: the README totals table for a list of ledger entries. */
export function renderUsageBlock(entries) {
  const sum = (pick) => entries.reduce((total, entry) => total + pick(entry), 0);
  const tokens = sum((e) => tokenCounts(e).reduce((a, b) => a + b, 0));
  const unpriced = sum((e) => e.unpricedRequests ?? 0);
  // A $0 session with unpriced requests has an unknown cost, not a free one.
  const costs = entries.filter((e) => Number.isFinite(e.costUSD) && !(e.costUSD === 0 && e.unpricedRequests > 0)).map((e) => e.costUSD);
  const cost = costs.length ? money.format(costs.reduce((a, b) => a + b, 0)) : 'n/a';
  const table = [
    '| Sessions | Active time | Tokens | Est. cost |',
    '| ---: | ---: | ---: | ---: |',
    `| ${entries.length} | ${hours(sum((e) => e.activeMinutes))} | ${compact.format(tokens)} | ${cost}${unpriced ? '\\*' : ''} |`,
  ];
  if (unpriced) table.push('', `\\* Excludes requests with no known price (${number.format(unpriced)}).`);
  return table.join('\n');
}

function readLedger(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      try {
        const entry = JSON.parse(readFileSync(join(dir, f), 'utf8'));
        const counts = [entry.activeMinutes, entry.unpricedRequests ?? 0, ...tokenCounts(entry)];
        return counts.every(Number.isFinite) ? [entry] : [];
      } catch {
        return [];
      }
    });
}

/** Rewrites the text between the README's usage markers, if it has them. Returns true when it wrote. */
export function updateReadme(readme, ledgerDir) {
  if (!existsSync(readme)) return false;
  const text = readFileSync(readme, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  // Anchored to line starts so that prose mentioning the markers is left alone.
  const next = text.replace(/^(<!-- ai-usage:start -->)$[\s\S]*?^(<!-- ai-usage:end -->)$/m, (_, start, end) =>
    [start, ...renderUsageBlock(readLedger(ledgerDir)).split('\n'), end].join(eol),
  );
  if (next === text) return false;
  writeFileSync(readme, next);
  return true;
}

const readStdin = () => {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
};

function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args[args.indexOf(name) + 1];
  const defaultDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const projectDir = resolve(args.includes('--project-dir') ? flag('--project-dir') : defaultDir);
  const outDir = join(defaultDir, 'ai-usage', 'sessions');
  const readme = join(defaultDir, 'README.md');
  const pricing = loadPricing();

  if (args.includes('--all')) {
    const files = projectTranscripts(projectDir);
    const written = files.filter((f) => updateSession(f, projectDir, outDir, pricing)).length;
    updateReadme(readme, outDir);
    console.log(`ai-usage: ${files.length} transcripts scanned, ${written} sessions written`);
    return;
  }

  if (process.stdin.isTTY) {
    console.error('Usage: node scripts/ai-usage.mjs --all [--project-dir <path>]  (or run as a Claude Code hook)');
    process.exitCode = 1;
    return;
  }
  try {
    const { transcript_path: transcript } = JSON.parse(readStdin() || '{}');
    if (transcript && existsSync(transcript)) updateSession(transcript, projectDir, outDir, pricing);
    updateReadme(readme, outDir);
  } catch (error) {
    console.error(`ai-usage: skipped (${error.message})`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
