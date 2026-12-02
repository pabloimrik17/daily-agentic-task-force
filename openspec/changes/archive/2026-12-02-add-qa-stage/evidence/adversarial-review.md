# Adversarial review of `add-qa-stage`

The record of the findings of the adversarial review of this change's branch, `feature/add-qa-stage`, pull request #131, run on 2 December 2026. It holds every reported finding with its severity, its destination and reason, the refutation's outcome and its reproduction, and, for a fixed finding, its commit and its fix check verdicts.

## Parameters

- Subject: the committed work from `9a2902f`, the merge base with `main`, to `4a8910b`.
- References: this change's proposal, design, specs and tasks, and pull request #131.
- Report: the review team, tier L as measured. `walkthrough`, `code-review` (level xhigh), `coderabbit`, `tests-lens` and `security-review` ran; `codex` was skipped: its model is not supported with a ChatGPT account. `security-review` reported nothing. No second report follows the fixes.
- Severity scale: `CRITICAL`, `WARNING` and `SUGGESTION`. The floor is `CRITICAL`.
- Later reviews: none.
- A human follows the review.
- Scope, chosen by the human: every `CRITICAL` and `WARNING` finding is fixed unless the refutation shows it does not hold, and every `SUGGESTION` goes to a proposed follow-up task.

## Finding triage

Shown to the human before any refutation; they kept every destination and settled the doubts below. Each finding names the reported findings it comes from, each with the severity its reviewer gave it; a finding with a `CRITICAL` source is at the floor.

| Finding | From | Statement | Destination | Reason |
| --- | --- | --- | --- | --- |
| T1 | code-review-1 (CRITICAL), coderabbit-6 (WARNING) | Publish mode resolves a thread addressed to QA whose linked entry is refuted while its scenario ended `skipped`, `not run` or `pre-existing` (`publish/qa.ts:82`); the spec resolves it only when refuted because its scenario passed. | fix | At or above the floor. |
| T2 | code-review-2 (CRITICAL), coderabbit-3, its recovery half (WARNING); doubt code-review-15 | A posted QA comment whose read-back misses an attachment leaves the attempt unable ever to write its receipt, and no recovery is specified (`qa-comment/mode.ts:371`). | fix | At or above the floor. The human decided (doubt code-review-15) that only discarding the attempt recovers: the fix makes the report and the prompt say so plainly, and no superseding comment is posted. |
| T3 | coderabbit-3, its retry half (WARNING) | A retry with the same digest must not succeed only because the comment's marker exists; attachments must be validated again. | fix | Below the floor, a concrete rule of the publication. code-review-2's trace says a rerun re-verifies the attachments; the refutation decides. |
| T4 | code-review-3 (CRITICAL) | Findings the verification passes on to QA, under the heading `QA` of its stage summary, are never read by the QA plan (`stages/qa/prompt.ts:246`). | fix | At or above the floor. |
| T5 | code-review-4 (CRITICAL) | With the workspace outside the home directory and the state under it, every comment with file evidence is refused as showing the home directory (`qa-comment/limits.ts:199`). | fix | At or above the floor. |
| T6 | code-review-5 (CRITICAL), coderabbit-2 (WARNING) | An evidence file can point outside the evidence directory through a symlink and be uploaded publicly (`qa-comment/mode.ts:328`, spec `qa-evidence/spec.md:25`). | fix | At or above the floor. |
| T7 | code-review-6 (CRITICAL), coderabbit-7 (WARNING) | A failed read of the owner's plan (`orgs/<login>`, or `GET /user` with an installation token) fails QA comment mode instead of falling back to the 10 MB video limit (`pull-request/github.ts:865`). | fix | At or above the floor. |
| T8 | code-review-7 (CRITICAL) | For a QA attempt, the exact-match fallback looks only at threads a code review published (`publish/plan.ts:93`). | fix | At or above the floor. |
| T9 | code-review-8 (CRITICAL), coderabbit-16 (WARNING) | Prompt step 7 says an all-passing record holds no finding, contradicting the linked entry every open thread passed on to QA needs (`stages/qa/prompt.ts:209`). | fix | At or above the floor. |
| T10 | walkthrough-1 (WARNING), coderabbit-11 (WARNING) | The QA prompt's "base of the pull request" is the repository's default branch (`stages/qa/read.ts:35`), so a pull request on another branch runs its "before" on the wrong one. | fix | Below the floor; a wrong base gives wrong before/after verdicts. |
| T11 | coderabbit-1 (WARNING), coderabbit-10 (WARNING) | A whole-stage QA skip records no scenario and no entry, yet an open thread passed on to QA needs a linked entry with a scenario (`stages/qa/prompt.ts:272`, spec `finding-threads/spec.md:43`). | fix | Below the floor; the stage cannot close today. The human decided: a whole-stage skip does not stand while a thread passed on to QA is open, and the attempt blocks. |
| T12 | coderabbit-4, coderabbit-14, coderabbit-18, coderabbit-20 (WARNING) | Leaving `qa` checks the receipt's digest against `qa.json`, not the record's commit against the head, so a commit pushed after the QA comment leaves with evidence of an earlier head (`transition/receipt.ts:152-156`, `guards.ts:82`). | defer | Below the floor. The fix needs deciding which commits count as tested (the plan's head and each fix commit), beyond this round. |
| T13 | coderabbit-5 (WARNING) | Asks whether `answeredForQa` changes an open finding linked to a thread addressed to `external-review`. | dismiss | Below the floor; the subject contradicts it: `publish/qa.ts:99` returns the publication unchanged unless the thread is addressed to QA. |
| T14 | coderabbit-8 (WARNING) | A `pre-existing` scenario that ran on the base only passes validation: nothing requires its run on the head (`qa-comment/record.ts:470`). | fix | Below the floor; a pre-existing verdict without a head run proves nothing about the change. |
| T15 | coderabbit-9 (WARNING) | Asks whether the QA command for an agent end user loads the person's own plugins. | dismiss | Below the floor; the subject contradicts it: `evidence/qa-verification.md:207`, the init record of a run with `--setting-sources project,local --strict-mcp-config --plugin-dir` lists only `sbx-greeter@inline` and built-in plugins, and no MCP server. |
| T16 | coderabbit-12 (WARNING) | Captures taken after the verdict check (a fix check's, or a blocked attempt's) are never screened for secrets or machine details before publication (`stages/qa/prompt.ts:320`). | fix | Below the floor; a capture can reach a public comment unscreened. |
| T17 | coderabbit-13 (WARNING) | An acceptance criterion the head does not meet, failing the same on the base, is both the task's and pre-existing; the prompt lets it be deferred (`stages/qa/prompt.ts:176`, `:335`). | fix | Below the floor; a task could leave QA without meeting its own criterion. |
| T18 | coderabbit-15 (WARNING) | A fix check's capture must name the fixed head, but the fix is committed only after its check accepts it (`stages/qa/prompt.ts:414`). | fix | Below the floor; the published capture names a commit that does not exist yet or the wrong one. |
| T19 | coderabbit-17 (WARNING) | QA's `refutation.reproduction` is described as a scenario id, steps and a commit (`stages/qa/prompt.ts:386`), while the shared record shape shows a test path string. | fix | Below the floor; the prompt and the shape disagree on what the string holds. |
| T20 | coderabbit-19 (WARNING) | `qa.json` is read twice when leaving `qa`, once for the digest and once for the verdicts (`transition/receipt.ts:131-132`). | fix | Below the floor; the refutation decides whether any writer can race it. |
| T21 | walkthrough-3 (WARNING); doubt walkthrough-5 | `linkedFault`'s comment says a flaky scenario's entry is refuted, hiding the deferral of a surviving finding whose scenario ended flaky (`publish/qa.ts:31-45`). | fix | Below the floor. Doubt walkthrough-5 is answered by the references: `finding-threads/spec.md:100` and its scenario "Deferred with a flaky scenario" allow both paths. |
| T22 | tests-lens-1 (WARNING) | No publish test reaches a doubt or a dismissed entry linked to a thread addressed to QA (`publish/qa.ts:76-84`). | fix | Below the floor; a spec rule with no test. |
| T23 | tests-lens-2 (WARNING) | QA comment mode's lock and its `commentRecords` and `ownerPlan` failures are untested (`qa-comment/mode.ts:170-201`). | fix | Below the floor; the guard against a double post has no test. |
| T24 | tests-lens-3 (WARNING) | The draft check's read failures are untested (`stages/qa/read.ts:19-45`). | fix | Below the floor. Runs after T10, which changes the read it tests. |
| T25 | walkthrough-2 (SUGGESTION) | The comment on failed scenarios reads as a contradiction (`transition/receipt.ts:138-139`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T26 | walkthrough-4 (SUGGESTION) | ADR 0007 states the same consequence twice (`docs/adr/0007-…md:26-35`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T27 | code-review-9 (SUGGESTION) | QA comment mode requires gh 2.99.0 even when the comment attaches nothing (`qa-comment/mode.ts:276`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T28 | code-review-10 (SUGGESTION) | An evidence path with `\|` breaks the table cell it is shown in (`qa-comment/format.ts:155`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T29 | code-review-11 (SUGGESTION) | Nothing checks an evidence item's `kind` against its file extension (`qa-comment/limits.ts:106`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T30 | code-review-12 (SUGGESTION) | The 65,536-character limit is checked before gh rewrites references into longer asset URLs (`qa-comment/limits.ts:146`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T31 | code-review-13 (SUGGESTION) | A stale-digest refusal reports the posted comment as not published (`qa-comment/mode.ts:215`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T32 | code-review-14 (SUGGESTION); doubt code-review-16 | External review lists only the code review's threads as earlier decisions, not QA's (`stages/external-review/prompt.ts:230`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. The human decided (doubt code-review-16) that external review should treat QA's threads as earlier decisions, so the finding holds as stated. |
| T33 | tests-lens-5 (SUGGESTION) | Any `stat` error on an evidence file is reported as a missing file (`qa-comment/mode.ts:325-333`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |
| T34 | tests-lens-6 (SUGGESTION) | The forbidden-call assertion of "Draft kept" cannot fail (`qa-comment/mode.test.ts:557-568`). | defer | Below the floor; SUGGESTION, deferred by the scope the human chose. |

## Doubts

| Doubt | Question | Outcome |
| --- | --- | --- |
| walkthrough-5 | What a flaky scenario means for a surviving finding. | Answered by the references: `finding-threads/spec.md:100` and its scenario "Deferred with a flaky scenario" allow both paths; joins T21. |
| walkthrough-6 | Whether `repeats.failed` should exist when it must be 0 (`qa-comment/record.ts:72-77`). | The human keeps it: it records the outcome of the repeat check. |
| walkthrough-7 | Whether log mode should publish a QA entry without its link for any attempt with no transition, not only a blocked one (`logbook/qa-link.ts:42-54`). | The human keeps it as it is: log mode runs after the transition or on a block. |
| code-review-15 | Which recovery is meant after a posted comment fails its read-back. | The human decided: only discarding the attempt; steers T2. |
| code-review-16 | Whether external review should treat QA's threads as earlier decisions. | The human decided: yes; T32 holds as stated. |
| tests-lens-4 | Whether the reconcile line should say that `qa.json` cannot be read (`qa-comment/announce.ts:46-57`). | The human keeps the silence: the transition and QA comment mode already refuse such a record with its reason. |

## Refutation

Eight fresh teammates, none of them a reporter, tried to refute the 32 findings sent to fix or to defer, by area. T13 and T15 were dismissed and not refuted. A finding survives only with its reproduction: a test that fails because of it, or the exact text it contradicts or misses beside the place that does so. Each reproduction test was removed from the working tree once recorded here; the test of a finding left unfixed never comes back.

| Finding | Destination | Outcome | Reproduction | Reason |
| --- | --- | --- | --- | --- |
| T1 | fix | survived | test `plugins/autonomous/src/publish/qa-refuted-without-passed-scenario.test.ts` ("a QA's refuted entry whose scenario never passed, linked to a thread addressed to QA > does not resolve the thread when the scenario ended skipped", "a QA's refuted entry whose scenario never passed, linked to a thread addressed to QA > does not resolve the thread when the scenario ended not run", "a QA's refuted entry whose scenario never passed, linked to a thread addressed to QA > does not resolve the thread when the scenario ended pre-existing"); text in the appendix | parseFindingsRecord (with the QA reporters prepare.ts:66 passes) accepts a refuted entry whose scenario is skipped, not run or pre-existing, unaccountedForQa raises no fault for it, and planEntries plans its for=qa thread `resolved` (stateFor, publish/qa.ts:79-82, tests only refutation.outcome). The spec resolves such a thread for a refuted entry only when it is "refuted because its scenario passed with QA evidence" (finding-threads spec.md:62, scenario at spec.md:150), and the QA prompt says the same (stages/qa/prompt.ts:391), so the thread of a finding QA never tried is closed. Fix in one line: require entry.scenario?.verdict === "passed" for the refuted branch, or refuse the record. |
| T2 | fix | survived | test `plugins/autonomous/src/qa-comment/qa-comment-read-back-recovery.test.ts` ("A posted QA comment that failed its read-back > names discarding the attempt as the only recovery, on the first run and on a rerun"); text in the appendix | The attempt is stuck: after a post whose read-back misses an attachment, every rerun on the same qa.json goes attemptComment -> keep -> verified and is refused the same way without posting (mode.ts:196-197, 368-371). The prompt sends this case to onFailure (stages/qa/prompt.ts:419), the blocked path (AFK) or 'tell the human what it reported' (HITL). The blocked path keeps the attempt for a human to decide (openspec-stage.ts:196), and qa-stage spec.md:576 says a new attempt publishes its own comment. But the read-back refusal (mode.ts:385-387, 394-396) names no recovery, unlike the stale-digest refusal (mode.ts:218: 'or discard the attempt'), and so does qa-evidence spec.md 'Attachment missing on read-back'. Both onFailure branches only relay that silence, so nothing states that discarding is the only recovery. |
| T3 | fix | refuted | test `plugins/autonomous/src/qa-comment/qa-comment-retry-revalidates-attachments.test.ts` ("A rerun with the same digest checks the attachments again > does not accept the attempt's comment for its marker alone when an attachment is missing"); text in the appendix | A rerun does not accept the comment for its marker alone: keep() calls verified(), which runs missingAttachments on the body it read (mode.ts:213-222, 363-372). My passing test posts with one reference left, then reruns: the rerun is not-evaluable with write unconfirmed and 'still references evidence/login.mp4 instead of an uploaded asset', posts once in all and writes no receipt. The existing test mode.test.ts:539-553 ('A comment found with fewer uploaded assets than attachments leaves no receipt') covers the same path with a same-digest comment already there, and passes. |
| T4 | fix | survived | `plugins/autonomous/src/stages/qa/prompt.ts:246`: "- one scenario per finding passed on to QA, listed under "${PASSED_ON}" in the section "${THREADS_TITLE}", and per finding under the heading `QA` of the code review's stage summary, among the comments;" — contradicts `plugins/autonomous/src/stages/verify/prompt.ts:168`: "- Later reviews: code review, under the heading `Code review` in the stage summary, and QA, under the heading `QA`. A finding that belongs to either goes to it whatever its severity, ..."; `plugins/autonomous/src/stages/verify/prompt.ts:169`: "- Record: `${findings}` ... It stays outside the repository and every tracker: never commit it and never post it."; `plugins/autonomous/src/stages/code-review/prompt.ts:254`: "- Findings passed on: add to the finding triage ... the open threads listed under "Findings passed on to code review" ... and the findings under the heading `Code review` of the verification's stage summary, among the comments."; `openspec/changes/add-qa-stage/specs/qa-stage/spec.md:114`: "The prompt SHALL tell the agent to write a QA plan before it runs anything: one scenario per acceptance criterion of the definition, one per scenario of the proposal that the end user perceives, one per finding passed on to QA, and a mandatory exploratory pass around the change." | The verification passes QA's findings only under the heading `QA` of its stage summary and posts no thread (verify/prompt.ts:168-169), and the code review forwards only the verification's `Code review` heading (code-review/prompt.ts:254). So these findings never arrive as `for=qa` threads or in the code review's `QA` heading. The QA plan's sources (prompt.ts:246) and WEIGH (prompt.ts:471) name only the code review's `QA` heading, so the plan needs no scenario for them, which breaks spec qa-stage:114. |
| T5 | fix | survived | test `plugins/autonomous/src/qa-comment/home-outside-workspace-reference.test.ts` ("QA comment with the workspace outside the home directory > publishes a clean record whose evidence lives in a state directory under the home directory"); text in the appendix | referenceOf (mode.ts:226-228) builds each body reference with path.relative from the workspace (fixture: /home/me/...) to the attempt directory; when the state directory is under the home directory and the workspace is not, the reference climbs to / and back down through the home directory, and homeFaults (limits.ts:199) refuses a clean record. The default state directory is under HOME (attempts/state.ts:50, join(home, ".local", "state", "autonomous")), so only a workspace outside HOME is needed. |
| T6 | fix | survived | test `plugins/autonomous/src/qa-comment/evidence-symlink-escape.test.ts` ("An evidence file resolved outside the evidence directory publishes nothing > refuses an evidence file that is a symlink to a file outside the evidence directory", "An evidence file resolved outside the evidence directory publishes nothing > refuses an evidence directory that is a symlink to a directory outside the attempt"); text in the appendix | evidencePath (record.ts:223-237) checks only the path text and statFiles (mode.ts:328) uses stat, which follows symlinks, so evidence/login-after.png pointing at a private file outside the attempt (or evidence/ itself pointing outside) passes every check and is handed to commentAttached for upload. This contradicts spec qa-evidence/spec.md:25, which says a record naming an evidence file outside the attempt's evidence directory SHALL publish nothing. |
| T7 | fix | survived | test `plugins/autonomous/src/pull-request/owner-plan-account-read-fails.test.ts` ("knows no plan when the organization's account read fails", "knows no plan when the token cannot read its own user account"); text in the appendix | readOwnerPlan (github.ts:863-866) returns the error of a failed account read, though the port contract says "plan is null when unreadable" (port.ts:110) and the README says "When GitHub does not show the owner's plan, the mode applies the 10 MB limit and says so" (README.md:2910). videoLimit (mode.ts:312-314) passes that error on, so prepareBody refuses (exit 3) for any record with a video. The org/SAML trigger stands on its own; the installation-token trigger is weaker, since the spec and README only name "the gh account of the machine" (qa-evidence/spec.md:277, README.md:2893) and no token contract covers installation tokens. |
| T8 | fix | refuted | — | The code follows the reference exactly: openspec/specs/finding-threads/spec.md:208 says an unlinked entry continues "an open or resolved thread a code review published", a requirement add-qa-stage does not modify, and README.md:2508-2510 says the same ("it continues a thread a code review published"). The branch does not touch exactMatch or publishedByCodeReview (git diff 9a2902f 4a8910b -- publish/plan.ts only adds answeredForQa). A QA attempt continues its earlier attempt's threads by linking: stages/qa/prompt.ts:230 gives the session "those a QA published, open or resolved" with the node id "which a record entry's `thread` takes"; continuing a code review thread on an exact match is likewise what spec.md:208 prescribes, and spec.md:217 allows touching threads "a stage of the runner published". |
| T9 | fix | survived | `plugins/autonomous/src/stages/qa/prompt.ts:209`: "7. Run one round of the adversarial review on the scenarios that failed ... When every scenario passes its verdict check, the record holds no finding and no refutation runs; publish mode still runs on that record at the closing." — contradicts `plugins/autonomous/src/stages/qa/prompt.ts:383`: "Every open thread listed under "${PASSED_ON}" has one, linked to it, whatever its scenario showed: publish mode refuses a record that leaves one out."; `plugins/autonomous/src/stages/qa/prompt.ts:387`: "`none` for a refuted finding, such as a passed-on finding whose scenario passed with QA evidence."; `plugins/autonomous/src/publish/qa.ts:22-27`: "function unlinked(...) ... `the thread ${urlOf(thread)} is addressed to QA and no entry of the record links to it: link the entry of the scenario that tried it`"; `openspec/changes/add-qa-stage/specs/finding-threads/spec.md:43`: "The record of a `qa` attempt SHALL link one entry to every open thread carrying `for=qa`, naming the scenario of the QA plan that tried it. Publish mode SHALL publish nothing, naming each thread, when one has no entry." | Step 7 says that when every scenario passes, the record holds no finding. It makes no exception for open `for=qa` threads. The record section qualifies the empty case only at prompt.ts:379 ("When nothing failed and no thread is passed on to QA"). It requires a refuted entry (`none`) for a passed-on finding whose scenario passed (prompt.ts:383, :387). An agent that follows step 7 with an open `for=qa` thread writes `entries: []`, publish/qa.ts `unlinked` refuses it, and closing step 2 sends a successful QA to onFailure. |
| T10 | fix | survived | `plugins/autonomous/src/stages/qa/read.ts:35`: "const base = await readers.pullRequests.defaultBranch();  (stored as QaPullRequest.base, read.ts:15 `base: string; // the base branch`; failure reason read.ts:39 `cannot read the base branch of pull request #${number}`; rendered at prompt.ts:292 `run the scenario on the pull request's base, \`${read.base}\``)" — contradicts `openspec/changes/add-qa-stage/specs/qa-stage/spec.md:170`: "The prompt SHALL tell the agent to run a scenario on the pull request's base and on its head when the change alters something that already existed"; `openspec/changes/add-qa-stage/specs/qa-stage/spec.md:86`: "The instructions SHALL name the change, the pull request, its base and its head commit."; `openspec/specs/stage-logbook/spec.md:10`: "When that branch has an open pull request, the mode SHALL reuse it and open no other. Otherwise it SHALL push the branch and open a draft pull request against the repository's default branch."; `openspec/specs/review-team/spec.md:25`: "the merge base of `HEAD` with the base ref the caller gives or, when none is given, with the base of the branch's open pull request or, when there is none, with the repository's default branch." | draftCheck fills the field it documents and reports as the pull request's base from the repository's default branch, and the prompt tells the agent that value is the pull request's base for the before run. The obvious refutation (the plugin only opens PRs against the default branch) does not hold: pull-request mode reuses an already-open PR on the branch whatever its base (stage-logbook spec:10), and the repo itself separates the PR's base from the default branch (review-team/subject.ts:30-41 reads baseRefName; review-team spec:25). No failing test is given because neither PullRequest nor PullRequestState (pull-request/port.ts:134-146) carries the PR's base ref, so a test would have to invent the fix's API, and one suggested fix is a rename; the happy-path test (qa.test.ts:293-320) cannot tell the two apart since the fixture's default branch and READ.base are both "main". |
| T11 | fix | survived | `plugins/autonomous/src/stages/qa/prompt.ts:272`: "A QA skip still closes the stage, in the same order as a QA that ran: the record holds no scenario, the findings record no entry, and publish mode still runs on it; ..." — contradicts `plugins/autonomous/src/stages/qa/prompt.ts:383`: "Every open thread listed under "${PASSED_ON}" has one, linked to it, whatever its scenario showed: publish mode refuses a record that leaves one out."; `plugins/autonomous/src/stages/qa/prompt.ts:389`: "- `scenario`: the scenario of the QA plan that tried the entry, with its `id` and `steps` as `qa.json` names them ... Required for an entry linked to a thread passed on to QA"; `plugins/autonomous/skills/qa/SKILL.md:270`: "- A QA skip holds `skip` and no scenario"; `openspec/changes/add-qa-stage/specs/finding-threads/spec.md:43`: "The record of a `qa` attempt SHALL link one entry to every open thread carrying `for=qa`, naming the scenario of the QA plan that tried it." | With an open `for=qa` thread, a whole-stage skip must write an empty findings record (prompt.ts:272). It must also write an entry linked to the thread (:383) that names a qa.json scenario (:389), but a skip's qa.json holds no scenario (SKILL.md:270). The rules contradict each other, and no line says the attempt blocks, which is what the human decided. The code does not settle it either. Publish refuses the empty record only by accident (publish/qa.ts:22-29). It accepts a made-up linked entry whose scenario verdict is `skipped` (record.ts:85-92 allows it, and nothing cross-checks qa.json). When that entry is refuted, stateFor resolves the thread (qa.ts:78-83), so the skip stands and the thread closes without being tried. |
| T12 | defer | survived | test `plugins/autonomous/src/transition/qa-evidence-of-an-earlier-head.test.ts` ("leaving qa refuses a current QA comment whose commit tested is not the head"); text in the appendix | guardsOnLeaving("qa") returns no reason when qa.json names abc1234 as the commit tested, its receipt digest matches, and the workspace, origin branch and PR head are all 0ddba11. The qa guards compare only the receipt digest against qa.json bytes (qa-comment/receipt.ts:87) and the record's verdicts (transition/receipt.ts:152-156); nothing reads record.commit against HEAD or the PR head, and the guard deliberately reads no pull request (guards.test.ts 'Everything in place ... no pull request is read'). The spec defines 'current' only as digest equality (specs/autonomous-run/spec.md:594), so this is a gap the spec does not require closed. That is consistent with the defer destination; the merge answer's merge@<head> (transition/answer.ts:31) shows the codebase pins the head elsewhere. |
| T14 | fix | survived | test `plugins/autonomous/src/qa-comment/pre-existing-needs-head-run.test.ts` ("A pre-existing scenario ran on the head too > refuses a pre-existing scenario that ran on the base only"); text in the appendix | parseQaRecord accepts a `pre-existing` scenario with ranOn [BASE], one `before` on the base and a followUp: runFaults (record.ts:465-474) only checks head-side commits that are named, and baseFaults (record.ts:449-463) requires the base but never the head. Nothing later catches it: transition/receipt.ts failedScenarios filters only `failed`, and publish/record.ts deferredByQa reads only the verdict. Pre-existing means the failure shows on both commits (design D9, "A failure present on both is pre-existing"; qa-evidence spec:196, "fails on the head and fails the same way on the base"; qa-stage spec:429). The refusal list at qa-evidence spec:139 names only the base, so the spec has the same gap, and no contract allows a base-only run. format.test.ts:460-470 builds a base-capture-only pre-existing scenario but passes it straight to qaCommentBody, so a parser fix would not break it. |
| T16 | fix | survived | `plugins/autonomous/src/stages/qa/prompt.ts:318-320`: "Before the adversarial review starts, a teammate who ran no scenario tries to refute each passing verdict ... The same teammate refuses a capture that shows a secret, personal data, an absolute path or a detail of this machine ..." — contradicts `openspec/changes/add-qa-stage/design.md:73`: "- **Verdict check**, before publishing: each passing verdict against its evidence alone, and each capture for what must not be public."; `plugins/autonomous/skills/qa/SKILL.md:304-305`: "Before the QA comment mode runs, a teammate who ran no scenario tries to refute each passing verdict from its QA evidence alone, and checks every capture for what must not be public."; `plugins/autonomous/src/stages/qa/prompt.ts:340`: "Its fix check runs the scenario again on the fixed head and captures the "after", which the scenario's QA evidence gains."; `plugins/autonomous/src/stages/qa/prompt.ts:443`: "complete `qa.json` with where the QA stopped: each failing scenario with its QA evidence ... Then run `/autonomous:run --apply --qa-comment ${attempt}` once"; `plugins/autonomous/src/stages/qa/prompt.ts:400`: "Where it and this prompt's other sections differ, the other sections win." | The prompt runs the independent privacy check before the adversarial review starts (prompt.ts:318-320). Its own section overrides the skill's timing, "before the QA comment mode runs" (prompt.ts:400). So fix-check captures (taken later, :340) and the captures of an attempt blocked before step 6 (published by :443) never get the independent check that design D8 (design.md:73) puts before publishing. The QA comment mode checks only text for the home directory (qa-comment/limits.ts:177-189), never images. Only the agent's general rule (SKILL.md:171-176) is left. |
| T17 | fix | survived | `plugins/autonomous/src/stages/qa/prompt.ts:335`: "Severity scale: `CRITICAL` for an acceptance criterion the head does not meet, ... A finding that fails the same on the base goes to a proposed follow-up task whatever its severity." — contradicts `openspec/changes/add-qa-stage/design.md:80`: "A failure present on both is pre-existing: a proposed follow-up task, shown as such, not blocking. A failure only on the head, or an unmet acceptance criterion, is the task's: fixed or blocking, never deferred."; `plugins/autonomous/src/stages/qa/prompt.ts:176`: "One that fails on the head and not on the base, or an acceptance criterion the head does not meet, is the task's: fix it in this stage; ... One that fails the same on the base is pre-existing: defer it to a proposed follow-up task, ... it does not block the stage." | Step 8 (prompt.ts:176) gives an unmet acceptance criterion that fails the same on the base two outcomes. The severity scale (prompt.ts:335) settles it toward deferral: a `CRITICAL` (unmet criterion) that fails on the base goes to a follow-up task "whatever its severity". Design D9 (design.md:80) says an unmet acceptance criterion is never deferred. The code does not catch it either: deferredByQa accepts a deferred entry of any severity whose scenario is `pre-existing` (publish/record.ts:519-535). |
| T18 | fix | refuted | — | The prompt never asks for the pre-fix HEAD. It says the fix check's capture names "the fixed head" (prompt.ts:306), and the record is completed only at the closing, "When the fixes are committed and pushed" (prompt.ts:424), including "the 'after' of each accepted fix" (prompt.ts:419). By then the fix's commit exists, and it holds the tree the check accepted (prompt.ts:414). The QA comment mode refuses the misattribution the finding describes: when `finding.fix` is in `ranOn`, that commit needs a capture with the role `after` (qa-comment/record.ts:425-446), so labelling the fix-check capture with the old head fails validation. |
| T19 | fix | survived | `plugins/autonomous/src/stages/qa/prompt.ts:386`: "- `refutation`: a finding's reproduction is its scenario's id, its steps, and the commit it failed on." — contradicts `plugins/autonomous/src/stages/code-review/prompt.ts:303`: ""refutation": { "outcome": "survived" \| "refuted" \| "not-refuted", "reproduction": "test/x.test.ts \"name\"" \| null },"; `plugins/autonomous/src/publish/record.ts:196-201`: "throw new ParseError(`${at}.reproduction must be a string or null`); ... reproduction: value.reproduction === null ? null : nonEmpty(value, "reproduction", at),"; `plugins/autonomous/src/publish/format.ts:20-26`: "// reproduction is the scenario that tried it, its steps and the commit it ran on. function scenarioTrace({ scenario }) ... `scenario ${scenario.id} on ${scenario.commit}: ${steps}`" | The QA prompt renders the shared record example (recordJson, code-review/prompt.ts:303). That example shows `reproduction` as a test-path string, while QA's field text (prompt.ts:386) names three values, a scenario id, steps and a commit, and does not say what form they take. The validator takes only a string or null (record.ts:196-201). Publish already builds the folded trace from the entry's `scenario` (format.ts:20-26). So a structured `reproduction` is refused, and closing step 2 has no retry for publish (prompt.ts:427). No example assigns the three values. |
| T20 | fix | survived | test `plugins/autonomous/src/transition/qa-record-read-twice-on-leaving.test.ts` ("leaving qa judges the verdicts of the qa.json bytes whose digest its QA comment receipt names"); text in the appendix | qaCommentState reads qa.json to digest it (qa-comment/receipt.ts:87), then failedScenarios reads it again for the verdicts (transition/receipt.ts:144). The module reads without the run lock on the premise that 'a receipt that appears while they run can only make them pass' (transition/receipt.ts:2-4), and this case breaks that premise. The stage session or its teammates write qa.json with no lock, and nothing checks its digest again after the verdicts are read. The test swaps the published record (s6 failed) for a passed one between the two reads and the guard returns no reason; without the swap, a control run returns the 'failed scenario s6' reason. Fix: parse the verdicts from the same bytes that were digested. |
| T21 | fix | survived | `plugins/autonomous/src/publish/qa.ts:31-33`: "// What an entry linked to a thread addressed to QA lacks: the scenario that tried it, and a flaky // scenario's proposed follow-up task, which the reply names and only the entry's scenario holds, // the entry being refuted and published as `none`." — contradicts `openspec/changes/add-qa-stage/specs/finding-threads/spec.md:100`: "A `qa` attempt's record that defers a surviving finding SHALL name the scenario that tried it, and that scenario's verdict SHALL be `passed`, `flaky` or `pre-existing`."; `openspec/changes/add-qa-stage/specs/finding-threads/spec.md:109-110`: "WHEN a `qa` attempt's record defers a surviving `SUGGESTION` to a proposed follow-up task, and its scenario `s8` has the verdict `flaky` THEN its thread is published open as a deferred finding"; `openspec/changes/add-qa-stage/specs/qa-stage/spec.md:442-445`: "Below the floor, scenario flaky: WHEN a finding below the floor that fails only on the head survives, and the scenario that tried it ended `flaky` THEN it is fixed in this stage or deferred to a proposed follow-up task, beside the flaky scenario's own"; `plugins/autonomous/src/publish/qa.ts:40`: "return scenario.verdict === "flaky" && scenario.followUp === undefined"; `plugins/autonomous/src/publish/record.ts:519`: "const DEFERRABLE_VERDICTS: readonly Verdict[] = ["passed", "flaky", "pre-existing"];" | The comment presents every flaky entry linked to a for=qa thread as refuted and published `none`, with the reply naming scenario.followUp. A surviving finding deferred while its scenario ended flaky is allowed by the spec and by record.ts:519, and the check at qa.ts:40 applies to it too (it tests the verdict only), yet for it the reply names publication.proposedTitle, not scenario.followUp (statusFor/seenOnce, qa.ts:68-73, 87-89; a probe of planEntries plans it `open`, as a deferral). So the comment's "which the reply names", "only the entry's scenario holds" and "the entry being refuted" are false for the second path it hides. |
| T22 | fix | survived | `plugins/autonomous/src/publish/publish.test.ts:1591`: "async function answerPassedOn(entry: FindingEntry) { ... } — every test of "A QA resolves the threads addressed to it that it accounts for" (publish.test.ts:1743-1806) passes a refuted, fixed, blocked or flaky FindingEntry; none has destination "dismiss" or kind "doubt"" — contradicts `openspec/changes/add-qa-stage/specs/finding-threads/spec.md:62`: "publish mode SHALL resolve a thread carrying `for=qa` when its entry is accounted for: fixed, with its commit, refuted because its scenario passed with QA evidence, dismissed with a reason, or deferred to a created follow-up task. It SHALL leave it open when the entry is blocked, a doubt, refuted with a `flaky` scenario, or deferred to a follow-up task only proposed."; `search: rg -n 'for=qa\|T9' plugins/autonomous/src --glob '*.test.ts'`: "outside publish.test.ts only markers.test.ts:16 and format.test.ts:79 (marker and format, no publish). In publish.test.ts the `destination: "dismiss"` entries (lines 714, 747, 1201) and doubts (683, 718, 1825) run under code-review (ATTEMPT/SECOND), external-review (EXTERNAL) or the failed-scenario refusal; no test links a dismissed finding or a doubt to the for=qa thread T9, and `answeredForQa`/`stateFor` have no direct test." | No test reaches the dismissed and doubt branches of stateFor (publish/qa.ts:76-84) for a thread addressed to QA. A probe of planEntries for a QA attempt shows the code is right today (dismissed -> resolved, settled doubt -> open, published doubt -> open), so the gap is the missing test only: swapping `entry.destination === "dismiss"` out of stateFor, or resolving a doubt, would leave the suite green. |
| T23 | fix | survived | `plugins/autonomous/src/qa-comment/mode.ts:170-194,312-315`: "async function publishLocked(publishing: Publishing) { const lock = await acquireLockAt(join(publishing.dir, LOCK_FILE), ...); if (!lock.ok) { return [lock.error]; } try { return await publish(publishing); } finally { await lock.release(); } } ... const listed = await port.commentRecords(pullRequest.number); if (!listed.ok) { return [listed.error]; } ... const owner = await port.ownerPlan(); if (!owner.ok) { return owner; }" — contradicts `openspec/changes/add-qa-stage/specs/qa-evidence/spec.md:332-334`: "Requirement: Publishing the QA comment is idempotent — Running the mode again for an attempt whose QA comment is on the pull request SHALL post no second comment and upload nothing. (Concurrent runs are kept apart only by the lock; autonomous-run spec.md:652 says the mode 'takes no run lock', so qa-comment.lock is grounded in the module comment below.)"; `openspec/changes/add-qa-stage/specs/qa-evidence/spec.md:375-377`: "Requirement: A failed upload is reported — the mode SHALL report the failed command and its reason, write no receipt and exit with code 3 (the commentRecords and ownerPlan failures are the unreached instances)"; `plugins/autonomous/src/qa-comment/mode.ts:4-5`: "its own lock keeps two publications of one attempt apart"; `plugins/autonomous/src/qa-comment/test-fixtures.ts:140-141`: "ownerPlan: () => ok("ownerPlan", owner), commentRecords: () => ok("commentRecords", structuredClone(comments)),"; `search`: "grep -rnE 'qa-comment\.lock\|LOCK_FILE\|acquireLock' plugins/autonomous/src --include=*.test.ts matches only attempts/lock.test.ts and attempts/lock.race.test.ts; mode.test.ts has no 'lock'. PortScript (test-fixtures.ts:90-98) has failure options only for checkAttach (gh) and commentAttached (postError); the only other QA fake, run.test.ts:1896-1897, also always returns ok for commentRecords and ownerPlan."; `plugins/autonomous/src/logbook/logbook.test.ts:218,233`: "it("publishes nothing while another publication holds the attempt's lock" ... it("releases the lock when it ends, published or failed"" | No test holds qa-comment.lock, checks that it is released after a failure, or makes commentRecords or ownerPlan fail, so the refusals at mode.ts:177-179, 192-194 and 313-315 are never reached by a test, although the idempotency and failed-upload requirements depend on them. Log mode has the matching lock tests. These are missing tests, so the reproduction is the search. |
| T24 | fix | survived | `plugins/autonomous/src/stages/qa/read.ts:22-27 and :36-41`: "if (!state.ok) { return { ok: false, error: `cannot read the state of pull request #${number}: ${state.error}`, unreadable: true }; } ... if (!base.ok) { return { ok: false, error: `cannot read the base branch of pull request #${number}: ${base.error}`, unreadable: true }; }" — contradicts `openspec/specs/stage-sessions/spec.md:617`: "A stage's prerequisites SHALL tell a check that cannot read what it needs (a file that cannot be read or parsed, a command that cannot run, a tracker, pull request or git read that fails) apart from a check that read and found the prerequisite missing."; `openspec/changes/add-qa-stage/specs/qa-stage/spec.md:25`: "The stage's prerequisites SHALL be the code review's, ... followed by: the task's pull request is a draft. Each SHALL fail with its reason."; `search: rg -n "cannot read the state of pull request\|cannot read the base branch of pull request\|draftCheck" plugins/autonomous/src`: "test hits: only ready-to-merge.test.ts:305 (exercises merge/guards.ts:142, not stages/qa/read.ts); no hit in any test for the base-branch message. rg "state: { ok: false\|ok: false as const" in stages/qa/qa.test.ts and stages/stages.test.ts: no hit; qa.test.ts never overrides defaultBranch (loggingReaders always answers main, stages/test-fixtures.ts:241-244)." | Neither unreadable branch of draftCheck is reached by any test: qa.test.ts covers only a readable non-draft state (line 281) and the happy path (line 293), and no generic stage test injects a failing state or default-branch read for qa. A lost unreadable flag or wrong reason would pass the suite, although stage-sessions requires pull-request read failures to be told apart. Note the base path is only reachable when the first defaultBranch call (changeCheck, openspec-stage.ts:551) succeeds and the second fails, so a test needs a reader that fails on its second call. |
| T25 | defer | survived | `plugins/autonomous/src/transition/receipt.ts:138-139`: "// A failed scenario is fixed, flaky, pre-existing or blocks the attempt: it never leaves `qa`. A // flaky scenario does." — contradicts `openspec/changes/add-qa-stage/specs/autonomous-run/spec.md:628`: "Transition mode and a transition answer SHALL refuse a task in `qa`, whatever its autonomy, when an open attempt of the stage has a current QA comment receipt and its `qa.json` holds a scenario whose verdict is `failed`"; `openspec/changes/add-qa-stage/specs/autonomous-run/spec.md:640-643`: "#### Scenario: Flaky scenario ... holds the scenario `s4` with the verdict `flaky` and no failed scenario - **THEN** the scenario is no reason to refuse the transition, and the task leaves `qa`" | Read literally, the comment says a failed scenario that turns out flaky 'never leaves qa', then that a flaky scenario does leave, so it contradicts itself. What blocks is a scenario whose recorded verdict is still `failed` (spec.md:628), not a scenario that once failed and is now recorded as flaky (spec.md:640-643). Only wording is affected; the code behaves as the spec says. |
| T26 | defer | survived | `plugins/autonomous/docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md:34-35`: "- QA runs on the draft before external review, so the fixes external review   makes are replayed by wrap-up, not by QA." — contradicts `plugins/autonomous/docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md:26-28`: "- QA does not run the fixes external review makes after it. Its QA evidence   names the commit it tested, and wrap-up is expected to replay the QA   scenarios whose behaviour later commits touched." | Both bullets were added by this branch (git diff 9a2902f 4a8910b) and state the same consequence: QA does not run external review's fixes, and wrap-up replays them. The last bullet adds nothing the first does not hold (its 'runs on the draft' is already stated at lines 3-6 and 29-30), so the repetition is real. |
| T27 | defer | refuted | — | Requiring gh 2.99.0 regardless of attachments is the specified behaviour. Spec qa-evidence/spec.md:289-292, Scenario "Old gh": "WHEN the machine's gh is older than 2.99.0 THEN nothing is posted, the report names the version it needs, and the mode exits with code 3", with no condition on attachments. design.md:115 says "With gh below 2.99.0 the QA comment mode refuses to publish, with a reason naming the version, so the stage cannot close". README.md:2762 lists "the machine's gh is 2.99.0 or later" as a precondition, and design.md:51 makes a missing declared tool (gh 2.99.0) stop the stage. The unconditional checkAttach at mode.ts:276 implements exactly this. |
| T28 | defer | survived | test `plugins/autonomous/src/qa-comment/pipe-in-evidence-path-table-cell.test.ts` ("A pipe in an evidence path stays inside its table cell > keeps the summary row at three cells and the before and after row at two"); text in the appendix | evidencePath (record.ts:223-237) accepts `evidence/a\|before.png`, and destinationOf (format.ts:105-107) escapes only whitespace, parentheses and angle brackets. The thumbnail in the summary row (format.ts:155-161) and the before/after image row (format.ts:300) therefore hold a pipe no backslash escapes. GFM splits table cells at unescaped pipes before it parses inline content, so the image node breaks (the row splits into 4 cells instead of 3). The test passes if either fix lands: the record refuses `\|`, or the destination escapes it. |
| T29 | defer | survived | test `plugins/autonomous/src/qa-comment/evidence-kind-matches-extension.test.ts` ("An evidence item's kind matches its file > never shows a video as an image in the summary table", "An evidence item's kind matches its file > holds a video declared as an image to the owner's plan, not to the image limit"); text in the appendix | record.ts never checks `kind` against the file extension. format.ts lays out by kind: isPicture makes a `kind: "image"` .mp4 the table thumbnail. mode.ts videoLimit (lines 305-311) fetches the owner's plan only when some attachment has kind `video`, and falls back to IMAGE_LIMIT_BYTES otherwise. limits.ts fileFault (lines 106-121) goes by extension and applies that fallback as the video limit. So the mode publishes a video as an image inside a table cell. On a Pro owner it also refuses a 12 MB video at 10 MB, although qa-evidence spec:296 says it refuses "a video over the repository's limit". Both tests pass under either fix: the record refuses the mismatch, or kind is derived from the extension. |
| T30 | defer | survived | test `plugins/autonomous/src/qa-comment/comment-limit-after-asset-rewrite.test.ts` ("The comment limit holds after gh rewrites the references > refuses, before upload, a body that only the rewrite takes over the limit"); text in the appendix | bodyFaults (limits.ts:146-157) measures the body before gh replaces each reference with a 79-character `https://github.com/user-attachments/assets/<uuid>` URL, but GitHub enforces qa-evidence spec:296's "body over GitHub's comment limit" on the rewritten body. The test puts the worktree beside the state directory, as AUTONOMOUS_STATE allows (attempts/state.ts:40-44). It renders a body 10 characters under 65,536 whose 4 references of 47 characters each grow by 32. The mode posts it. The gap is conditional: in the default layout (state under ~/.local/state, worktree under ~/WebstormProjects), references are about 85 characters, longer than the asset URL, so rewriting shrinks the body. That fits the defer destination. |
| T31 | defer | survived | test `plugins/autonomous/src/qa-comment/qa-comment-stale-digest-report.test.ts` ("A stale-digest refusal reports the comment that is there > does not call the attempt's posted comment not published"); text in the appendix | keep() sets report.comment but returns the stale-digest refusal without touching report.write (mode.ts:215-219), so the report keeps write 'none' and the text renders 'comment: not published <url>' (report.ts:86,96). That contradicts autonomous-run spec.md:710, where the report says 'whether the comment was published now or was already there', and report.ts:21's own 'unconfirmed: the comment is on the pull request'. |
| T32 | defer | survived | test `plugins/autonomous/src/stages/external-review/qa-threads-as-earlier-decisions.test.ts` ("External review's earlier decisions > lists the threads a QA published beside the code review's"); text in the appendix | External review's prerequisites read threads with `findingThreads = readThreads({ stage: "code-review", resolved: false })` (stages/code-review/threads.ts:97, used at stages/external-review/stage.ts:26), so a thread whose marker attempt is a `qa` attempt falls in no group and is dropped; `publishedThreadLines` (threads.ts:134-137) and the prompt (external-review/prompt.ts:230, step 3 at :174) list only the code review's threads as decisions. The test runs the real prerequisites and prompt with one code-review-published and one QA-published thread; the QA thread is absent. |
| T33 | defer | survived | test `plugins/autonomous/src/qa-comment/evidence-stat-error-reason.test.ts` ("An evidence file that cannot be read is not reported as missing > reports the stat error of an existing file, not that it does not exist"); text in the appendix | With the evidence directory unreadable (chmod 000), stat fails with EACCES on a file that exists. statFiles (mode.ts:328, `.catch(() => null)`) turns that into exists: false, and limits.ts:108 reports "does not exist". Nothing is posted, so the only harm is a misleading reason, which fits the defer destination. |
| T34 | defer | survived | `plugins/autonomous/src/qa-comment/mode.test.ts:79,560`: "const FORBIDDEN = ["ready", "edit", "comment", "review", "reply", "resolve", "dismiss", "push"]; ... expect(log.filter((call) => FORBIDDEN.includes(call))).toEqual([]);" — contradicts `plugins/autonomous/src/qa-comment/test-fixtures.ts:121-159`: "log.push(name) only through find, checkAttach, ownerPlan, commentRecords and `commentAttached ${attachments.length}`; "// Any other method is absent: a call the mode must not make throws.""; `plugins/autonomous/src/qa-comment/mode.test.ts:557`: "it("Draft kept: no ready, edit, delete, review or other comment call"" | The fake port can only log find, checkAttach, ownerPlan, commentRecords and 'commentAttached <n>', none of which is in FORBIDDEN, and a call to an absent method throws instead of being logged, so the filter at mode.test.ts:560 is always empty. The exact-set assertion at mode.test.ts:561-567 (and the throw) is what protects the draft; the first assertion cannot fail. |

Outcome: 18 findings sent to fix survive (T1, T2, T4, T5, T6, T7, T9, T10, T11, T14, T16, T17, T19, T20, T21, T22, T23, T24), and 10 deferred ones survive and become proposed follow-up tasks (T12, T25, T26, T28, T29, T30, T31, T32, T33, T34). T3, T8, T18 and T27 are refuted and leave the review unfixed.

## Fixes

Each surviving finding sent to fix was fixed by a fresh teammate, one at a time, and judged by another fresh teammate that ran no part of it, against three rules: its reproduction no longer holds; its reproduction test, when it has one, fails without the fix and passes with it (the orchestrator ran it in a separate worktree at the previous commit); and the fix does no more than its finding asks. Each accepted fix was committed on its own, with its reproduction test as its regression test. No commit was pushed.

| Finding | Commit | Fix | Fix check 1 | Fix check 2 |
| --- | --- | --- | --- | --- |
| T1 | `85d42cb` | stateFor in publish/qa.ts resolved a thread addressed to QA for any refuted, non-flaky entry, so a finding passed on to QA whose scenario ended skipped, not run or pre-existing had its thread closed though QA never tried it. The refuted branch now also requires the entry's scenario verdict to be passed, as the finding-threads spec ('refuted because its scenario passed with QA evidence'), the README and the QA prompt already say; any other refuted entry leaves the thread open. No spec or doc change is needed since they already describe this behaviour. | accept: Reproduction passes with the fix: qa-refuted-without-passed-scenario.test.ts 3/3 (orchestrator run); the full plugins/autonomous suite also passes, 176 files / 4615 tests, rerun here. | — |
| T21 | `c6e7bf7` | linkedFault's comment presented every flaky entry linked to a thread addressed to QA as refuted and published as `none`, with the reply naming scenario.followUp. It now names both paths: the refuted entry, whose reply names the flaky scenario's follow-up task, and a surviving finding deferred while its scenario ended flaky, which is answered with its own proposed task while the scenario's follow-up is still required beside it. The behaviour is unchanged; a test in publish.test.ts pins the second path (reply status names the finding's proposedTitle, the thread stays open). | accept: Reproduction no longer holds: plugins/autonomous/src/publish/qa.ts:31-34 now names both paths, the refuted entry (published `none`, reply names scenario.followUp, matching statusFor/seenOnce at qa.ts:69-90) and a surviving finding deferred while its scenario ended flaky (answered with its own proposed task); 'the scenario's still proposed beside it' matches linkedFault's check at qa.ts:41, which t | — |
| T22 | `c7f4054` | Added two publish tests on the thread T9 that a code review passed on to QA: a finding dismissed with a reason resolves it, and a settled doubt about a passed scenario leaves it open, each with a reply that opens with the scenario and its verdict. answerPassedOn now takes any RecordEntry so a doubt can reach it. qa.ts was already right (stateFor), so no source changed; dropping the dismiss clause from stateFor or resolving a doubt now fails one test each (checked by mutation, then restored). | accept: Reproduction no longer holds: answerPassedOn now takes a RecordEntry (plugins/autonomous/src/publish/publish.test.ts:1591), and two new tests link entries to the for=qa thread T9: a finding with destination "dismiss" and a reason, expected resolved (publish.test.ts:1829-1846), and a settled doubt about passed scenario s5, expected open (publish.test.ts:1848-1867). This matches finding-threads spec | — |
| T2 | `ef8cc01` | A QA comment posted without an expected attachment stays on the pull request, and no rerun may post another, so the attempt can never write its receipt; the human decided that only discarding the attempt recovers. The mode's read-back refusal (verified() in qa-comment/mode.ts, reached on the first run and on every rerun through keep) now adds a reason naming the comment and saying that neither a rerun nor a corrected qa.json completes it and only discarding the attempt recovers. The QA prompt's comment step tells the agent not to correct qa.json or rerun in that case and to take the failure path, leaving the discard to a person. The qa-evidence scenario 'Attachment missing on read-back' and the README's read-back section say the same; the existing mode and prompt tests are updated to match. | accept: Reproduction holds no longer: qa-comment-read-back-recovery.test.ts passes. I reran vitest on src/qa-comment and src/stages/qa: 8 files, 242 tests passed. The orchestrator's run shows the test failing without the fix (no /discard/ in the reasons) and passing with it. | — |
| T23 | `0be890e` | QA comment mode's own lock and its refusals when listing the pull request's comments or reading the owner's plan fails were never reached by a test. The fake QA port gains recordsError and ownerError, which make commentRecords and ownerPlan fail. mode.test.ts gains two lock tests, modelled on log mode's: a held qa-comment.lock posts nothing, writes no receipt and leaves the lock in place, and the lock is released after a published and after a failed run. It also gains two failed-upload tests showing that a failed comment listing or plan read posts nothing and writes no receipt. No behaviour changes, so mode.ts and the specs stay as they are. | accept: Reproduction no longer holds: mode.test.ts now holds qa-comment.lock (describe 'QA comment mode: one publication per attempt at a time') and asserts the refusal 'another QA comment holds <dir>/qa-comment.lock (pid ..., started t)', log ['find'] (no commentRecords, no post), no receipt, lock left in place; and asserts the lock is gone after a published run and after a failed post (postError) — mirr | — |
| T5 | `9f10fbf` | Unchanged from the first fix, which the reproduction check confirmed (fails without it, passes with it). The rejection came only from oxfmt --check on the reproduction test, which oxfmt wants to wrap its one long import line in; the rules forbid changing that test, so no change to the fix can clear it. The fix: the home check of the QA comment body ignores the attachment references (bare and bracketed), since gh replaces each with its uploaded asset and one climbs through the home directory when the workspace is outside it and the state directory under it; the record is still checked in full and the size check sees the whole body. The mode builds the references once and passes the same list to the limits and to gh --attach. | accept: Reproduction no longer holds: home-outside-workspace-reference.test.ts passes; the orchestrator's run shows it failing on the pre-fix code with the reported assertion and passing with the fix; the qa-comment suite (8 files, 142 tests) passes on rerun. | accept: Reproduction no longer holds: home-outside-workspace-reference.test.ts passes; orchestrator's run shows it fails on the pre-fix code with the home-directory refusal and passes with the fix. |
| T6 | `eb48b44` | QA comment mode checked an evidence path as text only and stat followed symbolic links, so an evidence file, or the evidence directory itself, linked to a private file outside the attempt passed every check and was uploaded to a public pull request comment. statFiles in mode.ts now resolves the attempt directory and each attachment with realpath and marks a file whose real path is not under the attempt's evidence directory; checkLimits refuses it with a new outside-evidence rule naming the file and scenario, before anything is uploaded or posted. This makes the code meet the existing qa-evidence requirement that an evidence file outside the evidence directory publishes nothing. | accept: Reproduction passes: src/qa-comment/evidence-symlink-escape.test.ts 2/2 with the fix; the orchestrator's run shows both cases failing without it (commentAttached 1 posted), and the qa-comment suite passes 144/144 on rerun. | — |
| T7 | `b208a4d` | readOwnerPlan returned the error of a failed or unparseable account read (gh api orgs/<login> or gh api user), so videoLimit passed it on and QA comment mode refused with exit 3 for any record holding a video. The port contract, the README and the mode's own comment say an unreadable plan is null and the video is held to the Free plan's 10 MB limit with a note. A failed account read now yields plan null like a missing plan field; only a failed repos/{owner}/{repo} read still fails the port. No spec or README change was needed, since they already describe this behaviour. | accept: Reproduction passes: owner-plan-account-read-fails.test.ts (2 tests) green; orchestrator's run shows both failing on the pre-fix code with the reported errors. | — |
| T14 | `28d9c79` | parseQaRecord accepted a pre-existing scenario whose ranOn named only the base, so QA could publish a pre-existing verdict with no evidence the failure shows on the tested change. A new headRunFaults check in record.ts, called from runFaults, refuses a pre-existing scenario that names no commit besides the base; the existing headFaults then requires an "after" capture on that commit. The qa-evidence spec refusal list gains the head-side commit and a scenario for a base-only run, and the README and the QA skill state the rule. | accept: Reproduction no longer holds: pre-existing-needs-head-run.test.ts passes; the orchestrator's run shows it failing without the fix (expected true to be false at :24) and passing with it. | — |
| T20 | `5cc797c` | Leaving qa digested qa.json once to check its QA comment receipt and then read the file again for the verdicts, so a passed record written between the two reads let the attempt leave qa under a comment that shows a failed scenario. qaCommentState now returns, with a current state, the exact qa.json bytes it digested, and failedScenarios parses the verdicts from those bytes without reading the file again. The code fix is unchanged from the first round: the rejection came only from ESLint on the reproduction test itself (no-base-to-string on String(args[0]) at line 22), which no source change can clear. Clearing it needs either an edit to the test (e.g. String(args[0] as string), or a disable comment) or a file-scoped override in the shared eslint.config.ts; the first is forbidden by the brief and the second is outside the finding, so neither was made. | accept: Reproduction passes with the fix (rerun: src/qa-comment + src/transition, 14 files, 439 tests pass) and failed without it (orchestrator's run: expected [] to have a length of 1). | accept: Reproduction passes with the fix: rerun of plugins/autonomous src/qa-comment + src/transition gives 14 files, 439 tests passed; the orchestrator's run without the fix failed at qa-record-read-twice-on-leaving.test.ts:63 (expected [] to have a length of 1). The test file is unchanged. |
| T10 | `5eaeab7` | The QA prerequisites filled QaPullRequest.base, which the prompt names as the pull request's base for the "before" run, from the repository's default branch, so a pull request against another branch (one pull-request mode reused) got the wrong base. PullRequestState now carries the pull request's base ref (GraphQL baseRefName, read in the same state query as the draft flag and the head commit), and draftCheck takes the base from it, which drops the separate default-branch read and its error. The recorded pr-state fixtures and every PullRequestState literal in the tests gain the field; qa.test.ts adds a test where the pull request's base (release/2.x) differs from the default branch (main) and checks the context and both prompt lines. qa.test.ts holds both the reproduction test and edits the fix needs (DRAFT gains base; the happy-path call list loses the second defaultBranch). The unreadable "cannot read the base branch" branch of draftCheck is gone, which bears on T24: only the state read failure remains to test. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/read.ts:35 now builds QaPullRequest.base from state.value.base, which plugins/autonomous/src/pull-request/github.ts:617 reads from the pull request's GraphQL baseRefName (query at github.ts:584), so prompt.ts:201 and prompt.ts:292 name the pull request's own base, as qa-stage spec:86 and spec:170 require; the defaultBranch read and its | — |
| T24 | `c2d595d` | Added a QA prerequisites test in which the pull request's state read fails ({ ok: false, error: "HTTP 502" }); it checks the exact reason "cannot read the state of pull request #90: HTTP 502" and unreadable: true, so a lost flag or wrong reason now fails the suite. The second path the finding names (the base branch read) no longer exists in stages/qa/read.ts since 5eaeab7 (T10 takes the base from the pull request's state), so there is nothing left to test there. No source, spec or doc change: the code already matched stage-sessions; only the test was missing. The test file is the only change, so it is listed here. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/qa.test.ts:294-302 now drives draftCheck's state-read failure (state: { ok: false, error: 'HTTP 502' }) and asserts with toEqual the exact reason 'cannot read the state of pull request #90: HTTP 502' and unreadable: true, so a lost flag or wrong reason fails the suite. | — |
| T4 | `652df7d` | The verification passes findings on to QA only under the heading `QA` of its stage summary, and the code review forwards only the verification's `Code review` heading, but the QA plan's sources and the Context section's weigh text named only the code review's `QA` heading, so the plan needed no scenario for the verification's QA findings. The plan's sources now name the heading `QA` of both the verification's and the code review's stage summaries, and the weigh text names both summaries as carrying findings passed on to QA. A test in qa.test.ts checks both texts. The spec and README already say 'one per finding passed on to QA' without naming a source, so they need no change. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/prompt.ts:246 now asks for one scenario per finding under the heading `QA` of the verification's and of the code review's stage summaries, matching verify/prompt.ts:168 (verification passes QA findings only under its `QA` heading) and code-review/prompt.ts:254 (code review forwards only the verification's `Code review` heading). | — |
| T9 | `4e16d81` | Step 7 of the QA prompt said an all-passing QA's record holds no finding, with no exception for the open threads passed on to QA, which the record section and publish mode require a linked entry for; an agent following it wrote an empty record that publish mode refuses as unlinked, sending a successful QA to onFailure. Step 7 now says the record holds no finding of QA's own but still an entry linked to each open thread listed under the findings passed on to QA, as the record section says. The qa-stage spec scenario "Nothing failed" and the README sentence, which said the same thing, now agree. The prompt test of that scenario asserts the new wording and that the unqualified claim is gone. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/prompt.ts:209 now says the all-passing record holds no finding of QA's own but still an entry linked to each open thread listed under "Findings passed on to QA", as "The findings record" says; this agrees with prompt.ts:379 (no entry only when nothing failed and no thread is passed on), :383 (a linked entry for every passed-on thread), | — |
| T11 | `b2bfdd8` | The QA prompt's section "The QA skip" now says a whole-stage QA skip does not stand while a thread listed under "Findings passed on to QA" is open: a skip holds no scenario to try that finding, yet the thread's entry needs one, so the attempt fails through the stage's onFailure (AFK blocks, HITL tells the human and continues only as they decide), naming the thread. This resolves the contradiction between the skip's empty record (prompt.ts:272) and the record rules that require a linked entry with a scenario for every open passed-on thread (prompt.ts:383, :389), as the human decided. skipSection now takes the autonomy to render onFailure. The qa-stage spec gains the requirement "A QA skip does not stand over a thread passed on to QA" with its scenario, kept separate because adding it to "The QA skip" pushed that requirement past openspec's 500-character strict limit; qa.test.ts gains the matching AFK and HITL test. The README's "The QA skip" states the same exception. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/prompt.ts:273 now says a whole-stage QA skip does not stand while a thread listed under "Findings passed on to QA" is open, and that the attempt fails through autonomy.onFailure. So the empty-record skip at :275 can no longer meet an open passed-on thread whose entry needs a scenario (:386, :389). This is the human's decision: the atte | — |
| T16 | `22e9f4b` | The verdict check screened captures for secrets and machine details only before the adversarial review, so a fix check's "after" and the captures of an attempt blocked before the check reached either QA comment command unscreened, against design D8's check before publishing. The prompt's verdict check section now has every capture taken after it, and every capture of an attempt blocked before it, checked the same way by a teammate who did not take it before either QA comment command runs, withholding any capture that cannot be checked or retaken clean. The qa-stage spec's verdict check requirement gains that sentence and a scenario, and a prompt test pins the new text. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/prompt.ts:325 now has every capture taken after the verdict check (a fix check's "after", prompt.ts:340) and every capture of an attempt blocked before it (published by the blocked step, prompt.ts:443) checked the same way before either QA comment command runs. This matches design.md:73 ("before publishing") and SKILL.md:304-305 ("Befo | — |
| T17 | `7c3464b` | The QA prompt gave an unmet acceptance criterion that also fails on the base two outcomes: the task's (fix or block) and pre-existing (defer), and its severity scale deferred any base failure whatever its severity. The split step, the failed-scenario endings, the severity scale the later-reviews line and the record's scenario field now say an unmet acceptance criterion stays the task's even when the base fails it too, and only any other base failure is pre-existing, as design D9 says. The qa-stage spec requirement and its 'Nothing is passed on' scenario, plus the README's two matching bullets, carried the same double assignment and get the same qualifier; the spec gains the scenario 'Unmet criterion already broken on the base', and qa.test.ts a test for it (it fails on the HEAD prompt). Publish mode's deferredByQa (publish/record.ts) still accepts a deferred entry with a pre-existing scenario whatever its severity; that is left alone. | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/prompt.ts:176 now keeps an unmet acceptance criterion the task's even when the base fails it too, and only 'any other finding' failing the same on the base is pre-existing; prompt.ts:340 (severity scale) now excepts the unmet criterion from 'whatever its severity'; both agree with design.md:80 (D9). | — |
| T19 | `7cb0424` | The QA prompt's `refutation` field text named a scenario id, steps and commit without saying where they go, while the shared record example shows `reproduction` as a test-path string and the validator accepts only a string or null, so an agent could write a structured `reproduction` that publish mode refuses. The field text now says a QA finding records its `outcome` with `reproduction` `null`, and that its reproduction (scenario id, steps, commit) is held by `scenario`, which publish mode already writes in the trace (format.ts scenarioTrace). The validator already accepts a surviving finding with a null reproduction. The reproduction test is a new case in plugins/autonomous/src/stages/qa/qa.test.ts under "Refutation by reproduction and the fix check". | accept: Reproduction no longer holds: plugins/autonomous/src/stages/qa/prompt.ts:391 now tells the agent to write `refutation` as its `outcome` with `reproduction` `null`, and puts the scenario id, steps and commit in `scenario`. This matches the shared example (code-review/prompt.ts:303, string or null) and the validator (publish/record.ts:192-202, string or null; `survived` with null is accepted, e.g. p | — |

Notes on the orchestrator's own checks:

- T5: Both fix checks accepted the fix. The orchestrator's oxfmt check failed only on the reproduction test, which the fixer may not touch; the orchestrator formatted that test (one import wrapped, no code changed) and committed the fix as accepted by its first fix check. The second fix check judged the same fix again, after the orchestrator's check had failed on that test alone.
- T20: Both fix checks accepted the fix. The orchestrator's ESLint check failed only on the reproduction test (no-base-to-string on `String(args[0])` at its line 22), which the fixer may not touch; the orchestrator replaced that call with a `typeof args[0] === "string"` guard (the code reads qa.json by a string path), checked again that the test fails without the fix and passes with it, and committed the fix as accepted by its first fix check. The second fix check judged the same fix again, after the orchestrator's check had failed on that test alone.
- T6, T7: oxfmt wrapped lines of the reproduction test before its fixer started; no code changed.

## Proposed follow-up tasks

The deferred findings that survived the refutation. Whether and where they are created is the human's decision.

| Title | Reason | Finding | Reproduction |
| --- | --- | --- | --- |
| Refuse leaving qa when the QA record's commit is not the head | Leaving `qa` compares only the receipt's digest with `qa.json`; a commit pushed after the QA comment leaves with evidence of an earlier head. Needs deciding which commits count as tested: the plan's head and each fix commit. | T12 | test `plugins/autonomous/src/transition/qa-evidence-of-an-earlier-head.test.ts` ("leaving qa refuses a current QA comment whose commit tested is not the head"); text in the appendix |
| Reword the comment on failed scenarios in the QA transition guard | The comment at `transition/receipt.ts:138-139` reads as a contradiction; what blocks is a scenario whose verdict is still `failed`. | T25 | `plugins/autonomous/src/transition/receipt.ts:138-139`: "// A failed scenario is fixed, flaky, pre-existing or blocks the attempt: it never leaves `qa`. A // flaky scenario does." — contradicts `openspec/changes/add-qa-stage/specs/autonomous-run/spec.md:628`: "Transition mode and a transition answer SHALL refuse a task in `qa`, whatever its autonomy, when an open attempt of the stage has a current QA comment receipt and its `qa.json` holds a scenario whose verdict is `failed`"; `openspec/changes/add-qa-stage/specs/autonomous-run/spec.md:640-643`: "#### Scenario: Flaky scenario ... holds the scenario `s4` with the verdict `flaky` and no failed scenario - **THEN** the scenario is no reason to refuse the transition, and the task leaves `qa`" |
| Drop the repeated consequence in ADR 0007 | Two bullets of ADR 0007 state that wrap-up, not QA, replays external review's fixes. | T26 | `plugins/autonomous/docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md:34-35`: "- QA runs on the draft before external review, so the fixes external review   makes are replayed by wrap-up, not by QA." — contradicts `plugins/autonomous/docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md:26-28`: "- QA does not run the fixes external review makes after it. Its QA evidence   names the commit it tested, and wrap-up is expected to replay the QA   scenarios whose behaviour later commits touched." |
| Refuse or escape `\|` in QA evidence paths shown in table cells | A pipe in an evidence path splits the cell of the summary table and breaks the image. | T28 | test `plugins/autonomous/src/qa-comment/pipe-in-evidence-path-table-cell.test.ts` ("A pipe in an evidence path stays inside its table cell > keeps the summary row at three cells and the before and after row at two"); text in the appendix |
| Check a QA evidence item's kind against its file extension | A video declared as an image becomes a table thumbnail and is held to the image limit. | T29 | test `plugins/autonomous/src/qa-comment/evidence-kind-matches-extension.test.ts` ("An evidence item's kind matches its file > never shows a video as an image in the summary table", "An evidence item's kind matches its file > holds a video declared as an image to the owner's plan, not to the image limit"); text in the appendix |
| Check the QA comment's length after gh rewrites references to asset URLs | With the state directory beside the worktree, references grow when rewritten and a body under the limit can exceed it. | T30 | test `plugins/autonomous/src/qa-comment/comment-limit-after-asset-rewrite.test.ts` ("The comment limit holds after gh rewrites the references > refuses, before upload, a body that only the rewrite takes over the limit"); text in the appendix |
| Report a stale-digest QA comment as already published | The report says "not published" for a comment that is on the pull request. | T31 | test `plugins/autonomous/src/qa-comment/qa-comment-stale-digest-report.test.ts` ("A stale-digest refusal reports the comment that is there > does not call the attempt's posted comment not published"); text in the appendix |
| List QA's published threads among external review's earlier decisions | External review reads only the code review's threads, so QA's deferrals are judged again from scratch; the human decided they are earlier decisions. | T32 | test `plugins/autonomous/src/stages/external-review/qa-threads-as-earlier-decisions.test.ts` ("External review's earlier decisions > lists the threads a QA published beside the code review's"); text in the appendix |
| Report a QA evidence stat error other than ENOENT with its message | A permission or I/O error on an evidence file is reported as a missing file. | T33 | test `plugins/autonomous/src/qa-comment/evidence-stat-error-reason.test.ts` ("An evidence file that cannot be read is not reported as missing > reports the stat error of an existing file, not that it does not exist"); text in the appendix |
| Make the forbidden-call assertion of the "Draft kept" test able to fail | The fake port never logs a forbidden call, so the filter is always empty. | T34 | `plugins/autonomous/src/qa-comment/mode.test.ts:79,560`: "const FORBIDDEN = ["ready", "edit", "comment", "review", "reply", "resolve", "dismiss", "push"]; ... expect(log.filter((call) => FORBIDDEN.includes(call))).toEqual([]);" — contradicts `plugins/autonomous/src/qa-comment/test-fixtures.ts:121-159`: "log.push(name) only through find, checkAttach, ownerPlan, commentRecords and `commentAttached ${attachments.length}`; "// Any other method is absent: a call the mode must not make throws.""; `plugins/autonomous/src/qa-comment/mode.test.ts:557`: "it("Draft kept: no ready, edit, delete, review or other comment call"" |

## Refuted and dismissed findings

They leave the review unfixed and propose no follow-up task: T3, T8, T18 and T27 were refuted (reasons in the refutation table), and T13 and T15 were dismissed in the triage. T8 was refuted because the code does what the main spec prescribes (`openspec/specs/finding-threads/spec.md:208`: an unlinked entry continues "an open or resolved thread a code review published"); a duplicate thread between two QA attempts that do not link their findings would need that requirement changed.

## Checks after the fixes

At `7cb0424`: `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace` and `openspec validate add-qa-stage --strict` all pass.

## Appendix: reproduction tests

### T1: `plugins/autonomous/src/publish/qa-refuted-without-passed-scenario.test.ts`

```ts
import { describe, expect, it } from "vitest";

import type { ReviewThread } from "../pull-request/port.ts";
import { planEntries } from "./plan.ts";
import { unaccountedForQa } from "./qa.ts";
import { parseFindingsRecord } from "./record.ts";
import { ATTEMPT, CHANGE, finding, recordText } from "./test-fixtures.ts";

// Spec finding-threads, "A QA resolves the threads addressed to it that it accounts for": a thread
// carrying `for=qa` is resolved for a refuted entry only when it is "refuted because its scenario
// passed with QA evidence". A refuted entry whose scenario was skipped, not run or pre-existing
// never had its scenario pass, so its thread must not be resolved (or the record refused).

const QA_ATTEMPT = "linear:DOT-121:qa:1";

const passedOnThread: ReviewThread = {
    id: "T9",
    path: "src/retry.ts",
    subjectType: "LINE",
    line: 12,
    startLine: null,
    side: "RIGHT",
    resolved: false,
    outdated: false,
    comments: [
        {
            id: "T9-c0",
            body: `issue: The change never says what happens offline.\n\nStatus: passed on to QA #qa\n<!-- autonomous:finding v1 attempt=${ATTEMPT} finding=f4 for=qa -->`,
            url: "https://github.com/owner/repo/pull/7#discussion-T9-0",
            author: "me",
            createdAt: "2026-11-25T09:00:00Z",
        },
    ],
};

describe("a QA's refuted entry whose scenario never passed, linked to a thread addressed to QA", () => {
    it.each(["skipped", "not run", "pre-existing"] as const)(
        "does not resolve the thread when the scenario ended %s",
        (verdict) => {
            const entry = finding({
                id: "q5",
                reporters: [{ reviewer: "qa", ids: [] }],
                refutation: { outcome: "refuted", reproduction: null },
                publication: { state: "none" },
                reason: "Not reproduced.",
                thread: "T9",
                scenario: { id: "s5", verdict, steps: ["Open the page"], commit: "abc1234" },
            });
            const parsed = parseFindingsRecord(
                recordText([entry], { attempt: QA_ATTEMPT }),
                "findings.json",
                { reporters: ["qa"] }, // as prepare.ts reads a QA's record
            );
            expect(parsed.ok ? "" : parsed.error).toBe("");
            const refused = unaccountedForQa(QA_ATTEMPT, [entry], [passedOnThread]).length > 0;
            const planned = planEntries({
                attempt: QA_ATTEMPT,
                entries: [entry],
                threads: [passedOnThread],
                files: [],
                change: CHANGE,
            });
            const state = planned.ok ? planned.value[0]?.published.state : undefined;
            expect({ refused, state }).not.toEqual({ refused: false, state: "resolved" });
        },
    );
});
```

### T2: `plugins/autonomous/src/qa-comment/qa-comment-read-back-recovery.test.ts`

```ts
import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import { readQaReceipt } from "./receipt.ts";
import {
    fakeQaPort,
    HOME,
    type PortScript,
    pushedGit,
    THREE,
    THREE_FILES,
    writeQaFiles,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(script: PortScript = {}) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa", number: 1, status: "started" });
    writeQaFiles(dir, THREE, THREE_FILES);
    const log: string[] = [];
    const port = fakeQaPort(log, script);
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME,
        wait: () => Promise.resolve(),
    };
    return { id, dir, log, run: () => runQaComment(id, deps, STARTED) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

describe("A posted QA comment that failed its read-back", () => {
    it("names discarding the attempt as the only recovery, on the first run and on a rerun", async () => {
        const { run, log, dir } = await setup({ keepReference: 2 });
        const first = await run();
        expect(first).toMatchObject({ outcome: "not-evaluable", write: "unconfirmed" });
        const again = await run();
        expect(again).toMatchObject({ outcome: "not-evaluable", write: "unconfirmed" });
        expect(posts(log)).toHaveLength(1);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
        expect(first.reasons.join("\n")).toMatch(/discard/u);
        expect(again.reasons.join("\n")).toMatch(/discard/u);
    });
});
```

### T3: `plugins/autonomous/src/qa-comment/qa-comment-retry-revalidates-attachments.test.ts`

```ts
import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import { readQaReceipt } from "./receipt.ts";
import {
    fakeQaPort,
    HOME,
    type PortScript,
    pushedGit,
    THREE,
    THREE_FILES,
    writeQaFiles,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(script: PortScript = {}) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa", number: 1, status: "started" });
    writeQaFiles(dir, THREE, THREE_FILES);
    const log: string[] = [];
    const port = fakeQaPort(log, script);
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME,
        wait: () => Promise.resolve(),
    };
    return { id, dir, log, run: () => runQaComment(id, deps, STARTED) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

describe("A rerun with the same digest checks the attachments again", () => {
    it("does not accept the attempt's comment for its marker alone when an attachment is missing", async () => {
        const { run, log, dir } = await setup({ keepReference: 2 });
        await run();
        const again = await run();
        expect(again).toMatchObject({ outcome: "not-evaluable", write: "unconfirmed", receipt: null });
        expect(again.reasons.join("\n")).toContain(
            "still references evidence/login.mp4 instead of an uploaded asset",
        );
        expect(posts(log)).toHaveLength(1);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });
});
```

### T5: `plugins/autonomous/src/qa-comment/home-outside-workspace-reference.test.ts`

```ts
import { rmSync } from "node:fs";
import { dirname } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import type { QaRecord } from "./record.ts";
import { COMMIT, fakeQaPort, pushedGit, qaRecord, scenario, screenshot, writeQaFiles } from "./test-fixtures.ts";

// The state directory sits under the home directory and the workspace does not (the fixture's
// workspace is under /home/me, the state under the temporary directory, taken here as the home).
// The body's evidence reference then climbs to / and back down through the home directory.
let HOME_OF_STATE = "";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(qa: QaRecord, files: Record<string, number>) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa" });
    writeQaFiles(dir, qa, files);
    const log: string[] = [];
    const port = fakeQaPort(log, {});
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME_OF_STATE,
        wait: () => Promise.resolve(),
    };
    const run = () => runQaComment(id, deps, STARTED);
    return { id, dir, state, run, log };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const ONE = qaRecord({
    scenarios: [scenario({ evidence: [screenshot({ commit: COMMIT, role: "after" })] })],
});

describe("QA comment with the workspace outside the home directory", () => {
    it("publishes a clean record whose evidence lives in a state directory under the home directory", async () => {
        const probe = tempState();
        STATES.push(probe);
        HOME_OF_STATE = dirname(probe);
        const { run, log } = await setup(ONE, { "evidence/login-after.png": 10 });
        const report = await run();
        expect(report.reasons).toEqual([]);
        expect(report.outcome).toBe("advance");
        expect(posts(log)).toEqual(["commentAttached 1"]);
    });
});
```

### T6: `plugins/autonomous/src/qa-comment/evidence-symlink-escape.test.ts`

```ts
import { mkdtempSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import type { QaRecord } from "./record.ts";
import { COMMIT, fakeQaPort, pushedGit, qaRecord, scenario, screenshot, writeQaFiles } from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(qa: QaRecord, files: Record<string, number>) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa" });
    writeQaFiles(dir, qa, files);
    const log: string[] = [];
    const port = fakeQaPort(log, {});
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: "/Users/someone",
        wait: () => Promise.resolve(),
    };
    const run = () => runQaComment(id, deps, STARTED);
    return { id, dir, state, run, log };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const ONE = qaRecord({
    scenarios: [scenario({ evidence: [screenshot({ commit: COMMIT, role: "after" })] })],
});

function privateFile(): string {
    const outside = mkdtempSync(join(tmpdir(), "autonomous-private-"));
    STATES.push(outside);
    const file = join(outside, "id_ed25519.png");
    writeFileSync(file, "PRIVATE KEY");
    return file;
}

describe("An evidence file resolved outside the evidence directory publishes nothing", () => {
    it("refuses an evidence file that is a symlink to a file outside the evidence directory", async () => {
        const { run, log, dir } = await setup(ONE, {});
        symlinkSync(privateFile(), join(dir, "evidence/login-after.png"));
        const report = await run();
        expect(posts(log)).toEqual([]);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("evidence/login-after.png");
    });

    it("refuses an evidence directory that is a symlink to a directory outside the attempt", async () => {
        const { run, log, dir } = await setup(ONE, {});
        rmSync(join(dir, "evidence"), { recursive: true, force: true });
        const outside = mkdtempSync(join(tmpdir(), "autonomous-private-dir-"));
        STATES.push(outside);
        mkdirSync(outside, { recursive: true });
        writeFileSync(join(outside, "login-after.png"), "PRIVATE");
        symlinkSync(outside, join(dir, "evidence"));
        const report = await run();
        expect(posts(log)).toEqual([]);
        expect(report.outcome).toBe("not-evaluable");
    });
});
```

### T7: `plugins/autonomous/src/pull-request/owner-plan-account-read-fails.test.ts`

```ts
import { expect, it, vi } from "vitest";

import type { Exec } from "../exec.ts";
import ownerOrganization from "./fixtures/repo-owner-organization.json";
import ownerUser from "./fixtures/repo-owner-user.json";
import { gitHubPullRequests } from "./github.ts";

// The repository is read, the owner's account is not: the plan is unknown, which the port's
// contract answers with plan null (port.ts: "plan is null when unreadable").
function portReading(owner: unknown, accountError: string) {
    const gh = vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(owner) })
        .mockResolvedValueOnce({ ok: false, error: accountError });
    const other = vi.fn<Exec>().mockResolvedValue({ ok: true, stdout: "" });
    return { gh, port: gitHubPullRequests({ gh, git: other, hooked: other }, "/work/tree") };
}

it("knows no plan when the organization's account read fails", async () => {
    const { gh, port } = portReading(
        ownerOrganization,
        "HTTP 403: Resource protected by organization SAML enforcement",
    );
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "acme", plan: null } });
    expect(gh).toHaveBeenNthCalledWith(2, ["api", "orgs/acme"]);
});

it("knows no plan when the token cannot read its own user account", async () => {
    const { gh, port } = portReading(
        ownerUser,
        "HTTP 403: Resource not accessible by integration",
    );
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "demo", plan: null } });
    expect(gh).toHaveBeenNthCalledWith(2, ["api", "user"]);
});
```

### T12: `plugins/autonomous/src/transition/qa-evidence-of-an-earlier-head.test.ts`

```ts
import { rmSync } from "node:fs";

import { afterEach, expect, it } from "vitest";

import type { TaskRef } from "../attempts/record.ts";
import { digestOf } from "../publish/receipt.ts";
import { guardsOnLeaving } from "./guards.ts";
import { QA_RECORD, stateInReview, workTools } from "./test-fixtures.ts";

const TASK: TaskRef = { source: "linear", id: "DOT-121" };

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

// QA passed on abc1234 and its comment was published; then 0ddba11 was pushed, and qa.json, its
// receipt and the clean, pushed workspace are unchanged. The pull request's head, origin's branch
// and every other answer of the tools are 0ddba11.
const EARLIER_HEAD = "abc1234";

it("leaving qa refuses a current QA comment whose commit tested is not the head", async () => {
    const earlier = QA_RECORD.replaceAll("0ddba11", EARLIER_HEAD);
    const made = await stateInReview(TASK, {
        stage: "qa",
        qa: earlier,
        commented: digestOf(earlier),
    });
    kept.push(made.state, made.workspace);

    const reasons = await guardsOnLeaving("qa", TASK, made.state, workTools());

    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain(EARLIER_HEAD);
});
```

### T14: `plugins/autonomous/src/qa-comment/pre-existing-needs-head-run.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { parseQaRecord } from "./record.ts";
import { BASE, FILE, qaRecord as record, scenario, screenshot } from "./test-fixtures.ts";

// T14: a pre-existing scenario fails the same on the base and on the head (spec qa-evidence,
// "Fails the same on the base"; design D9), so its record names a head-side run.
describe("A pre-existing scenario ran on the head too", () => {
    it("refuses a pre-existing scenario that ran on the base only", () => {
        const baseOnly = record({
            scenarios: [
                scenario({
                    id: "old",
                    verdict: "pre-existing",
                    ranOn: [BASE],
                    evidence: [
                        screenshot({ path: "evidence/base.png", role: "before", commit: BASE }),
                    ],
                    finding: { followUp: "Fix the crash on the settings page" },
                }),
            ],
        });
        const parsed = parseQaRecord(JSON.stringify(baseOnly), FILE);
        expect(parsed.ok).toBe(false);
        if (!parsed.ok) {
            expect(parsed.faults.some((fault) => fault.includes("$.scenarios[old]"))).toBe(true);
        }
    });
});
```

### T20: `plugins/autonomous/src/transition/qa-record-read-twice-on-leaving.test.ts`

```ts
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import type { TaskRef } from "../attempts/record.ts";
import { digestOf } from "../publish/receipt.ts";
import { QA_FILE } from "../qa-comment/receipt.ts";
import { uncommentedReasons } from "./receipt.ts";
import { QA_RECORD, qaScenario, stateInReview } from "./test-fixtures.ts";

// Runs once, just after the next read of a qa.json: the window between the digest check of the QA
// comment receipt and the read of the verdicts.
const hook = vi.hoisted(() => ({ afterQaRead: null as (() => void) | null }));

vi.mock("node:fs/promises", async (importOriginal) => {
    const actual = await importOriginal<typeof import("node:fs/promises")>();
    return {
        ...actual,
        readFile: async (...args: Parameters<typeof actual.readFile>) => {
            const bytes = await actual.readFile(...args);
            if (String(args[0]).endsWith(`/${QA_FILE}`)) {
                const run = hook.afterQaRead;
                hook.afterQaRead = null;
                run?.();
            }
            return bytes;
        },
    };
});

const TASK: TaskRef = { source: "linear", id: "DOT-121" };

const kept: string[] = [];

afterEach(() => {
    hook.afterQaRead = null;
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

const withScenarios = (...scenarios: unknown[]) =>
    `${JSON.stringify({ ...JSON.parse(QA_RECORD), scenarios })}\n`;

it("leaving qa judges the verdicts of the qa.json bytes whose digest its QA comment receipt names", async () => {
    // The published record, whose comment shows s6 failed.
    const published = withScenarios(qaScenario("failed", "s6"));
    const made = await stateInReview(TASK, {
        stage: "qa",
        qa: published,
        commented: digestOf(published),
    });
    kept.push(made.state, made.workspace);
    // A passed record replaces it after the digest check has read it.
    hook.afterQaRead = () => {
        writeFileSync(join(made.dir, QA_FILE), withScenarios(qaScenario("passed", "s6")));
    };

    const reasons = await uncommentedReasons(made.state, TASK);

    expect(reasons.ok).toBe(true);
    expect(reasons.ok ? reasons.value : []).toHaveLength(1);
    expect(hook.afterQaRead).toBeNull();
});
```

### T28: `plugins/autonomous/src/qa-comment/pipe-in-evidence-path-table-cell.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { qaCommentBody } from "./format.ts";
import { parseQaRecord } from "./record.ts";
import {
    BASE,
    COMMIT,
    DIGEST,
    FILE,
    QA_ATTEMPT as ATTEMPT,
    qaRecord as record,
    scenario,
    screenshot,
} from "./test-fixtures.ts";

// A row's cells, split at every pipe no backslash escapes, as a GFM table splits them before it
// reads the inline content.
function cells(row: string): string[] {
    return row.split(/(?<!\\)\|/u).slice(1, -1);
}

// T28: an evidence path holding "|" is either refused or kept inside its table cell.
describe("A pipe in an evidence path stays inside its table cell", () => {
    const piped = record({
        scenarios: [
            scenario({
                ranOn: [BASE, COMMIT],
                evidence: [
                    screenshot({ path: "evidence/a|before.png", commit: BASE, role: "before" }),
                    screenshot({ path: "evidence/a|after.png", commit: COMMIT, role: "after" }),
                ],
            }),
        ],
    });

    it("keeps the summary row at three cells and the before and after row at two", () => {
        const parsed = parseQaRecord(JSON.stringify(piped), FILE);
        if (!parsed.ok) {
            return; // refused before anything is rendered: no table to break
        }
        const text = qaCommentBody({
            record: parsed.value,
            attempt: ATTEMPT,
            digest: DIGEST,
            emoji: "🧪",
        });
        const lines = text.split("\n");
        const summary = lines.find((line) => line.startsWith("| Sign in with a valid account |"));
        expect(summary).toBeDefined();
        expect(cells(summary ?? "")).toHaveLength(3);
        const pair = lines.find((line) => line.startsWith("| ![") && line.includes("(before"));
        expect(pair).toBeDefined();
        expect(cells(pair ?? "")).toHaveLength(2);
    });
});
```

### T29: `plugins/autonomous/src/qa-comment/evidence-kind-matches-extension.test.ts`

```ts
import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import type { QaRecord } from "./record.ts";
import {
    ASSET,
    COMMIT,
    fakeQaPort,
    HOME,
    type PortScript,
    pushedGit,
    qaRecord as record,
    scenario,
    writeQaFiles,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");
const MEGABYTE = 1024 * 1024;

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

interface Setup extends PortScript {
    qa: QaRecord;
    files: Record<string, number>;
}

async function setup(options: Setup) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa", number: 1, status: "started" });
    writeQaFiles(dir, options.qa, options.files);
    const log: string[] = [];
    const port = fakeQaPort(log, options);
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME,
        wait: () => Promise.resolve(),
    };
    return { dir, log, port, run: () => runQaComment(id, deps, STARTED) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

// The rows of the summary table, which ends where the scenarios begin.
function rows(text: string): string[] {
    return text
        .split(/\n### (?:Scenarios|Skipped scenarios)\n/u, 1)
        .join("")
        .split("\n")
        .filter((line) => line.startsWith("| ") && !/^\| (?:Scenario|---)/u.test(line));
}

// T29: a video declared as an image.
const mislabelled = record({
    scenarios: [
        scenario({
            evidence: [
                {
                    kind: "image",
                    path: "evidence/run.mp4",
                    caption: "The whole flow",
                    commit: COMMIT,
                    role: "after",
                },
            ],
        }),
    ],
});

describe("An evidence item's kind matches its file", () => {
    it("never shows a video as an image in the summary table", async () => {
        const { run, log, port } = await setup({
            qa: mislabelled,
            files: { "evidence/run.mp4": 1000 },
        });
        const report = await run();
        if (posts(log).length === 0) {
            expect(report.outcome).not.toBe("advance");
            return;
        }
        const listed = await port.commentRecords(7);
        const body = listed.ok ? (listed.value[0]?.body ?? "") : "";
        expect(rows(body).join("\n")).not.toContain(`](${ASSET}1)`);
    });

    it("holds a video declared as an image to the owner's plan, not to the image limit", async () => {
        const { run } = await setup({
            plan: "pro",
            qa: mislabelled,
            files: { "evidence/run.mp4": 12 * MEGABYTE },
        });
        const report = await run();
        expect(report.reasons.join("\n")).not.toMatch(/run\.mp4.*12 MB.*10 MB/u);
    });
});
```

### T30: `plugins/autonomous/src/qa-comment/comment-limit-after-asset-rewrite.test.ts`

```ts
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { AttemptRecord } from "../attempts/record.ts";
import { recordPath } from "../attempts/state.ts";
import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { COMMENT_LIMIT_CHARS } from "./limits.ts";
import { runQaComment } from "./mode.ts";
import type { QaRecord } from "./record.ts";
import {
    COMMIT,
    fakeQaPort,
    HOME,
    type PortScript,
    pushedGit,
    qaRecord as record,
    scenario,
    screenshot,
    writeQaFiles,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

// What gh writes in place of each reference: the asset prefix and a UUID.
const ASSET_URL_CHARS = "https://github.com/user-attachments/assets/".length + 36;

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

interface Setup extends PortScript {
    qa: QaRecord;
    files: Record<string, number>;
}

// The worktree sits beside the state directory, as with AUTONOMOUS_STATE set next to it, so each
// reference the body writes is shorter than the asset URL gh puts in its place.
async function setup(options: Setup) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa", number: 1, status: "started" });
    const file = recordPath(dir);
    const attempt = JSON.parse(readFileSync(file, "utf8")) as AttemptRecord;
    attempt.workspace.path = join(state, "worktree");
    writeFileSync(file, JSON.stringify(attempt));
    writeQaFiles(dir, options.qa, options.files);
    const log: string[] = [];
    const port = fakeQaPort(log, options);
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME,
        wait: () => Promise.resolve(),
    };
    return { state, dir, log, port, run: () => runQaComment(id, deps, STARTED) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const PATHS = ["evidence/a.png", "evidence/b.png", "evidence/c.png"];

function padded(padding: number): QaRecord {
    return record({
        scenarios: [
            scenario({
                expected: `The dashboard shows ${"x".repeat(padding)}`,
                evidence: PATHS.map((path) => screenshot({ path, commit: COMMIT, role: "after" })),
            }),
        ],
    });
}

const FILES = Object.fromEntries(PATHS.map((path) => [path, 10]));

// T30: GitHub's limit holds for the body it receives, after gh rewrote every reference.
describe("The comment limit holds after gh rewrites the references", () => {
    it("refuses, before upload, a body that only the rewrite takes over the limit", async () => {
        const probe = await setup({ qa: padded(0), files: FILES });
        expect((await probe.run()).outcome).toBe("advance");
        const probed = readFileSync(join(probe.dir, "qa-comment.md"), "utf8");
        const reference = relative(join(probe.state, "worktree"), join(probe.dir, PATHS[0] ?? ""));
        const references = probed.split(`](${reference})`).length - 1;
        expect(references).toBeGreaterThan(0);
        const growth = references * (ASSET_URL_CHARS - reference.length);
        expect(growth).toBeGreaterThan(20);

        const target = COMMENT_LIMIT_CHARS - 10; // under the limit before the rewrite
        expect(target + growth).toBeGreaterThan(COMMENT_LIMIT_CHARS); // over it after
        // The padding adds as many characters to the body: it is written once, in the expected result.
        const { run, log } = await setup({ qa: padded(target - probed.length), files: FILES });
        const report = await run();
        expect(posts(log)).toEqual([]);
        expect(report.outcome).not.toBe("advance");
    });
});
```

### T31: `plugins/autonomous/src/qa-comment/qa-comment-stale-digest-report.test.ts`

```ts
import { rmSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { QA_FILE } from "./receipt.ts";
import { renderQaCommentText } from "./report.ts";
import {
    fakeQaPort,
    HOME,
    type PortScript,
    pushedGit,
    THREE,
    THREE_FILES,
    writeQaFiles,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(script: PortScript = {}) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa", number: 1, status: "started" });
    writeQaFiles(dir, THREE, THREE_FILES);
    const log: string[] = [];
    const port = fakeQaPort(log, script);
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: HOME,
        wait: () => Promise.resolve(),
    };
    return { id, dir, log, run: () => runQaComment(id, deps, STARTED) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

describe("A stale-digest refusal reports the comment that is there", () => {
    it("does not call the attempt's posted comment not published", async () => {
        const { run, log, dir } = await setup();
        await run();
        writeFileSync(join(dir, QA_FILE), JSON.stringify({ ...THREE, commit: "def5678" }));
        const again = await run();
        expect(again.outcome).toBe("not-evaluable");
        expect(posts(log)).toHaveLength(1);
        expect(again.comment).not.toBeNull();
        expect(again.write).not.toBe("none");
        expect(renderQaCommentText(again)).not.toContain("comment: not published");
    });
});
```

### T32: `plugins/autonomous/src/stages/external-review/qa-threads-as-earlier-decisions.test.ts`

```ts
import { afterEach, describe, expect, it } from "vitest";

import { attemptDir, resultPath } from "../../attempts/state.ts";
import { ATTEMPT_SCHEMA, type AttemptId } from "../../attempts/record.ts";
import { emptyContext } from "../../context/shared.ts";
import type { PullRequest } from "../../pull-request/port.ts";
import { renderMarker } from "../../publish/markers.ts";
import { ALL_PASSED, CONFIG, comment, thread } from "../../review-bots/test-fixtures.ts";
import { workTask } from "../../select/test-fixtures.ts";
import { ADVERSARIAL_REVIEW_KEY } from "../code-review/prompt.ts";
import { THREADS_KEY } from "../code-review/threads.ts";
import { CHANGE_KEY, CONTEXT_KEY, HANDOFF_SKILL, PULL_REQUEST_KEY } from "../openspec-stage.ts";
import {
    changeFiles,
    installHandoff,
    loggingReaders,
    promptSection as section,
    repositoryAdding,
    temporaryDirectories,
} from "../test-fixtures.ts";
import { EXTERNAL_REVIEW_KEY, type ExternalReviewContext } from "./read.ts";
import { externalReviewStage } from "./stage.ts";

// T32: once QA sits between code review and external review, the threads a QA published are
// earlier decisions too, as the code review's are.

const CHANGE = "read-github-blockers";
const BRANCH = "feature/DOT-121-read-github-blockers";
const ATTEMPT: AttemptId = "linear:DOT-121:external-review:1";
const NOW = new Date("2026-01-01T01:00:00Z");
const PULL_REQUEST: PullRequest = {
    number: 90,
    url: "https://github.com/demo/repo/pull/90",
    title: "feat: read GitHub blockers (DOT-121)",
};
const TASK = workTask("linear", "DOT-121", ["personal", "AFK", "external-review"], {
    title: "Read GitHub blockers",
    description: "Read the blockers GitHub reports.",
});

const dirs = temporaryDirectories("external-review-qa-threads");

afterEach(async () => {
    await dirs.removeAll();
});

const published = (attempt: string, finding: string, heading: string) =>
    thread([
        comment(
            "autonomous-bot",
            `${heading}\n${renderMarker({ kind: "finding", attempt, finding })}`,
        ),
    ]);

describe("External review's earlier decisions", () => {
    it("lists the threads a QA published beside the code review's", async () => {
        const codeReviewThread = published(
            "linear:DOT-121:code-review:1",
            "f1",
            "issue: Retry forever.",
        );
        const qaThread = published(
            "linear:DOT-121:qa:1",
            "f2",
            "issue (non-blocking): Fails the same on the base; pre-existing.",
        );
        const readers = loggingReaders(
            [],
            PULL_REQUEST,
            { ok: true, value: [codeReviewThread, qaThread] },
            {
                checkRuns: { ok: true, value: ALL_PASSED },
            },
        );
        const ready = await externalReviewStage.prerequisites({
            tool: "claude",
            home: installHandoff(dirs.make("home"), "Write a handoff document."),
            task: TASK,
            repository: repositoryAdding(
                { directory: dirs.make("repo"), origin: dirs.make("origin"), branch: BRANCH },
                changeFiles(CHANGE),
            ),
            branch: BRANCH,
            readers,
            externalReview: { config: CONFIG, now: NOW },
        });
        expect(ready.ok).toBe(true);
        const context = ready.ok ? ready.context : {};

        const read: ExternalReviewContext = {
            head: "0ddba11",
            bots: [],
            report: {
                findings: [],
                human: [],
                failedChecks: [],
                passedOn: [],
                bodies: [],
                accounted: [],
                fixedRounds: 0,
                quiet: true,
            },
            rounds: 3,
        };
        const text = externalReviewStage.prompt({
            attempt: {
                schema: ATTEMPT_SCHEMA,
                id: ATTEMPT,
                task: { source: "linear", id: "DOT-121", title: "Read GitHub blockers" },
                stage: "external-review",
                attempt: 1,
                state: "started",
                history: [{ state: "started", at: "2026-11-28T10:00:00Z" }],
                taken: { added: "2026-11-28T10:00:00Z", removed: null },
                workspace: {
                    manager: "worktrunk",
                    repository: "/home/me/repo",
                    inferredFrom: "project",
                    branch: BRANCH,
                    path: "/home/me/repo-worktrees/feature",
                },
                session: null,
                observed: null,
                cleanup: null,
                retained: null,
                agentArgs: null,
            },
            task: TASK,
            resultPath: resultPath(attemptDir("/state", ATTEMPT)),
            context: {
                [HANDOFF_SKILL]: "Write a handoff document.",
                [CONTEXT_KEY]: JSON.stringify(emptyContext()),
                [CHANGE_KEY]: CHANGE,
                [PULL_REQUEST_KEY]: JSON.stringify(PULL_REQUEST),
                [ADVERSARIAL_REVIEW_KEY]: "# Adversarial review",
                [EXTERNAL_REVIEW_KEY]: JSON.stringify(read),
                [THREADS_KEY]: context[THREADS_KEY] ?? "[]",
            },
        });

        expect(text).toContain(`\`${codeReviewThread.id}\``);
        expect(text).toContain(`\`${qaThread.id}\``);
    });
});
```

### T33: `plugins/autonomous/src/qa-comment/evidence-stat-error-reason.test.ts`

```ts
import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { runQaComment } from "./mode.ts";
import type { QaRecord } from "./record.ts";
import { COMMIT, fakeQaPort, pushedGit, qaRecord, scenario, screenshot, writeQaFiles } from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

async function setup(qa: QaRecord, files: Record<string, number>) {
    const state = tempState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, { stage: "qa" });
    writeQaFiles(dir, qa, files);
    const log: string[] = [];
    const port = fakeQaPort(log, {});
    const deps = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit([]),
        home: "/Users/someone",
        wait: () => Promise.resolve(),
    };
    const run = () => runQaComment(id, deps, STARTED);
    return { id, dir, state, run, log };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const ONE = qaRecord({
    scenarios: [scenario({ evidence: [screenshot({ commit: COMMIT, role: "after" })] })],
});

describe("An evidence file that cannot be read is not reported as missing", () => {
    it("reports the stat error of an existing file, not that it does not exist", async () => {
        const { run, log, dir } = await setup(ONE, { "evidence/login-after.png": 10 });
        const evidence = join(dir, "evidence");
        chmodSync(evidence, 0o000);
        try {
            const report = await run();
            const reasons = report.reasons.join("\n");
            expect(posts(log)).toEqual([]);
            expect(reasons).not.toContain("does not exist");
            expect(reasons).toMatch(/EACCES|permission denied/iu);
        } finally {
            chmodSync(evidence, 0o755);
        }
    });
});
```
