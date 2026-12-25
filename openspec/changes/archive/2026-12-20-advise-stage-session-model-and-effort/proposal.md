## Why

Each stage fixes the model and effort of its session in code: `opus`/`high` for grill-me and every OpenSpec stage, `sonnet`/`low` for ready-to-merge. A fixed choice falls short on demanding tasks and over-spends on simple ones. Every stage launch pays for a wrong fixed choice again, on every task. Linear DOT-119 holds the definition confirmed in its grill.

## What Changes

- `launch` gains a **session advice** part, beside the session name. A Claude session of every stage except `test` gets one. Before the session is created, a `claude -p` judgement with a JSON schema chooses that session's model and effort for the task and gives its reason in one sentence. Code then validates the answer, applies the configuration, falls back to the stage's default and records the result.
- **Choice space:** no ladder and no order. The judgement may pick any model the `claude` CLI accepts (`haiku`, `sonnet`, `opus`, `fable`) with any effort (`low` to `max`), above or below the stage's default by any distance. Its prompt says so. The valid values live in code and only validate the answer.
- **Inputs:**
    - the stage and what its session does;
    - the task's title, description and labels;
    - at `implement`, the task count of the change's `tasks.md`;
    - from `verify` on, the size of the branch's diff against its base, measured as the review tier measures it.
    - Quota is never an input.
- **Configuration:** a new optional block, `advice`, with shipped defaults (ADR 0003):
    - an on/off switch;
    - the judge's model and effort (`sonnet`/`medium`);
    - per stage, its default pair (today's values) and a pin that uses that pair without a judgement.
- **Fallback:** a failed, timed-out or invalid judgement uses the stage's default and never blocks the launch.
- **Record and report:**
    - The record keeps `agentArgs` and gains the advice: pair, origin (`advised`, `pinned`, `fallback`, `disabled`), reason, error and measured inputs. It is kept in a new `advice.json` beside `record.json`, so earlier builds still read the state.
    - The `launch` report shows the pair, the origin and the reason, in text and JSON, and in the dry run too.
    - The judgement runs once per launch, so the record and the session get the same pair.
- The stage defaults move from code into `config.defaults.json`. A stage declares fixed agent arguments only where it gets no advice (`test`).
- Before the prompt is settled, a small comparison decides whether the judgement sees the stage's default as a reference. Its result is recorded in `design.md`.

Non-goals: teammates' model and effort inside a session; any quota rule; a cap or an allowed set in configuration; advice for codex sessions or the `test` stage; moving the judgement to Jev (DOT-105); the previous stage's session advising the next (DOT-274).

## Capabilities

### New Capabilities

- `session-advice`: the advice made at launch. It covers who gets one, the judgement's inputs, prompt, schema and time limit, its validation and fallback, the pin and the switch, the origins, and what the record and the report keep.

### Modified Capabilities

- `stage-sessions`: the stage contract declares fixed agent arguments or an advised session. The session is created with the arguments the launch settled. The record's agent arguments come from the advice.
- `label-contract`: the optional `advice` configuration block.
- `grill-me-stage`, `proposal-stage`, `implementation-stage`, `verification-stage`, `code-review-stage`, `qa-stage`, `external-review-stage`, `wrap-up-stage`, `ready-to-merge-stage`: each stage's model and effort come from the advice, and today's pair becomes the stage's default.

## Impact

- **Code:** `plugins/autonomous/src`.
    - `attempts/launch.ts` and `launch-render.ts`: the advice in `plan`, carried to `begin` and `createSession`; the report.
    - A new `sessions/advice.ts` beside `sessions/naming.ts`, through `claude-print.ts`.
    - `attempts/record.ts` and `state.ts`: `advice.json`.
    - `stages/*/stage.ts` and `stages/stage.ts`: no claude pair in advised stages.
    - `stages/openspec-change.ts`: the task count.
    - `review-team/measure.ts`: reused for the diff size.
    - `config.ts`, `run.ts`: the bounded exec.
- **Docs:** `plugins/autonomous/README.md` (the configuration table, the time limits and the tiering table), `config.defaults.json` and `config.example.json`. The glossary's **Session advice** is already written.
- **Cost:** one `claude -p` call (`sonnet`/`medium` by default) per launch that reaches session creation or its dry run, unless the stage is pinned or the advice is off.
- **Release:** a minor `feat(autonomous)`. The block is optional with shipped defaults. Records written before this change read with no advice.
