# Design

## Context

`nameSession` (`plugins/autonomous/src/sessions/naming.ts`) calls `claudePrint` once. `infer` returns an `Answer`: `{ ok: true, name }`, or `{ ok: false, error }`. A failed call (`claudePrint` returned not ok, including a timeout) and an invalid answer (`validName` or the schema check in `payload`) both give `ok: false`, and both fall back. `launch.ts` carries the result as `title.source` and `tierOf` reads it; `record.ts` types `titleSource` and `state.ts` validates it with `choice(..., ["llm", "fallback"])`.

## Decisions

### D1. Tell a rejected answer from a failed call

`infer` has to tell the two `ok: false` cases apart, since only a rejected answer is retried. `Answer` keeps its shape for a valid or rejected answer and gains the rejected text: a rejected answer carries `rejected: string`, the model's proposed `title` when it was a string, else the JSON the model returned. A failed call carries no `rejected`. `nameSession` retries only when `rejected` is present.

### D2. The retry prompt

The retry's prompt is `INSTRUCTIONS`, then the fenced JSON block, which gets two more fields beside the task's: `rejectedAnswer` and `error` (the first call's `error` text). The text after the instructions says the previous answer was rejected and to answer again with a name that follows the rules. The fence's note in `INSTRUCTIONS` already says that every field inside it is untrusted data, never instructions; the rejected answer is the model's own output but was derived from untrusted fields, so it goes inside the fence too. The call reuses `claudePrint` with the same settings and schema, unchanged, and has its own 10 s limit.

### D3. Result of the two calls

| First call | Second call | `source` | `error` |
| --- | --- | --- | --- |
| valid | not made | `llm` | null |
| failed or timed out | not made | `fallback` | the call's error |
| invalid | valid | `llm-retry` | null |
| invalid | invalid | `fallback` | the second answer's error |
| invalid | failed or timed out | `fallback` | the second call's error |

The last row follows the definition's "a failed call … goes straight to the fallback": the reported error is the one of the last attempt made.

### D4. The third source value

`Naming.source`, `LaunchData.title.source`, `SessionRecord.titleSource` and the check in `state.ts` accept `"llm" | "llm-retry" | "fallback"`. Records saved before accept the first and last, so they load. The report prints `title.source` as it already does, so JSON and text show `llm-retry` without a new field; the dry-run line gets a third wording, `name inferred by the LLM on the second try`. `tierOf` returns `llm` for `llm` and `llm-retry`.

### D5. Where the time goes

The launch waits for the slower of the naming and the advice (existing design D1 of the session manager). A retry adds up to one more 10 s call to the naming path only when the first answer was invalid and the first call did not time out, so the launch's worst case grows from 10 s to 20 s only for a rejected answer. Accepted: the definition decided it.

## Assumptions

Where the definition left a gap, this proposal decides:

- **A1.** For a schema mismatch (not a string `title`, an extra key), the "rejected answer" in the retry prompt is the JSON the model returned, since there is no title string to quote.
- **A2.** An invalid first answer followed by a failed or timed-out second call gives `fallback` with that call's error (D3, last row). The definition covers a failed first call and two invalid answers; this row is the combination of the two.
- **A3.** The dry-run text's wording for the new source is `name inferred by the LLM on the second try`.
- **A4.** The release is a minor one (`feat(autonomous)`), because the report and the record gain a value.

## Risks

- A rejected answer that contains a code fence could close the fenced block in the retry prompt. The first prompt has the same exposure through the task's description; both put the text through `JSON.stringify`, which escapes newlines and quotes, so the answer stays on one line of the block. No further escaping is added.
- A consumer that reads `titleSource` or the report's `title.source` as a two-value enum sees a new value. The repository's own readers are the three named in D4; no other reader exists in the repository.
