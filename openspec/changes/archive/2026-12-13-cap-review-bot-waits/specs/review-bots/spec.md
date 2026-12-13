# Spec Delta

## MODIFIED Requirements

### Requirement: Review bot settings

The optional `review.external` block SHALL hold `waitMinutes`, `runMinutes`, `answerWaitMinutes`, `rounds` and `bots`, each bot with an `id`, a `login`, the name of its `check` run and a `mention` that is a string or null. The shipped defaults SHALL be 10, 30, 10, 3 and CodeRabbit and Greptile with no mention and Pullfrog with the mention `@pullfrog`. A `bots` list in the user's file replaces the shipped list whole. An invalid value is an error naming its path.

#### Scenario: Block omitted

- **WHEN** the user's file has no `review.external`
- **THEN** the three shipped bots are expected, and the report lists the keys that took a default

#### Scenario: One bot configured

- **WHEN** the user's file sets `review.external.bots` to CodeRabbit only
- **THEN** only CodeRabbit is expected

#### Scenario: Invalid values

- **WHEN** the user's file sets a negative `waitMinutes`, a negative `runMinutes`, a `rounds` below 1, or an unknown key under `review.external`
- **THEN** the configuration is rejected with the path of that key

#### Scenario: Duplicate id

- **WHEN** two entries of `review.external.bots` share the id `greptile`
- **THEN** the configuration is rejected with the path of the second entry

#### Scenario: File written before runMinutes

- **WHEN** the user's file sets `review.external.waitMinutes` to 30 and has no `runMinutes`
- **THEN** the configuration loads, a missing check run is waited for 30 minutes, a running check run is capped at 30 minutes, and the report lists `review.external.runMinutes` among the keys that took a default

### Requirement: A review bot's state for a head commit

For a pull request's head commit, each configured review bot SHALL be in one state, read from its latest check run on that commit: reported, when the run completed with success; reviewing, when it is queued or in progress and within its cap; not reviewing, with the run's title as the reason, when it completed with any other conclusion. Reviews, comments and check runs on any other commit SHALL NOT count.

#### Scenario: Reported

- **WHEN** the check run `CodeRabbit` on the head commit is completed with the conclusion `success`
- **THEN** CodeRabbit has reported

#### Scenario: Rate limited

- **WHEN** the check run `CodeRabbit` on the head commit is completed with `neutral` and the title `Review rate limited`
- **THEN** CodeRabbit is not reviewing, with that title as the reason

#### Scenario: Reported on an earlier commit only

- **WHEN** Pullfrog's only check run is on the commit before the head commit
- **THEN** Pullfrog has not reported

### Requirement: A review bot with no check run waits, then is not reviewing

A review bot with no check run on the head commit SHALL be waiting until `waitMinutes` have passed since the later of the head commit's push time and the time the pull request was last marked ready for review, and not reviewing afterwards, with the minutes waited as the reason.

#### Scenario: Within the wait

- **WHEN** Greptile has no check run and the pull request was marked ready 6 minutes ago, after the push, with a wait of 10
- **THEN** Greptile is waiting, with 4 minutes left

#### Scenario: Wait run out

- **WHEN** Greptile has no check run 11 minutes after the push, which is later than the ready mark, with a wait of 10
- **THEN** Greptile is not reviewing, and the reason names 10 minutes

### Requirement: The wait is reported

For each task excluded as waiting for review bots, the report SHALL show the pull request, the state of each review bot with its reason, the checks that have not ended, and the minutes left of a bot that is waiting or reviewing. The JSON report SHALL hold the same.

#### Scenario: Waiting task in the text report

- **WHEN** a task waits because Greptile is waiting and `main` is running
- **THEN** its line names the pull request, `greptile: waiting` with the minutes left, the other bots' states, and `main`

#### Scenario: Reviewing bot in the text report

- **WHEN** a task waits because CodeRabbit's check run started 12 minutes ago, with a cap of 30
- **THEN** its line names CodeRabbit as reviewing with 18 minutes left, and the JSON report holds the same minutes

## ADDED Requirements

### Requirement: The push time of a head commit

The push time of a pull request's head commit SHALL be the earliest creation time of the commit's check suites, and the commit's committer time when it has no check suite. A list of check suites that cannot be read SHALL make the pull request unreadable, as a list of check runs does.

#### Scenario: Commit older than its push

- **WHEN** the head commit was committed 40 minutes ago, its earliest check suite was created 5 minutes ago, Greptile has no check run, and the wait is 10
- **THEN** Greptile is waiting, with 5 minutes left

#### Scenario: No check suite

- **WHEN** the head commit has no check suite and was committed 11 minutes ago, Greptile has no check run, and the wait is 10
- **THEN** Greptile is not reviewing, and the reason names 10 minutes

#### Scenario: Check suites unreadable

- **WHEN** the check suites of the head commit cannot be read
- **THEN** the pull request cannot be read, and the reason names the check suites

### Requirement: A running check run is capped

A review bot whose latest check run on the head commit is queued or in progress SHALL be reviewing until `runMinutes` have passed since the run's start time, or since the push time for a run with no start time, and not reviewing afterwards, with the reason `check run in progress for N minutes`, N being `runMinutes`. A newer check run of the same bot on the head commit SHALL be read instead, with its own cap.

#### Scenario: Within the cap

- **WHEN** CodeRabbit's check run on the head commit is in progress and started 12 minutes ago, with a cap of 30
- **THEN** CodeRabbit is reviewing, with 18 minutes left

#### Scenario: Past the cap

- **WHEN** CodeRabbit's check run on the head commit is in progress and started 31 minutes ago, with a cap of 30
- **THEN** CodeRabbit is not reviewing, with the reason `check run in progress for 30 minutes`

#### Scenario: Queued with no start time

- **WHEN** CodeRabbit's only check run on the head commit is queued with no start time, 31 minutes after the push, with a cap of 30
- **THEN** CodeRabbit is not reviewing, with the reason `check run in progress for 30 minutes`

#### Scenario: New run after the cap

- **WHEN** a CodeRabbit check run on the head commit has been in progress for 70 minutes and a second one started 2 minutes ago, with a cap of 30
- **THEN** CodeRabbit is reviewing, with 28 minutes left
