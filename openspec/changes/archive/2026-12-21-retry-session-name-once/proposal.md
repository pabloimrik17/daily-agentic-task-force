# Proposal

Task: linear:DOT-134

## Why

When the LLM proposes a session name that breaks the rule (1 to 4 words, letters, digits, apostrophes and hyphens), the launch uses the fallback name: the start of the task title, cut off. In the verification of `add-proposal-stage` (finding F1), two of six launches got a cut title such as `auto 📝 Read github blockers in (DOT-121)`, because the model answered with five words. The model can fix such an answer if it is told what was wrong, and the call costs a few seconds.

## What Changes

- When the first answer is invalid (word count, characters or schema), `nameSession` makes one more stateless `claude -p` call. Its prompt is the first prompt plus the rejected answer and its error, inside the fenced untrusted-data block.
- A failed call or a timeout does not retry: it goes straight to the fallback, so a slow or broken `claude` does not double the 10 s wait.
- If the second answer is also invalid, the fallback name is used and the reported error is the second one.
- The name's `source` gains a third value, `"llm-retry"`, besides `"llm"` and `"fallback"`. It is saved as `titleSource` in the attempt record and shown in the dry-run and launch reports (text and JSON). The step's tier stays `llm` for both LLM paths.
- Records already saved with `"llm"` or `"fallback"` stay valid.
- The `stage-sessions` requirement "Session title and group" gets a delta with the retry scenarios. The `session-advice` requirement that states the tier gets a delta that names `llm-retry`.

Unchanged: the fallback algorithm, the prompt's instructions, the 10 s limit of each call, the session advice call.

**Non-goals:** more than one retry; retrying after a failed call or a timeout; changing the fallback algorithm; an ADR or a glossary change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: "Session title and group" describes the single retry, the three sources and the report.
- `session-advice`: the launch report requirement says the tier is `llm` for `llm` and `llm-retry` names.

## Impact

- `plugins/autonomous/src/sessions/naming.ts` and `naming.test.ts`: the retry.
- `plugins/autonomous/src/attempts/launch.ts` (the `title.source` type, the tier, the dry-run line), `launch-render.ts` (reads `title.source` as is), `record.ts` and `state.ts` (the `titleSource` type and its accepted values), and `launch.test.ts`.
- `openspec/specs/stage-sessions/spec.md`, `openspec/specs/session-advice/spec.md`: at archive.
- No new dependency or configuration. A minor release of the `autonomous` plugin (`feat`).
