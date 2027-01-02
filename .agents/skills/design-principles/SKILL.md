---
name: design-principles
description: The durable engineering principles of this codebase - where code belongs, how services, errors and names are shaped, what a test must earn. Use before designing or reviewing a change in apps/, packages/ or scripts/, and when two implementations need to be compared.
---

# Design principles

These are the decisions a linter cannot make for you. What lint, types and knip already enforce
is left out: run `vp run check <paths>`. The full rules are in `docs/internals/`; read the page
for your area (list in [docs/README.md](../../../docs/README.md#internals)) before you change it.

## Where code belongs

- **The environment owns execution.** The server holds processes, Git, terminals, credentials and
  durable state. A client never substitutes its own filesystem or machine state, and an
  unavailable environment is an error, never a reason to fall back to another one.
- **Decide, commit, then act.** `Orchestrator.ts` turns commands into events without I/O.
  `EventSink.ts` commits events, projections, receipts and outbox effects in one transaction.
  `EffectWorker.ts` runs the side effects afterwards and reports back as commands. An
  acknowledged command means the intent was stored, not that the work finished.
- **Provider quirks stop at the adapter.** Everything above `ProviderAdapter` reads declared
  capabilities. Turn off what a provider cannot do; never emulate it.
- **A capability is a service method.** Transport handlers decode, call one method, and map
  errors. WebSocket, MCP tools, scheduled tasks and the CLI then all reach the same code.
- **Shared client logic goes in `packages/client-runtime`**, even with one caller today. Search
  the other apps for a copy of the rule before you fix it in one of them.
- **Fork behavior goes in `src/nv/`.** An upstream file gets a hook of a few lines and an entry in
  `FORK.md`. A hook that grows logic belongs on the other side of that line.

## Shape and names

- A service module reads in one order: imports, errors, the `Context.Service` tag with its
  interface inline, `make`, `layer`. `apps/server/src/workspace/WorkspacePaths.ts` is the model.
- Extend the service that owns the domain before adding one. A move deletes the old file and
  updates every caller; no re-export shims.
- Use the vocabulary in `docs/internals/01_architecture.md` and `docs/internals/03_providers.md`.
  Turn, run, thread, session and provider instance are different things.
- Key state by provider instance and app id. Native provider ids are references that only mean
  something inside their own session.

## Errors

- Construct the error where the failure happens, with the attributes that identify it (path,
  entity id, stage). Translate to a transport error only in the transport.
- The message is fixed or built from those attributes. The raw failure lives in `cause` only, so
  payloads, arguments and credentials do not reach a log or a client.
- Split an error class when callers branch on the difference or the user reads a different
  message. Otherwise use a field.
- Every wait on something outside the process has a deadline and a typed way out.

## Tests

- Proof is required; a permanent test is not. Keep a test only when it catches a realistic
  regression that types, lint and existing tests miss, and that regression would hurt users or
  touches security, data loss, stuck runs, protocols, migrations or Git safety.
- Extend the existing story or table, at the lowest layer that fails without the fix.
- Exercise behavior through the service. Replace external dependencies only, never the logic
  under test.
- Wait on the event, `Deferred` or worker drain that marks the milestone.

## Choosing between designs

- Prefer the version with fewer concepts, then the one with the smaller diff to upstream files.
- Every way in has a way out and a way to see the current state.
- Send a client only the state it renders, and run nothing continuously that it cannot see.

## Candidates to enforce in code

Counts are from 2027-01-01. Turn one into a lint rule, then delete its line here.

- Lint: no comparison of a driver or provider name in `apps/server/src/orchestration-v2` outside
  `Adapters/`. Several exist, for example in `Orchestrator.ts` and `DelegateLaunches.ts`.
- Lint: no `detail: cause.message` in an error's attributes. About 16 sites in `apps/server/src`.
- Lint: no exported `FooShape` interface beside a `Context.Service`. About 40 remain.
- Lint: `packages/client-runtime` imports no React, and `packages/provider-*` imports nothing from
  `apps/server`. Both hold today.
- Lint: `Effect.runPromise` in `apps/server/src` only in a listed set of adapter files. Six today.
- Test: an upstream file's `nv` hook stays under a set number of changed lines, in
  `nv:touchpoints`.
