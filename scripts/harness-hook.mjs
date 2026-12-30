#!/usr/bin/env node
// Hybrid Harness v1 (Claude + Gemini): live board snapshot, WIP/version-collision
// radar, and non-blocking lifecycle hooks (PreCompact, Stop) for .claude/settings.json.
// Pure read-only CLI: never mutates git state, never blocks on network inside hooks.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WIP_LIMIT = 2;

export const STAGE_PCT = Object.freeze({
  Queued: 0,
  Plan: 10,
  'Code+Unit': 40,
  Devil: 60,
  'Gate+Bump': 80,
  'PR+CI': 90,
  Done: 100,
});

// Anchored to parenthesized release tags like "(1.27.329)" so dependency titles
// ("ws 8.18.1", "bump helmet from 8.3.0 to 8.3.1") never trigger false clashes.
const RELEASE_VER_RE = /\((\d+\.\d+\.\d+)\)/;

/** True for automated dependabot PRs excluded from human/agent WIP slots. */
export function isDependabot(pr) {
  return String(pr?.headRefName || '').startsWith('dependabot/');
}

/** Extract parenthesized release version from PR title (e.g. "(1.27.329)") or null. */
export function extractPrVersion(title) {
  const m = String(title || '').match(RELEASE_VER_RE);
  return m ? m[1] : null;
}

/** Summarize statusCheckRollup into a compact string like "pass=10" or "pass=6 pend=4". */
export function summarizeChecks(rollup) {
  if (!Array.isArray(rollup) || rollup.length === 0) return '-';
  let pass = 0;
  let fail = 0;
  let pend = 0;
  for (const c of rollup) {
    const state = String(c?.conclusion || c?.state || c?.status || '').toUpperCase();
    if (state === 'SUCCESS' || state === 'NEUTRAL' || state === 'SKIPPED') pass++;
    else if (
      state === 'FAILURE' ||
      state === 'ERROR' ||
      state === 'TIMED_OUT' ||
      state === 'CANCELLED'
    ) {
      fail++;
    } else {
      pend++;
    }
  }
  const parts = [];
  if (pass) parts.push(`pass=${pass}`);
  if (pend) parts.push(`pend=${pend}`);
  if (fail) parts.push(`fail=${fail}`);
  return parts.join(' ') || '-';
}

/**
 * Judge open PRs against WIP limit and concurrent product version-bump collisions.
 * @param {Array<{number:number, title?:string, headRefName?:string, files?:Array<{path:string}>}>} prs
 * @param {number} [wipLimit]
 */
export function judgeWip(prs, wipLimit = WIP_LIMIT) {
  const active = (Array.isArray(prs) ? prs : []).filter((p) => !isDependabot(p));
  const versions = new Map();
  const productPrs = [];

  for (const pr of active) {
    const ver = extractPrVersion(pr.title);
    const touchesProduct =
      Array.isArray(pr.files) && pr.files.some((f) => /^(js|css)\//.test(String(f?.path || '')));
    if (ver || touchesProduct) productPrs.push(pr.number);
    if (ver) {
      const list = versions.get(ver) || [];
      list.push(pr.number);
      versions.set(ver, list);
    }
  }

  const warnings = [];
  if (active.length > wipLimit) {
    warnings.push(
      `WIP>${wipLimit}: ${active.length} active PRs open — merge/close before opening a new lane`
    );
  }
  if (productPrs.length > 1) {
    warnings.push(
      `VERSION_QUEUE: ${productPrs.length} product PRs open (#${productPrs.join(', #')}) — bump version/SW one PR at a time`
    );
  }
  const duplicateVersions = [];
  for (const [ver, nums] of versions.entries()) {
    if (nums.length > 1) {
      duplicateVersions.push({ version: ver, prs: nums });
      warnings.push(`VERSION_CLASH: ${ver} claimed by #${nums.join(' & #')}`);
    }
  }

  return {
    status: warnings.length === 0 ? 'ok' : 'warn',
    openCount: active.length,
    productCount: productPrs.length,
    duplicateVersions,
    warnings,
  };
}

function unquoteGitPath(p) {
  const s = p.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return s;
}

/** Parse `git -c core.quotepath=false status --porcelain` lines into clean paths. */
export function parsePorcelain(stdout) {
  return String(stdout || '')
    .split(/\r?\n/)
    .filter((line) => line.length >= 4)
    .map((line) => {
      const status = line.slice(0, 2);
      const rest = line.slice(3).trim();
      if ((status.includes('R') || status.includes('C')) && rest.includes(' -> ')) {
        const idx = rest.lastIndexOf(' -> ');
        return unquoteGitPath(rest.slice(idx + 4));
      }
      return unquoteGitPath(rest);
    });
}

/** Render compact Table-First status report for `node scripts/harness-hook.mjs board`. */
export function formatBoardTable({
  branch,
  baseSha,
  dirtyFiles,
  worktreeCount,
  prs,
  wip,
  ghError,
}) {
  const dirtyCount = Array.isArray(dirtyFiles) ? dirtyFiles.length : 0;
  const active = (Array.isArray(prs) ? prs : []).filter((p) => !isDependabot(p));
  const lines = [
    '| Branch | origin/main | Dirty | Worktrees | Active PRs | Gate |',
    '|---|---|---:|---:|---:|---|',
    `| \`${branch || '-'}\` | \`${baseSha || '-'}\` | ${dirtyCount} | ${worktreeCount ?? '-'} | ${active.length}/${WIP_LIMIT} | ${wip.status.toUpperCase()} |`,
  ];

  if (active.length > 0) {
    lines.push('', '| PR | Branch | Ver | Checks | Title |', '|---:|---|---|---|---|');
    for (const pr of active) {
      const ver = extractPrVersion(pr.title) || '-';
      const checks = summarizeChecks(pr.statusCheckRollup);
      const title = String(pr.title || '')
        .replace(/\|/g, '/')
        .slice(0, 64);
      lines.push(
        `| #${pr.number} | \`${pr.headRefName || '-'}\` | ${ver} | ${checks} | ${title} |`
      );
    }
  }

  if (ghError) lines.push('', `[WARN] gh offline/unavailable: ${ghError}`);
  for (const w of wip.warnings) lines.push(`[WARN] ${w}`);
  return lines.join('\n');
}

/** Compact local-only checkpoint emitted before context compaction (PreCompact hook). */
export function formatPreCompact({ branch, headSha, behindCount, dirtyFiles }) {
  const files = Array.isArray(dirtyFiles) ? dirtyFiles : [];
  const sample = files.slice(0, 5).join(', ') + (files.length > 5 ? ` (+${files.length - 5})` : '');
  return [
    '[Harness PreCompact Checkpoint]',
    '| Branch | HEAD | Behind main | Dirty | Sample |',
    '|---|---|---:|---:|---|',
    `| \`${branch || '-'}\` | \`${headSha || '-'}\` | ${behindCount ?? '-'} | ${files.length} | ${sample || 'clean'} |`,
    'Rule: update docs/handoff/BOARD.md; defer version/SW bump to stage 80% (PR entry).',
  ].join('\n');
}

/** One-line non-blocking reminder for Stop hook; silent when tree is clean. */
export function formatStopBadge({ branch, dirtyFiles }) {
  const files = Array.isArray(dirtyFiles) ? dirtyFiles : [];
  if (files.length === 0) return '';
  const sample = files.slice(0, 3).join(', ') + (files.length > 3 ? ` (+${files.length - 3})` : '');
  return `[Harness WIP] ${branch || 'HEAD'}: ${files.length} uncommitted (${sample}) — commit or checkpoint before /clear.`;
}

/** Build Claude Code hook JSON payload for PreCompact. */
export function buildPreCompactPayload(state) {
  const text = formatPreCompact(state);
  return {
    systemMessage: text,
    hookSpecificOutput: { hookEventName: 'PreCompact', additionalContext: text },
  };
}

/** Build Claude Code hook JSON payload for Stop, or null when tree is clean. */
export function buildStopPayload(state) {
  const msg = formatStopBadge(state);
  return msg ? { systemMessage: msg } : null;
}

/* ── Local read-only git / gh helpers ── */

function tryExec(bin, args, { cwd, timeout = 5000, keepLeading = false } = {}) {
  try {
    const out = execFileSync(bin, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
    });
    return keepLeading ? out.trimEnd() : out.trim();
  } catch {
    return null;
  }
}

function localGitState(cwd) {
  const branch = tryExec('git', ['branch', '--show-current'], { cwd }) || 'detached';
  const headSha = tryExec('git', ['rev-parse', '--short', 'HEAD'], { cwd }) || '-';
  const baseSha = tryExec('git', ['rev-parse', '--short', 'origin/main'], { cwd }) || '-';
  const behindRaw = tryExec('git', ['rev-list', '--count', 'HEAD..origin/main'], { cwd });
  const behindCount = behindRaw !== null ? Number(behindRaw) : null;
  const dirtyFiles = parsePorcelain(
    tryExec('git', ['-c', 'core.quotepath=false', 'status', '--porcelain'], {
      cwd,
      keepLeading: true,
    }) || ''
  );
  const wtRaw = tryExec('git', ['worktree', 'list', '--porcelain'], { cwd }) || '';
  const worktreeCount = wtRaw
    ? wtRaw.split(/\r?\n/).filter((l) => l.startsWith('worktree ')).length
    : null;
  return { branch, headSha, baseSha, behindCount, dirtyFiles, worktreeCount };
}

function fetchOpenPrs(cwd) {
  try {
    const raw = execFileSync(
      'gh',
      [
        'pr',
        'list',
        '--state',
        'open',
        '--limit',
        '20',
        '--json',
        'number,title,headRefName,statusCheckRollup,files',
      ],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 8000 }
    );
    return { prs: JSON.parse(raw || '[]'), ghError: null };
  } catch (err) {
    return {
      prs: [],
      ghError: err?.message ? String(err.message).split(/\r?\n/)[0] : 'gh error',
    };
  }
}

function readHookInput() {
  if (process.stdin.isTTY) return {};
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function main(cmd = process.argv[2] || 'board') {
  try {
    if (cmd === 'precompact' || cmd === 'stop') {
      const input = readHookInput();
      const cwd = typeof input?.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
      const state = localGitState(cwd);
      const payload =
        cmd === 'precompact' ? buildPreCompactPayload(state) : buildStopPayload(state);
      if (payload) process.stdout.write(JSON.stringify(payload));
      return;
    }
    if (cmd === 'board' || cmd === 'wip-check') {
      const cwd = process.cwd();
      const state = localGitState(cwd);
      const { prs, ghError } = fetchOpenPrs(cwd);
      const wip = judgeWip(prs);
      console.log(formatBoardTable({ ...state, prs, wip, ghError }));
      return;
    }
    console.error('Usage: node scripts/harness-hook.mjs <board|wip-check|precompact|stop>');
    process.exitCode = 1;
  } catch {
    // Hooks must never crash or trap an agent session.
    process.exitCode = 0;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = path.resolve(fileURLToPath(import.meta.url));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMainModule()) {
  main();
}
