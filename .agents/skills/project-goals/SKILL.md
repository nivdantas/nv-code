---
name: project-goals
description: What NV-CODE is for, what matters most when goals conflict, and what it deliberately does not do. Use when scoping a feature, deciding whether an idea fits, or judging whether a change belongs in this fork or upstream.
---

# Project goals

NV-CODE is a personal fork of [T3 Code Nightly](https://github.com/pingdotgg/t3code): one person's
daily UI for running coding agents (Codex, Claude Code and others) on their own subscriptions. The
app that hosts an agent's work is often the app being changed, so a broken build or a damaged
database stops the owner's work.

`AGENTS.md` and most of `docs/` are upstream's and describe T3 Code. Where they conflict with this
page on product scope, this page wins. `README.md` and `FORK.md` describe the fork.

## What matters, in order

1. **The owner's data and running work are safe.** Threads, credentials and live agents survive
   every change and update. An update backs up the database and can be undone with **Go back**.
2. **Upstream nightlies keep merging.** The fork takes one often, by merging a tag. A feature that
   conflicts on every merge costs more than it gives, however good it is.
3. **The app stays fast.** Upstream's performance budgets apply to fork features too.
4. **The owner sees what agents are doing** without reading everything: the trace, step progress,
   time left, usage limits.
5. **It feels like one product.** The Tako Ink theme, tabs, split view and profiles are deliberate
   and worth polish.

## What a good change looks like

- It solves something the owner runs into, at the size they asked for.
- It lives in `src/nv/`, with small hooks in upstream files, each listed in `FORK.md`.
- It works from data the app already has. Showing status must not cost agent tokens, and the UI
  never claims more than the data proves.
- It works in the web and desktop clients, and against a remote environment.
- New copy is translated through `apps/web/src/nv/i18n/translations.json`.

## Non-goals

- **Growing a community or a market.** No affiliation with T3 Tools, no outside roadmap, no
  feature added because others might want it.
- **Diverging from upstream.** No rewrites or reorganizing of upstream code. A general bug in
  upstream code gets the smallest local fix that will merge away when upstream fixes it.
- **A fork-only mobile app.** `apps/mobile` and `apps/mobile-nitro` carry upstream's code; fork
  features target web and desktop unless the owner asks for more. Upstream's every-client rule
  still applies to changes in upstream's own features.
- **Replacing a feature upstream now has.** When upstream ships its own version, prefer it and
  remove ours. The Orchestrator is going this way, in favor of upstream's captain threads: do not
  extend it.
- **Telemetry.** Product analytics and relay tracing are off unless the owner opts in.
- **Signed public distribution.** Releases are not notarized, and there is no update feed.
- **New providers, auth methods or source control hosts.** Those come from upstream.

## Ask the owner first

Pushing, opening a PR, releasing, installing over the running app, changing live settings, running
paid evals, and moving `nv-code`. An approval covers the work it was given for, not the next one.

## Candidates to enforce in code

- Test: fork telemetry defaults to off. Done, in `packages/shared/src/nv/telemetry.test.ts`.
- Check: every upstream file the fork changes is listed in `FORK.md`. Done, `nv:touchpoints`.
- Check: the number of upstream files changed does not grow without a note. `nv:touchpoints`
  prints the count (307 on 2027-01-01) but does not compare it with the last merge.
- Git hook: refuse a commit made directly on `nv-code`, so work lands through topic branches and
  upstream merges through `nv:update`.
