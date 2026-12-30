# GEMINI.md — AI Assistant Guidelines

> ⚠️ This file contains behavioral rules for all AI Assistants (Gemini, Claude) working on the Athlete Pro codebase.

## Karpathy Guidelines (Derived from Andrej Karpathy)

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think Before Coding
*   Don't assume. Don't hide confusion. Surface tradeoffs.
*   State your assumptions explicitly. If uncertain, ask.
*   If multiple interpretations exist, present them - don't pick silently.
*   If a simpler approach exists, say so. Push back when warranted.
*   If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity First
*   Minimum code that solves the problem. Nothing speculative.
*   No features beyond what was asked.
*   No abstractions for single-use code.
*   No "flexibility" or "configurability" that wasn't requested.
*   No error handling for impossible scenarios.
*   If you write 200 lines and it could be 50, rewrite it.
*   *Test:* "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical Changes
*   Touch only what you must. Clean up only your own mess.
*   Don't "improve" adjacent code, comments, or formatting.
*   Don't refactor things that aren't broken.
*   Match existing style, even if you'd do it differently.
*   Remove imports/variables/functions that YOUR changes made unused.
*   Don't remove pre-existing dead code unless asked.
*   *Test:* Every changed line should trace directly to the user's request.

### 4. Goal-Driven Execution
*   Define success criteria. Loop until verified.
*   Transform tasks into verifiable goals:
    *   "Add validation" → "Write tests for invalid inputs, then make them pass"
    *   "Fix the bug" → "Write a test that reproduces it, then make it pass"
    *   "Refactor X" → "Ensure tests pass before and after"

### 5. Table-First & Harness (Claude + Gemini)
*   **Table-First:** present plans, statuses, audits, diffs, and checklists as compact Markdown tables. Keep prose outside tables ≤ 3 short lines unless explaining a root cause or asking a blocking question.
*   **Shared Board & WIP ≤ 2:** track active lanes (`ID · Owner · Stage · % · Lock`) in `docs/handoff/BOARD.md`; inspect live PRs/worktrees via `node scripts/harness-hook.mjs board`. Max 2 active lanes (1 Claude + 1 Gemini).
*   **Version Queue:** do not touch `js/version.js`, `package*.json`, `sw.js`, or `CHANGELOG.md` during coding (`40%`); bump only at stage `80%` (PR entry) when no other product PR is open.
*   **Done = 100%:** a card closes only after `premerge` (`exit 0`), rebase-merge, `git worktree remove`, and `git branch -D`.
