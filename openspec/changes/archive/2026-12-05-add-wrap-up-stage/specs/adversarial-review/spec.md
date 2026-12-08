## ADDED Requirements

### Requirement: A caller with no later review

When the caller names no later review, the finding triage SHALL pass no finding on: it SHALL send each finding to fix, defer it to a follow-up or dismiss it, with its reason. Such a caller MAY supply as its report what is still open on a pull request: its unresolved threads, its failed checks, the requests for changes on it and a conflict with its base.

#### Scenario: Wrap-up as caller

- **WHEN** the wrap-up stage inlines the skill
- **THEN** its own prompt supplies as the report the pull request's open threads of trusted authors, its failed checks, the review bots' requests for changes and a conflict with the default branch, with no reporter of its own; the pull request's diff as subject; the definition and the proposal as references; `CRITICAL` as the floor; no later review; `findings.json` for the record; the reporter `human` as advised only; and whether a human follows the review from the autonomy

#### Scenario: Nothing to pass on to

- **WHEN** a caller with no later review reports a `WARNING` that a code review would have passed on to QA
- **THEN** the finding triage sends it to fix, defers it or dismisses it, with its reason, and passes nothing on

### Requirement: Decisions a caller leaves to a person

A caller MAY name the decisions that only a person makes. When no human follows the review, the orchestrator SHALL NOT settle such a decision as an assumption: it SHALL leave it to the person with its options and its recommendation, and the finding SHALL stay unsettled until a later round brings the person's decision, which that round applies as a human's change to the finding triage, whatever the finding's severity.

#### Scenario: Contested finding left to the person

- **WHEN** no human follows a wrap-up review, and the refutation refutes for the second time a finding a review bot contests
- **THEN** the record leaves the finding to the person with the options `fix`, `defer` and `dismiss`, recommends `dismiss` with the counter-evidence, and records no assumption for it

#### Scenario: Decision applied

- **WHEN** a later round brings the person's decision `fix` on that finding
- **THEN** that round sends it to fix, and its fix check judges the fix against the finding's statement

## MODIFIED Requirements

### Requirement: A human changes the finding triage

When a human follows the review, the orchestrator SHALL show them the finding triage, each finding with its destination and reason, before the refutation, and SHALL apply their changes. When none does, it SHALL record each decision and its reason as an assumption, except a decision the caller leaves to a person.

#### Scenario: Human present

- **WHEN** the caller says a human follows the review
- **THEN** the human sees the finding triage before any refutation starts

#### Scenario: No human follows

- **WHEN** no human follows the review and the caller leaves no decision to a person
- **THEN** each decision of the finding triage is recorded with its reason as an assumption
