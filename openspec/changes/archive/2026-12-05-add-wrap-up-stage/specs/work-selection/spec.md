## MODIFIED Requirements

### Requirement: Next stage of a task

The next stage of a task SHALL be the stage label it carries: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task without a stage label has no next stage and is excluded under classification. The supported stages SHALL be `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`; a task whose next stage is any other is excluded as an unsupported stage.

#### Scenario: grill-me task

- **WHEN** a task carries `personal` and `grill-me`
- **THEN** its next stage is `grill-me` and it is supported

#### Scenario: AFK task

- **WHEN** a task carries `personal`, `AFK` and `proposal`
- **THEN** its next stage is `proposal`, which is supported

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`
- **THEN** its next stage is `implement`, which is supported

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `AFK` and `verify`
- **THEN** its next stage is `verify`, which is supported

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`
- **THEN** its next stage is `code-review`, which is supported

#### Scenario: Task ready for QA

- **WHEN** a task carries `personal`, `HITL` and `qa`
- **THEN** its next stage is `qa`, which is supported

#### Scenario: Task waiting for external review

- **WHEN** a task carries `personal`, `HITL` and `external-review`
- **THEN** its next stage is `external-review`, which is supported

#### Scenario: Task in a stage declared later

- **WHEN** a task carries `personal`, `AFK` and the label of a stage the label contract declares that is not among the supported stages
- **THEN** its next stage is that stage, which is not supported

#### Scenario: Task ready for wrap-up

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`
- **THEN** its next stage is `wrap-up`, which is supported

#### Scenario: Task ready to merge

- **WHEN** a task carries `personal`, `AFK` and `ready-to-merge`
- **THEN** its next stage is `ready-to-merge`, which is supported

### Requirement: Waiting for review bots

A task SHALL be excluded as waiting for review bots when its next stage is `external-review` or `wrap-up` and its pull request is not settled, or cannot be read, as the review bots define. This exclusion SHALL apply after the repository and repository prerequisites exclusions and before no free slot, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Review bot still reviewing

- **WHEN** a task carries `personal`, `AFK` and `external-review`, nothing earlier excludes it, and a review bot is reviewing its pull request's head commit
- **THEN** it is excluded as waiting for review bots

#### Scenario: Settled pull request

- **WHEN** the same task's pull request is settled
- **THEN** it is a candidate

#### Scenario: Taken task in external-review

- **WHEN** a task carries `external-review` and `taken`
- **THEN** it is excluded as taken, and its pull request is not read

#### Scenario: Task in external-review without a repository

- **WHEN** a task carries `personal`, `AFK` and `external-review`, and repository inference finds no repository for it
- **THEN** it is excluded as repository, and its pull request is not read

#### Scenario: Task loop in external-review

- **WHEN** an iteration of the task loop of the same task runs while a review bot is reviewing its pull request's head commit
- **THEN** its `launch` waits with the task waiting for review bots, and the task loop keeps iterating

#### Scenario: Wrap-up after the archive push

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, and CodeRabbit is reviewing the head commit its last wrap-up round pushed
- **THEN** it is excluded as waiting for review bots

### Requirement: Most advanced stage first

Before the choice, the step SHALL keep only the candidates whose next stage is the most advanced among the candidates, in the order of the stage labels of the label contract: `grill-me`, then `proposal`, then `implement`, then `verify`, then `code-review`, then `qa`, then `external-review`, then `wrap-up`, then `ready-to-merge`. The other candidates SHALL be set aside for this run and reported as such. The rule SHALL apply whatever the scope of the candidates, in a run and in an iteration.

#### Scenario: Proposal over grill

- **WHEN** one candidate is in `grill-me` and one in `proposal`, and both stages are supported
- **THEN** only the `proposal` candidate is kept, and the `grill-me` candidate is set aside

#### Scenario: Other scope at a later stage

- **WHEN** the machine scope is `work`, a `personal` candidate is in `proposal` and a `work` candidate is in `grill-me`, and both stages are supported
- **THEN** the `personal` candidate is kept and selected as a machine-scope exception

#### Scenario: Same stage

- **WHEN** every candidate is in `grill-me`
- **THEN** every candidate is kept and none is set aside

#### Scenario: Implementation before proposal

- **WHEN** one candidate is in `proposal` and one in `implement`, and both stages are supported
- **THEN** only the `implement` candidate is kept, and the `proposal` candidate is set aside

#### Scenario: Verification before implementation

- **WHEN** one candidate is in `implement` and one in `verify`, and both stages are supported
- **THEN** only the `verify` candidate is kept, and the `implement` candidate is set aside

#### Scenario: Code review before verification

- **WHEN** one candidate is in `verify` and one in `code-review`, and both stages are supported
- **THEN** only the `code-review` candidate is kept, and the `verify` candidate is set aside

#### Scenario: External review before code review

- **WHEN** one candidate is in `code-review` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: QA before code review

- **WHEN** one candidate is in `code-review` and one in `qa`
- **THEN** only the `qa` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: External review before QA

- **WHEN** one candidate is in `qa` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `qa` candidate is set aside

#### Scenario: Waiting task does not hold the others back

- **WHEN** a task in `external-review` is excluded as waiting for its review bots and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

#### Scenario: Ready to merge before external review

- **WHEN** one candidate is in `external-review` and one in `ready-to-merge`
- **THEN** only the `ready-to-merge` candidate is kept, and the `external-review` candidate is set aside

#### Scenario: Task asked later does not hold the others back

- **WHEN** a task in `ready-to-merge` is excluded as asked later and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

#### Scenario: Wrap-up before external review

- **WHEN** one candidate is in `external-review` and one in `wrap-up`
- **THEN** only the `wrap-up` candidate is kept, and the `external-review` candidate is set aside

#### Scenario: Ready to merge before wrap-up

- **WHEN** one candidate is in `wrap-up` and one in `ready-to-merge`
- **THEN** only the `ready-to-merge` candidate is kept, and the `wrap-up` candidate is set aside

#### Scenario: Task waiting for replies does not hold the others back

- **WHEN** a task in `wrap-up` is excluded as waiting for your replies and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

## ADDED Requirements

### Requirement: A task waiting for replies in its decision threads is excluded

A task in `wrap-up` SHALL be excluded as **waiting for your replies** while a decision thread of its latest wrap-up round has no reply from a trusted person or cannot be read. The reason SHALL give the count, as in `waiting for your replies in 2 decision threads`, or the read error. It SHALL apply after the repository prerequisites exclusion and before waiting for review bots, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Decision threads without a reply

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, and its latest wrap-up round opened two decision threads, neither with a reply
- **THEN** it is excluded as waiting for your replies with the reason `waiting for your replies in 2 decision threads`, it is not stuck, and no slot is held for it

#### Scenario: Reply from a trusted person

- **WHEN** each of those decision threads holds a later comment that carries no hidden marker of the runner, whose author's association with the repository is `OWNER`, `MEMBER` or `COLLABORATOR`, and whose author is no configured review bot
- **THEN** each comment is a reply, and the task is not excluded as waiting for your replies

#### Scenario: Comment of the runner

- **WHEN** the only later comment in a decision thread carries the runner's hidden marker, though it was posted with the person's own account
- **THEN** it is not a reply, and the task stays excluded as waiting for your replies

#### Scenario: Comment of a review bot or of an untrusted author

- **WHEN** the only later comment in a decision thread is CodeRabbit's, or is by an author whose association is `CONTRIBUTOR` or `NONE`
- **THEN** it is not a reply, and the task stays excluded as waiting for your replies

#### Scenario: Reply that starts with no option's word

- **WHEN** a trusted person's reply in a decision thread starts with none of the reply words the thread lists
- **THEN** it counts as a reply for this exclusion, so the next round can put the decision to the person again in that thread

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` while one decision thread has no reply
- **THEN** it is not excluded as waiting for your replies

#### Scenario: Task loop waiting for replies

- **WHEN** an iteration of the task loop of the same task runs while one decision thread has no reply
- **THEN** its `launch` waits with the task waiting for your replies, and the task loop keeps iterating

### Requirement: A task waiting for a person's review is excluded

A task in `wrap-up` SHALL be excluded as **waiting for a review** while its wrap-up report holds nothing open but standing requests for changes of persons, as the review bots define them; their threads a wrap-up round answered are not open. The reason SHALL name each person awaited. It SHALL apply after waiting for your replies and before waiting for review bots, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Threads answered, request standing

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, its last wrap-up round answered every thread of `octocat`, and `octocat`'s latest review is still `CHANGES_REQUESTED`
- **THEN** it is excluded with the reason `waiting for a new review from octocat`, it is not stuck, and no slot is held for it

#### Scenario: New review

- **WHEN** `octocat` then submits a review that comments and opens one more thread
- **THEN** the task is not excluded as waiting for a review, and its next round takes the new thread

#### Scenario: Something else open

- **WHEN** `octocat`'s request stands and a check of the head commit failed
- **THEN** the task is not excluded as waiting for a review

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` while `octocat`'s request stands alone
- **THEN** it is not excluded as waiting for a review

#### Scenario: Task loop waiting for a review

- **WHEN** an iteration of the task loop of the same task runs while `octocat`'s request stands alone
- **THEN** its `launch` waits with the task waiting for a new review from `octocat`, and the task loop keeps iterating
