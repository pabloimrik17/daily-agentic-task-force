# Spec Delta

## MODIFIED Requirements

### Requirement: A caller with no later review

When the caller names no later review, the finding triage SHALL pass no finding on: it SHALL send each finding to fix, defer it to a follow-up or dismiss it, with its reason. Such a caller MAY supply as its report what is still open on a pull request: its unresolved threads, its failed checks, the requests for changes on it and a conflict with its base.

#### Scenario: Wrap-up as caller

- **WHEN** the wrap-up stage inlines the skill
- **THEN** its own prompt supplies as the report the pull request's open threads of trusted authors, its failed checks, the review bots' requests for changes and a conflict with the base branch, with no reporter of its own; the pull request's diff as subject; the definition and the proposal as references; `CRITICAL` as the floor; no later review; `findings.json` for the record; the reporter `human` as advised only; and whether a human follows the review from the autonomy

#### Scenario: Nothing to pass on to

- **WHEN** a caller with no later review reports a `WARNING` that a code review would have passed on to QA
- **THEN** the finding triage sends it to fix, defers it or dismisses it, with its reason, and passes nothing on
