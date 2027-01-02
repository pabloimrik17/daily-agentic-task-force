# Design

## Context

See proposal.md, Why. `deferred` in `src/publish/record.ts` reads `followUp` as an http(s) URL. `placement` in `src/publish/outcome.ts` writes `deferred to <followUp>` and resolves the thread, and does not care what the value is. Both `ACCOUNTED` patterns match `deferred to `. The record example of all four publishing prompts comes from `recordJson` in `src/stages/code-review/prompt.ts`.

## Goals / Non-Goals

**Goals:** one more accepted value in the field that exists, and prompts that name it.

**Non-Goals:** cleaning up threads left open on merged pull requests; QA's `scenario.followUp`, a proposed title; checking that the task exists; references for Linear or GitHub.

## Decisions

- **Parse in the record, change nothing downstream.** `followUp` stays a string, so the status line, the thread state and both `ACCOUNTED` patterns need no code. A separate field was rejected in the task's definition.
- **`parseTaskRef`, then a stricter id.** `parseTaskRef` takes any non-empty text after the first `:`, spaces and newlines included, and the value goes into a one-line status that is parsed back. A `beads` id must also match the record's existing `ID` pattern (`[\w.-]+`), which allows dotted ids such as `agentic-task-k70.12`.
- **Order of checks.** A value `parseTaskRef` reads is a reference: `beads` is accepted if its id matches, `linear` and `github` are refused naming the URL form. Any other value must be an http(s) URL, and the refusal names both accepted forms.
- **One shared wording.** The prompts serve tasks of all three sources, so one constant in `src/stages/openspec-stage.ts` says "its URL, or `beads:<id>` for a task created in Beads". Wording per source was rejected: more branches for one sentence.

## Assumptions

- **External review changes too** (beyond the definition, which names three prompts). Its `HITL` prompt also says to record a created follow-up "with its URL", and its spec gives it the code review's follow-up rules unchanged. Leaving it would tell a Beads task to record a URL it does not have.
- **README edits belong to the implementation.** The definition says the proposal updates the specs and README; this stage writes only OpenSpec artifacts, so the README is a task.
- **No delta for `qa-stage`, `external-review-stage` or `review-bots`.** None of them says a created follow-up is named by URL.
- **Commits are `fix(autonomous)`**, as the pull request's title: the task reports threads that can never close.
- **A `beads:` id follows the record's `ID` pattern.** The definition does not say which ids are accepted.

## Risks / Trade-offs

- A mistyped or invented Beads id resolves the thread → accepted in the definition: URLs are not checked either.
- A human reviewer's thread is still left to its author by the quiet round unless the finding was fixed → unchanged; publish mode resolves it when it carries out the deferral.
- Threads already left open by earlier deferrals stay so → out of scope.
