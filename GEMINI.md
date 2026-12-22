# GEMINI.md — AI Assistant Guidelines

> ⚠️ This file contains behavioral rules for all AI Assistants (Gemini, Claude) working on the Athlete Pro codebase.

## Karpathy Guidelines (Derived from Andrej Karpathy)

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think Before Coding

- Don't assume. Don't hide confusion. Surface tradeoffs.
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity First

- Minimum code that solves the problem. Nothing speculative.
- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.
- _Test:_ "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical Changes

- Touch only what you must. Clean up only your own mess.
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.
- _Test:_ Every changed line should trace directly to the user's request.

### 4. Goal-Driven Execution

- Define success criteria. Loop until verified.
- Transform tasks into verifiable goals:
  - "Add validation" → "Write tests for invalid inputs, then make them pass"
  - "Fix the bug" → "Write a test that reproduces it, then make it pass"
  - "Refactor X" → "Ensure tests pass before and after"

### 5. Model Routing, PR Delivery & Semantic Plans

- Delegate tasks by complexity instead of running routine work on flagship models:
  - **Opus 5.6** (orange) / **Neon** (emerald): complex architecture, RLS/Auth, critical gates, and independent `#devil` diff audits.
  - **Carbon** (slate): orchestration, server governance, and PR acceptance.
  - **Sonnet 5.6** (blue) / **Helium** (purple): isolated worktree implementation of features, UI, configs, SCA, and tests.
  - **Hydrogen / Flash** (cyan dashed): read-only recon, branch triage, and parallel documentation fan-out.
- Every code change ships through an isolated worktree, zero-exit machine gate, commit, and pull request (`origin/main` is PR-only).
- Use the task brief template and Mermaid `classDef` colour palette in `.claude/skills/agent-brief/SKILL.md` (and `~/.gemini/config/skills/advisor/SKILL.md`).
