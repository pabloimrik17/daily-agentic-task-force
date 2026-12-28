# Proposal

## Why

The implementation stage's orchestrator can only start Claude teammates. When Codex is installed and a paid Codex plan is available, that capacity goes unused, and the orchestrator cannot spread blocks across two model families. The `implementation-stage` spec states that the prompt offers no teammate of another tool (linear:DOT-140).

## What Changes

- The implementation stage's prerequisites gain a detection that never fails the stage: it decides, in code, whether the prompt offers Codex teammates, and records the outcome and its reason in the attempt's context.
- Codex is offered only when all of the following hold:
    - `teammates.codex.mode` is `auto`;
    - the `codex` binary is on `PATH`;
    - a paid plan is found;
    - the weekly quota left is not under `teammates.codex.minWeeklyRemainingPercent` (default 20);
    - Codex's local model cache lists at least one model.
- The plan and the weekly quota come from OpenUsage (`openusage codex`), through the quota gate's reader, which learns to read a provider other than Claude. With no Codex account in OpenUsage, the plan comes from Codex's auth file, decoded locally. No token leaves the function that reads it. That fallback has no quota data, so it never withholds Codex for quota.
- The implementation prompt gains a model catalogue: one table of each harness's models and the efforts each supports.
    - The Codex rows come from Codex's local model cache: only the models marked as listed.
    - The Claude rows come best-effort from Claude Code's local model catalogue cache. When that cache cannot be read, they fall back to the plugin's accepted aliases and efforts.
- When Codex is offered, the orchestration section of the implementation prompt says the following:
    - a Codex teammate runs headless with `codex exec`, with its model, its effort and a `workspace-write` sandbox;
    - it writes its report to a file the brief names;
    - it has no network, is limited to the workspace and never commits;
    - the orchestrator falls back to a Claude teammate when Codex fails on quota or rate limit.

    The prompt fixes no teammate count, brief format or report format, and no exact flags.
- A new optional config block `teammates.codex`, with `mode` (`auto` or `off`) and `minWeeklyRemainingPercent`, is added to the shipped defaults, the example configuration and the README.
- The README's implementation stage section and the glossary's **Teammate** entry are updated: a teammate may now be a headless Codex process.
- Unchanged:
    - the other stages' prompts;
    - the review team's Codex reviewer;
    - `sessions.tool = codex`, which still fails the stage, so the orchestrator is always Claude.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `implementation-stage`: the prerequisites detect Codex teammates; the orchestration requirement offers Codex teammates when detected; the "Claude teammates only" scenario becomes conditional; new requirements for the detection, the low-quota rule, the model catalogue, Codex teammate reports and sandbox, and the `teammates.codex` switch.

## Impact

- Code in `plugins/autonomous/src/`:
    - `stages/implement/` (stage checks and prompt);
    - `stages/openspec-stage.ts`, for an optional teammate block in `orchestrationSection`, with the other stages' output unchanged;
    - `quota-gate/openusage.ts`, for reading a named provider;
    - a new detection module under `stages/implement/`;
    - `config.ts`, `StageEnv` and the select/launch wiring that builds it.
- `plugins/autonomous/config.defaults.json`, `config.example.json`, `README.md` and `GLOSSARY.md`.
- The tests for each of the above. The detection reads local files and runs `openusage codex`, with a bounded timeout; it never runs `codex` itself.
- No new dependency.
