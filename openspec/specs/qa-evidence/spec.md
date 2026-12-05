# qa-evidence Specification

## Purpose

The QA comment a QA leaves on its task's pull request (ADR 0011): the record it is written from, what it shows of each scenario and of a QA skip, how its attachments are uploaded and limited, what QA evidence may never show, its hidden marker, its idempotency and its receipt, and the link the logbook entry holds to it.

## Requirements

### Requirement: The record of a QA

A QA SHALL keep its record in `qa.json` in the attempt's directory, identified by `schema: "autonomous.qa.v1"`. It holds the commit tested, the base commit, and every scenario of the QA plan: its id, title, source, steps, expected result, verdict, the commits it ran on, QA evidence, the mocks it ran against and its finding, if any. For a QA skip it holds the reason, the justification and what is missing. Evidence files live in the `evidence` directory of the attempt's directory.

#### Scenario: Record of a run

- **WHEN** a QA runs a plan of four scenarios on commit `abc1234`
- **THEN** `qa.json` holds `abc1234` as the commit tested and four scenarios, each with its steps, its expected result, its verdict and its evidence

#### Scenario: Record of a QA skip

- **WHEN** a QA ends as a QA skip because the change cannot reach its end user
- **THEN** `qa.json` holds no scenario that ran, the reason and the justification file by file

### Requirement: An invalid record publishes nothing

The mode that publishes the QA comment SHALL validate the whole record before it uploads or posts anything. A record that does not parse, does not follow its schema, names an evidence file that is missing or outside the attempt's `evidence` directory, or gives a verdict other than `not run` or `skipped` with no QA evidence SHALL publish nothing, and the report SHALL name the file and each field at fault.

#### Scenario: Evidence file missing

- **WHEN** a scenario of `qa.json` names `evidence/login-after.png` and that file does not exist
- **THEN** nothing is uploaded or posted, the report names the scenario and the file, and the mode exits with code 3

#### Scenario: Verdict without evidence

- **WHEN** a scenario holds the verdict `passed` and no QA evidence
- **THEN** nothing is posted, and the report says that a verdict without evidence counts as not run

#### Scenario: File outside the evidence directory

- **WHEN** a scenario names an evidence file in the workspace
- **THEN** nothing is posted and the report names the file and the rule

### Requirement: One QA comment per attempt

The mode SHALL publish at most one QA comment per `qa` attempt, and per `wrap-up` attempt that replays QA scenarios, as a comment on the open pull request of the attempt's workspace branch, written by code from the record and never from the agent's free text. It SHALL refuse an attempt of any other stage. When the branch has no open pull request, nothing is published and the mode exits with code 3.

#### Scenario: Comment published

- **WHEN** the mode runs for a started `qa` attempt with a valid record and an open pull request
- **THEN** that pull request gains one comment holding the QA comment

#### Scenario: No pull request

- **WHEN** the mode runs for an attempt whose branch has no open pull request
- **THEN** nothing is uploaded or posted, the report says so, and the mode exits with code 3

#### Scenario: Attempt of another stage

- **WHEN** the mode runs for a `code-review` attempt
- **THEN** nothing is posted and the report names the stage

#### Scenario: Wrap-up attempt

- **WHEN** the mode runs for a started `wrap-up` attempt with a valid replay record and an open pull request
- **THEN** that pull request gains one comment holding the QA comment of the replay

### Requirement: The hidden marker of a QA comment

The QA comment SHALL carry a hidden, versioned marker `autonomous:qa v1` that names the attempt and the digest of the record it was written from. The marker, not the author, SHALL tell a QA comment from any other comment of the pull request.

#### Scenario: Marker of an attempt

- **WHEN** the QA comment of attempt `linear:DOT-187:qa:1` is published
- **THEN** it carries a hidden `autonomous:qa v1` marker naming that attempt and the record's digest

### Requirement: The head of the QA comment

The QA comment SHALL be in English and SHALL open with the stage and its emoji, the attempt number, the commit tested as a short id, the base commit when a scenario declares it ran on the base, and a count of the scenarios by verdict. A summary table SHALL follow, with one row per scenario: its title, its verdict and a thumbnail of its first image, or a link to its evidence when it has no image.

#### Scenario: Commit tested

- **WHEN** the record's commit tested is `abc1234`
- **THEN** the comment's head names `abc1234`

#### Scenario: Base named from the declaration

- **WHEN** a scenario of the record declares it ran on the base `0123abc`
- **THEN** the comment's head names `0123abc` as the base, whatever that scenario's captures are

#### Scenario: Summary table

- **WHEN** the record holds three passed scenarios and one failed
- **THEN** the head counts three passed and one failed, and the table has four rows, each with its verdict

#### Scenario: Scenario without an image

- **WHEN** a scenario's only evidence is the transcript of an API exchange
- **THEN** its row links to that scenario's evidence in the comment and shows no thumbnail

### Requirement: Each scenario shows its steps, verdict and evidence

After the table, the QA comment SHALL show every scenario of the record: its title, where it comes from, the steps its end user takes, the expected result, the verdict and its QA evidence. An image SHALL show in place, a GIF animated and a video as a player. API and terminal evidence SHALL be shown as an image that marks what proves the verdict, and as text, cut to that part, only when no image of it could be made.

#### Scenario: Scenario from an acceptance criterion

- **WHEN** a passed scenario comes from the second acceptance criterion and has one annotated screenshot
- **THEN** the comment shows its steps, the expected result, the verdict and the screenshot in place, and names the criterion

#### Scenario: API evidence

- **WHEN** a scenario's evidence is an image of a request and its response
- **THEN** the comment shows it in place, with the method, the path, the status and the asserted part of the body marked

#### Scenario: Terminal evidence

- **WHEN** a scenario's evidence is a capture of a terminal session with the relevant output marked
- **THEN** the comment shows it in place, and a recording of the flow as an animated GIF when the record holds one

#### Scenario: No image could be made

- **WHEN** a scenario's evidence is a request and its response as text, and the record says which tool was missing to make an image
- **THEN** the comment shows the method, the path, the status and the part of the body the expected result names, as text, and names that tool

#### Scenario: Scenario not run

- **WHEN** a scenario of the plan has no QA evidence
- **THEN** the comment shows it with the verdict `not run` and the reason

### Requirement: Before and after side by side

For a scenario that ran on the base and on the head, or that failed and passed after its fix, the QA comment SHALL show the two captures side by side, the first labelled `before` and the second `after`, each naming the commit it was taken on.

#### Scenario: Change to something that existed

- **WHEN** a scenario holds one screenshot taken on the base and one on the head
- **THEN** the comment shows both in one row, labelled `before` and `after` with their commits

#### Scenario: Fixed failure

- **WHEN** a scenario failed on `abc1234` and passed on the fix `def5678`
- **THEN** the comment shows the failing capture as `before`, the passing one as `after`, and names `def5678` as the fix

### Requirement: A scenario's captures match the commits it ran on

One capture SHALL show one commit. The mode SHALL refuse the record, publishing nothing and naming the scenario, when a scenario that ran names no commit in `ranOn`, one not run or skipped names any, a pre-existing one does not name the base and another commit, it names the base with no `before` taken on it, it names another commit with no `after` taken on it unless its fix superseded that commit, or a capture names a commit `ranOn` does not.

#### Scenario: Base run without a before

- **WHEN** a scenario declares it ran on the base and the head, and its only capture is one image of both, recorded as `after` on the head
- **THEN** nothing is posted, and the report names the scenario, the base and the missing `before`

#### Scenario: Head run without an after

- **WHEN** a scenario declares it ran on `abc1234`, which is not the base, and no capture taken on `abc1234` is an `after`
- **THEN** nothing is posted, and the report names the scenario and `abc1234`

#### Scenario: Capture on an undeclared commit

- **WHEN** a scenario declares only the head and holds a capture taken on the base
- **THEN** nothing is posted, and the report names the capture and its commit

#### Scenario: Commit a fix superseded

- **WHEN** a scenario declares the head `abc1234` and its fix `def5678`, with the failing capture on `abc1234` as `before` and the passing one on `def5678` as `after`
- **THEN** the record is valid

#### Scenario: Scenario that ran declares no commit

- **WHEN** a scenario with the verdict `passed` names no commit in `ranOn`, or a scenario `not run` names one
- **THEN** nothing is posted, and the report names the field

#### Scenario: Pre-existing scenario without the base

- **WHEN** a scenario with the verdict `pre-existing` does not name the base in `ranOn`
- **THEN** nothing is posted, and the report names the field and the base

#### Scenario: Pre-existing scenario that ran on the base only

- **WHEN** a scenario with the verdict `pre-existing` names only the base in `ranOn`
- **THEN** nothing is posted, and the report names the field and the base

#### Scenario: Flaky scenario declares its commits

- **WHEN** a scenario with the verdict `flaky` names no commit in `ranOn`
- **THEN** nothing is posted, and the report names the field

### Requirement: A mock QA wrote is declared

A scenario that ran against a mock QA wrote SHALL say so in the QA comment, naming what was mocked and the proposed follow-up task for a real one when the record holds it. A scenario that ran against the repository's own mocks SHALL name them too, without that warning.

#### Scenario: Mock written by QA

- **WHEN** a scenario ran against a payment service mock that QA wrote
- **THEN** its part of the comment says that the payment service was a mock QA wrote and is not committed

#### Scenario: Repository's mock

- **WHEN** a scenario ran against a mock the repository ships
- **THEN** its part of the comment names the mock and carries no warning

### Requirement: Pre-existing findings are marked

A scenario whose failure is the same on the base SHALL be shown in the QA comment as `pre-existing`, in the table and in its own part, with the base capture, the proposed follow-up task, and the finding thread's URL when the record holds it. It SHALL NOT be counted among the failed scenarios of the change.

#### Scenario: Fails the same on the base

- **WHEN** a scenario fails on the head and fails the same way on the base
- **THEN** the table shows `pre-existing` for it, the head counts it apart from the failed ones, and its part names the proposed follow-up task

#### Scenario: Finding of the change

- **WHEN** a failed scenario holds a finding with the thread `https://github.com/o/r/pull/9#discussion_r7`
- **THEN** its part of the comment holds that URL

### Requirement: Flaky scenarios are marked

A scenario that failed and passed every repeat of another teammate's reproduction SHALL be shown in the QA comment as `flaky`, in the table and in its own part, with the capture of its failing run, how many repeats passed and the proposed follow-up task. The head SHALL count it apart from the passed and the failed scenarios.

#### Scenario: Flaky scenario in the comment

- **WHEN** the record holds eleven passed scenarios and one flaky scenario whose three repeats passed
- **THEN** the head counts `11 passed · 1 flaky`, its row and its part are marked `flaky`, and its part shows the capture of its failing run, that 3 of 3 repeats passed, and the proposed follow-up task

### Requirement: A flaky scenario's record holds its failing run and its repeats

A flaky scenario SHALL hold at least one capture of its failing run, marked `failing`; its `repeats`, the number of repeat runs, at least one, and how many failed, which SHALL be none; and the proposed follow-up task in `finding.followUp`. No scenario of another verdict SHALL carry `repeats` or a capture marked `failing`. The mode SHALL refuse a record that breaks this, publishing nothing and naming the scenario.

#### Scenario: Valid flaky scenario

- **WHEN** a flaky scenario declares the head in `ranOn`, holds its failing capture taken on the head as `after`, three repeats with none failed and a proposed follow-up task
- **THEN** the record is valid

#### Scenario: Flaky scenario without its failing run

- **WHEN** a flaky scenario holds no capture marked `failing`
- **THEN** nothing is posted, and the report names the scenario and the failing run

#### Scenario: Flaky scenario without its repeats

- **WHEN** a flaky scenario holds no `repeats`, or `repeats` with no run
- **THEN** nothing is posted, and the report names the scenario's `repeats`

#### Scenario: Repeat that failed

- **WHEN** a flaky scenario's `repeats` says one of three repeats failed
- **THEN** nothing is posted, and the report says that a repeat that fails makes the scenario failed

#### Scenario: Flaky scenario without a follow-up

- **WHEN** a flaky scenario holds no `finding.followUp`
- **THEN** nothing is posted, and the report names the field

#### Scenario: Repeats on another verdict

- **WHEN** a passed scenario carries `repeats`, or a failed one a capture marked `failing`
- **THEN** nothing is posted, and the report names the field

### Requirement: A QA skip publishes a short comment

For a QA skip, the QA comment SHALL hold the head, with the commit and the words `QA skip`, the reason (the change cannot reach its end user, or what it reaches cannot be run on this machine), the justification, and what is missing when something is. It SHALL hold no table and no scenario, and SHALL upload nothing.

#### Scenario: Change that cannot reach the end user

- **WHEN** the record is a QA skip justified file by file
- **THEN** the comment names the reason and lists each file with its justification

#### Scenario: Cannot be run on this machine

- **WHEN** the record is a QA skip because no mobile simulator is configured
- **THEN** the comment names the reason and says what is missing

### Requirement: A partial QA skip says what was left out

When part of the plan was left out because a tool it needs is out of scope, undecided or not configured, the QA comment SHALL show the scenarios that ran as any other and SHALL show each scenario left out with the verdict `skipped`, in the table and under a heading of its own, with what is missing and why it is not there. The head SHALL count them apart. `skipped` is not `not run`, which is a verdict with no QA evidence.

#### Scenario: One scenario needs a tool that is not configured

- **WHEN** three scenarios ran and a fourth was left out because no terminal recorder is configured
- **THEN** the comment shows the three, shows the fourth as `skipped` naming the terminal recorder, and the head counts one skipped

#### Scenario: Skipped scenario needs no evidence

- **WHEN** the record holds a scenario with the verdict `skipped`, what is missing, and no QA evidence
- **THEN** the record is valid and the comment is published

### Requirement: Attachments are uploaded with the comment

Every image, GIF and video of the QA comment SHALL be uploaded as a GitHub attachment in the one command that posts the comment, `gh pr comment --attach`, with the `gh` account of the machine. An evidence file SHALL NOT be committed to any branch and SHALL NOT be hosted anywhere else. An image SHALL carry an alternative text that names its scenario.

#### Scenario: Screenshot and video

- **WHEN** the record holds two screenshots and one video
- **THEN** one `gh pr comment` command attaches the three files and posts the comment, and the comment's references point at the uploaded assets

#### Scenario: Nothing committed

- **WHEN** the mode has published the comment
- **THEN** the workspace branch holds no new commit and no evidence file

#### Scenario: Old gh

- **WHEN** the machine's `gh` is older than 2.99.0
- **THEN** nothing is posted, the report names the version it needs, and the mode exits with code 3

### Requirement: Attachment limits are checked before upload

Before it uploads anything, the mode SHALL refuse an image or a GIF over 10 MB, a video over the repository's limit, a file of a type GitHub does not attach, more than 50 attachments, and a body over GitHub's comment limit. A refusal SHALL publish nothing and SHALL name each file, its size and the limit it breaks. No file SHALL be dropped, shrunk or converted silently.

#### Scenario: GIF too large

- **WHEN** the record names a GIF of 14 MB
- **THEN** nothing is uploaded or posted, the report names the file, 14 MB and the limit of 10 MB, and the mode exits with code 3

#### Scenario: Video on a Free plan

- **WHEN** the repository's owner is on a Free plan and the record names a video of 25 MB
- **THEN** nothing is posted and the report names the file and the limit of 10 MB

#### Scenario: Several files over the limit

- **WHEN** two images are over 10 MB
- **THEN** the report names both

### Requirement: Evidence shows synthetic data only

QA evidence SHALL hold synthetic data only. A capture that shows a secret, personal data, an absolute path or a detail of the machine SHALL NOT be uploaded: the record marks it withheld, and the QA comment describes in words what it showed and gives the reason. The mode SHALL also reject, publishing nothing, a comment whose text contains the home directory of the machine.

#### Scenario: Capture withheld

- **WHEN** the verdict check refused a screenshot that shows an account's e-mail address and the record marks it withheld with a description
- **THEN** the file is not uploaded, and the scenario's part holds the description and the reason in place of the image

#### Scenario: Home directory in a transcript

- **WHEN** a terminal transcript in the record contains the absolute path of a file under the home directory
- **THEN** nothing is uploaded or posted, the report names the scenario and the rule, and the mode exits with code 3

#### Scenario: Withheld capture with no description

- **WHEN** the record marks a capture withheld and gives no description or no reason
- **THEN** nothing is posted and the report names the field

### Requirement: Publishing the QA comment is idempotent

Running the mode again for an attempt whose QA comment is on the pull request SHALL post no second comment and upload nothing. When that comment's marker holds the digest of the current record, the mode SHALL exit with code 0. When the digest differs, the mode SHALL change nothing and exit with code 3, reporting that the published comment shows another record.

#### Scenario: Mode run twice

- **WHEN** the mode runs twice in a row on the same record
- **THEN** the second run uploads and posts nothing, and exits with code 0

#### Scenario: Run cut short

- **WHEN** the mode stopped after posting the comment and before writing its receipt
- **THEN** the next run finds the comment by its marker, posts nothing and writes the receipt

#### Scenario: Record changed after publishing

- **WHEN** the mode runs after `qa.json` changed and the attempt's comment is already published
- **THEN** no comment is added or edited, no receipt is written for the new record, and the mode exits with code 3

#### Scenario: Comment of an earlier attempt

- **WHEN** the mode runs for attempt 2 and the pull request holds the QA comment of attempt 1
- **THEN** a new comment is published for attempt 2 and the earlier one is left as it is

### Requirement: The QA comment is read back and leaves a receipt

After publishing, the mode SHALL read the pull request's comments back and check that the QA comment is among them with its marker and every attachment the record expects. Only then SHALL it write `qa-published.json` in the attempt's directory, holding the attempt id, the pull request, the comment's URL, the digest of the `qa.json` it published, and the time. The guard on leaving `qa` reads this receipt.

#### Scenario: Receipt written

- **WHEN** the comment is published and read back with its three attachments
- **THEN** `qa-published.json` names the pull request, the comment's URL and the digest of the record

#### Scenario: Comment not found on read-back

- **WHEN** the comments read back do not hold the QA comment
- **THEN** no receipt is written and the mode exits with code 3

#### Scenario: Receipt of a QA skip

- **WHEN** the short comment of a QA skip is published and read back
- **THEN** the receipt is written as for any QA comment

### Requirement: A failed upload is reported

When the upload or the post fails, the mode SHALL report the failed command and its reason, write no receipt and exit with code 3. It SHALL NOT report as published a comment that is missing, or one that is on the pull request without an attachment the record expects, and SHALL NOT post the comment's text without its attachments as a fallback.

#### Scenario: Upload refused

- **WHEN** `gh` fails to upload an attachment because the token cannot upload
- **THEN** no comment is posted, the report names the failed command, no receipt is written, and the mode exits with code 3

#### Scenario: Attachment missing on read-back

- **WHEN** the comment is read back and one expected attachment is not in it
- **THEN** no receipt is written, the comment stays as it is and no run posts another for the attempt, the report names the scenario whose evidence is missing and says that only discarding the attempt recovers, and the mode exits with code 3

### Requirement: Publishing the QA comment changes nothing else of the pull request

The mode SHALL NOT mark the pull request ready for review, SHALL NOT approve or request changes on it, and SHALL NOT edit or delete any other comment of it.

#### Scenario: Draft kept

- **WHEN** the mode runs on a draft pull request
- **THEN** the pull request is still a draft and its other comments are unchanged

### Requirement: The logbook entry links to the QA comment

The logbook entry of a `qa` or `wrap-up` attempt with a `qa-published.json`, or of a `qa` attempt with a recorded transition, SHALL hold its QA comment's URL. Log mode SHALL reject the entry, publishing nothing, when the body does not hold the URL `qa-published.json` records, or when a `qa` attempt has a recorded transition and no `qa-published.json`. Otherwise, as for a blocked attempt whose QA comment mode failed or a wrap-up that skipped its replay, the entry SHALL be published unlinked.

#### Scenario: Entry with the link

- **WHEN** log mode runs for a `qa` attempt whose body holds the URL in `qa-published.json`
- **THEN** the entry is published

#### Scenario: Entry without the link

- **WHEN** the body of a `qa` attempt's entry does not hold the QA comment's URL
- **THEN** nothing is published, the report names the rule, and the mode exits with code 3

#### Scenario: Entry before the QA comment

- **WHEN** log mode runs for a `qa` attempt that has a recorded transition and no `qa-published.json`
- **THEN** nothing is published and the report names the missing receipt

#### Scenario: Blocked attempt whose QA comment failed

- **WHEN** log mode runs for a `qa` attempt that has no recorded transition and no `qa-published.json`
- **THEN** the entry is published without the link

#### Scenario: Wrap-up entry with the link

- **WHEN** log mode runs for a `wrap-up` attempt that has a `qa-published.json`, and the body does not hold the URL it records
- **THEN** nothing is published, the report names the rule, and the mode exits with code 3

#### Scenario: Wrap-up quiet round without a replay

- **WHEN** log mode runs for a `wrap-up` attempt that has a recorded transition and no `qa-published.json`, because it skipped its replay
- **THEN** the entry is published without the link

### Requirement: A wrap-up replay publishes a QA comment of its own

A `wrap-up` attempt that replays QA scenarios SHALL publish their results in a QA comment of its own, under every rule of a QA comment: one per attempt, its hidden marker naming the attempt, idempotency, read-back, and the receipt `qa-published.json` in that wrap-up attempt's directory. A receipt SHALL count only for the attempt it names. The mode SHALL leave the QA's comment, an earlier replay's comment and the pull request's readiness for review as they are.

#### Scenario: Replay published

- **WHEN** QA comment mode runs for the started attempt `linear:DOT-121:wrap-up:1`, whose `qa.json` holds two replayed scenarios, on a pull request that is ready for review
- **THEN** the pull request gains one QA comment whose hidden marker names `linear:DOT-121:wrap-up:1`, `qa-published.json` is written in that attempt's directory, and the pull request is still ready for review

#### Scenario: QA's comment kept

- **WHEN** the pull request holds the QA comment of `linear:DOT-121:qa:2` and the mode runs for `linear:DOT-121:wrap-up:1`
- **THEN** a new comment is published for the wrap-up attempt, and the QA's comment is left as it is

#### Scenario: Receipt of another attempt

- **WHEN** a guard reads the replay receipt of `linear:DOT-121:wrap-up:2`, and only `linear:DOT-121:qa:2` and `linear:DOT-121:wrap-up:1` have a `qa-published.json`
- **THEN** the replay of `linear:DOT-121:wrap-up:2` counts as not published

### Requirement: The record of a replay

The record of a replay SHALL be the `qa.json` of the wrap-up attempt, with the schema of a QA's record but holding only the replayed scenarios, each under its id and title in the QA plan. It SHALL also name the last QA comment before it, the QA's or an earlier replay's, the commit that comment tested, and for each scenario the later commits that changed its behaviour. The mode SHALL refuse, publishing nothing, a replay record that lacks one of these, holds no scenario or is a QA skip.

#### Scenario: Record of a replay

- **WHEN** a wrap-up attempt replays `s2` and `s5` of the QA plan, whose QA comment tested `abc1234`, after commit `def5678` changed their behaviour
- **THEN** its `qa.json` holds `s2` and `s5` only, names that QA comment and `abc1234`, and names `def5678` for each of the two scenarios

#### Scenario: Replayed scenario with no later commit

- **WHEN** a replayed scenario of the record names no later commit that changed its behaviour
- **THEN** nothing is uploaded or posted, the report names the scenario and the field, and the mode exits with code 3

#### Scenario: Replay with no scenario

- **WHEN** the `qa.json` of a wrap-up attempt holds no replayed scenario, or is a QA skip
- **THEN** nothing is posted, and the report says that a skipped replay publishes no QA comment

### Requirement: A replay shows what changed since the QA

The head of a replay's QA comment SHALL name the stage `wrap-up` with its emoji, the attempt number, the commit the replay ran on, a link to the QA comment it replays and the commit that comment tested. Each replayed scenario's row and part SHALL name the later commits that changed its behaviour. A scenario of the QA plan that was not replayed SHALL be neither shown nor counted.

#### Scenario: Head of a replay

- **WHEN** the replay of `s2` and `s5` ran on `9f8e7d6`, and the QA comment it replays tested `abc1234`
- **THEN** the comment's head names `wrap-up`, `9f8e7d6` and `abc1234`, links that QA comment, and counts two scenarios

#### Scenario: Commit that changed a scenario

- **WHEN** commit `def5678` of the external review changed the behaviour of `s2`
- **THEN** the row and the part of `s2` name `def5678`

### Requirement: A skipped replay says why

A `wrap-up` attempt that replays no scenario SHALL write no `qa.json` and publish no QA comment. Its stage summary and its logbook entry SHALL say that the replay was skipped and why, naming the commit the last QA comment tested: no later commit changed the behaviour of a scenario of the QA plan, or the QA was a QA skip.

#### Scenario: Only documentation changed

- **WHEN** the commits after `abc1234`, which the last QA comment tested, change only `README.md`
- **THEN** no QA comment is published, and the logbook entry says the replay was skipped, names `abc1234`, and says no later commit changed a scenario's behaviour

#### Scenario: QA was a QA skip

- **WHEN** the task's QA ended as a QA skip
- **THEN** no QA comment is published, and the stage summary says the replay was skipped because the QA was a QA skip

### Requirement: A failed replayed scenario is a finding of the wrap-up

A replayed scenario whose verdict is `failed` SHALL be a finding in the wrap-up attempt's `findings.json`, reproduced by the scenario's steps and QA evidence, and triaged, refuted and fixed as any finding of the round. Its finding thread's folded trace SHALL hold the scenario's id, its steps and the commit it failed on, and its part of the QA comment SHALL hold the thread's URL when the record holds it.

#### Scenario: Replayed scenario fails

- **WHEN** the replayed scenario `s2` fails on `9f8e7d6`
- **THEN** the wrap-up attempt's `findings.json` holds a finding reproduced by the steps of `s2`, and the QA comment shows `s2` as failed

#### Scenario: Failure fixed in the round

- **WHEN** `s2` failed on `9f8e7d6` and passed on the fix `1a2b3c4`
- **THEN** the QA comment shows the failing capture as `before` and the passing one as `after`, naming `1a2b3c4`, and the finding's thread is published resolved
