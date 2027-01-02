---
name: empirical-research
description: How to verify a claim in this repo before acting on it - reproduce, read the source, measure, fail a test first, and report the evidence. Use when diagnosing a bug, checking a review finding or another agent's claim, comparing performance, or before saying that something works.
---

# Empirical research

A claim is a guess until something you ran or read supports it. That includes the bug report, a
reviewer's finding, a doc, a memory of this code, and your own first idea of the cause.

## Before you change anything

1. **Write the claim so it can be false.** "Steering a queued turn drops its attachment", not
   "attachments are flaky".
2. **Reproduce it.** Use the cheapest layer that shows the fault:
   - a unit test or a story in `apps/server/stories/`: `vp test run <file> -t "<name>"`
   - a recorded provider transcript in `apps/server/replays/`
   - the real app on isolated state with the free `Replay (dev)` provider, through
     [test-t3-app](../test-t3-app/SKILL.md)
   - a scenario, when it must be proven end to end: `vp run scenarios:prove <file> --base nv-code`
3. **If it does not reproduce, say so.** Report what you tried. Do not fix a cause you have not
   seen, and do not add a guard "just in case".

## Read the source

- Follow the real path from entry point to effect. A name or a comment is a hint; the code that
  runs is the answer.
- For a dependency, read the installed version in `node_modules`, or Effect in `.repos/effect`.
  Versions here are often newer than what you remember, and some are patched in `patches/`.
- `git log -S'<text>' -- <file>` shows when and why a line appeared. For an odd line, check whether
  upstream or the fork wrote it: `git log upstream/main -- <file>`.
- To say that something is used nowhere, search `apps/`, `packages/`, `scripts/`, `infra/` and
  `.github/`, and check that the search finds a case you know exists.

## Fail first

- Write the failing check before the fix and keep its output. Then confirm that it fails for the
  reason you claim, not on a setup error.
- After the fix, run the same check. Then undo the fix for a moment if there is any doubt that it
  is what turned the check green.
- Decide separately whether the check stays as a permanent test:
  [15_testing.md](../../../docs/internals/15_testing.md) sets that bar, and most do not meet it.

## Measure

- Compare two refs on the same machine, close together in time, more than once. A single run on a
  busy machine says nothing. `docs/internals/16_performance-regressions.md` lists the harnesses:
  `report:server`, `report:client`, `report:wire`.
- Prefer counts (queries, payload bytes, renders, requests) to elapsed time.
- Record the spread. A difference smaller than the noise is "no measured difference".
- Measure the bottleneck before you optimize, and the same number after.

## Use safe state

Read or copy from a live database, never open it read-write. That means `~/.nv-code/userdata` for
the installed NV-CODE and `~/.t3/userdata` for T3 Code. Cap any script that loops.

## Report

For each claim: what you ran (the command), what you saw (the lines that matter), and what it
shows. Keep these apart:

- **Verified**: you ran it or read the code path. Give the command or `file:line`.
- **Inferred**: it follows from something verified. Say from what.
- **Not checked**: name it, and what would check it.

Report failures and skipped steps as plainly as passes. If the evidence contradicts the request or
an earlier statement of yours, lead with that.

## Candidates to enforce in code

- Git hook: a `fix:` commit names its reproduction, for example in a `Repro:` trailer.
- Runtime: `scripts/dev-runner.ts` keeps dev state out of a live `~/.t3` (`isLiveHome`). Make it
  treat `~/.nv-code`, the installed NV-CODE's home, the same way.
