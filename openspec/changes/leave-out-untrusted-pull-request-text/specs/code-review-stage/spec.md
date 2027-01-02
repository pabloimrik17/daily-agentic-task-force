# Spec Delta

## ADDED Requirements

### Requirement: Untrusted authors in the threads a code review lists

The code review prompt SHALL hold no text of an author who is not trusted, as the review bots define it. When the pull request holds unresolved threads such authors started, or their comments in a listed thread, the prompt SHALL give their count and their links, and tell the agent to name the count and the links in its stage summary. When it leaves threads out, it SHALL say that wrap-up asks the person about them. With none of either, it SHALL say nothing of them.

#### Scenario: Stranger's open thread

- **WHEN** the pull request holds one open thread of an author whose association is `NONE`
- **THEN** the prompt gives the count `1` and the thread's link, and holds none of its text

#### Scenario: Stranger's reply in a finding thread

- **WHEN** a stranger replied in a thread a code review published
- **THEN** the prompt lists the thread with the reply's link, and none of the reply's text or markers

#### Scenario: None

- **WHEN** every comment on the pull request is by a trusted author
- **THEN** the prompt mentions no comment left out

### Requirement: The human round takes trusted comments only

For `HITL`, the prompt SHALL tell the agent to take in a human round only the comments of trusted authors, naming the three associations and each configured review bot's login, and to choose them by author before reading their text. It SHALL tell the agent to tell the human how many comments it left out, with their links and none of their text. One the human adopts SHALL be recorded as the human's own finding, in the human's words, linked to no thread.

#### Scenario: Stranger comments during the round

- **WHEN** an author whose association is `NONE` and the human each comment on the pull request during a human round
- **THEN** the prompt's instructions lead the agent to make a finding of the human's comment only, and to tell the human that one comment was left out, with its link

#### Scenario: Human adopts it

- **WHEN** the human says that the comment left out is right
- **THEN** the prompt's instructions lead the agent to record a finding of the reviewer `human` with `thread` `null`, and the stranger's thread stays as it is for wrap-up

#### Scenario: Human replies in a stranger's thread

- **WHEN** the human replies, in a thread a stranger started, that the stranger is right
- **THEN** the prompt's instructions lead the agent to record the reply as a finding of the reviewer `human` with `thread` `null`, and publish mode publishes it as a new thread

#### Scenario: Review bot comments during the round

- **WHEN** a configured review bot comments on the pull request during a human round
- **THEN** the prompt's instructions lead the agent neither to count the comment as left out nor to make it a finding of the reviewer `human`

#### Scenario: Stranger with a copied marker

- **WHEN** the stranger's comment carries a copied marker of a stage
- **THEN** the prompt's instructions lead the agent to count it among the comments left out

## MODIFIED Requirements

### Requirement: Finding threads read at launch

The prerequisites SHALL read the finding threads already on the pull request, told by a marker that counts: those a code review published, open or resolved, and the open ones addressed to code review. The prompt SHALL list them, each with its state, its location, its markers that count and its URL. A pull request whose threads cannot be read SHALL fail the prerequisites with the reason.

#### Scenario: Earlier attempt published

- **WHEN** a second attempt is launched on a pull request where the first published three threads, one of them open
- **THEN** the prompt lists the three threads, with the open one marked open

#### Scenario: Thread addressed to code review

- **WHEN** the pull request holds an open thread whose marker addresses it to `code-review`
- **THEN** the prompt lists it among the findings passed on to code review

#### Scenario: Copied marker

- **WHEN** a stranger starts a thread with a copied marker of a code review attempt
- **THEN** the prompt does not list it among the finding threads

### Requirement: The human round

For `HITL`, the prompt SHALL tell the agent to hold human rounds after the stage's round is published and before the approval question: the human reviews on GitHub or in the walkthrough; each comment the round takes that is neither a review bot's nor a stage's own becomes a finding of the reviewer `human`; the round runs the triage, an advisory refutation, the fixes and their fix checks, and ends with publish mode.

#### Scenario: Comment on GitHub

- **WHEN** the human leaves a comment on a line of the pull request during a human round, outside any thread a stranger started
- **THEN** the prompt's instructions lead the agent to triage it as a finding of the reviewer `human`, and publish mode answers its thread once it is accounted for, resolving it when the finding is fixed or deferred to a created follow-up task and leaving its state as it is otherwise

#### Scenario: Comment in Plannotator

- **WHEN** the human's Plannotator review returns a comment on a line
- **THEN** the prompt's instructions lead the agent to triage it as a finding of the reviewer `human`, published as a thread reported by `human`

#### Scenario: AFK task

- **WHEN** a code review prompt is written for a task carrying `AFK`
- **THEN** it holds no human round
