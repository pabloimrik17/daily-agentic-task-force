# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- **Three prompt shapes.** The seven stages from `proposal` to `wrap-up` build a list of titled sections that `openspecPrompt` numbers, and refer to each other's sections by title. `grill-me` writes its headings `### 1.` to `### 5.` by hand and refers to them by number. `ready-to-merge` is two numbered steps and a list of constraints.
- **`commands/run.md` leaves no room for a briefing.** It relays the script's report verbatim, allows one short sentence of the agent's own, and then puts the question with the question tool. In `ready-to-merge`, and in an `HITL` session that asked nothing before its transition, that question is the first request.
- **The task's context** (`TaskContext`) is read once at launch for the seven stages and kept under `CONTEXT_KEY`. `grill-me` reads it too, through `readObsolescence`, and keeps only the last definition and the return's reason. `ready-to-merge` reads none. `createdAt` is in the context, but `renderContext` does not print it.
- **Attempt numbers are per machine**, so a repeated stage can be attempt 1.
- **In flight:** `agentic-task-v748` and its subtasks decide which authors' text the context holds and how it is shown.

## Goals / Non-Goals

**Goals:**

- One text for the briefing of every stage, so the prompts cannot drift.
- The prompts of an `AFK` task from `proposal` to `wrap-up` stay the ones of today, character for character.

**Non-Goals:**

- Checking in code that an agent gave its briefing, or where. Tests see only the prompt.
- Changing `commands/run.md`.

## Decisions

### D1. One module writes the instruction

A new `stages/briefing-prompt.ts` returns the briefing's lines from three facts: the version (`detailed`, `short`, or `short` with the pull request), the task's creation date for the detailed one, and whether the stage is repeated. Each prompt places the lines; none rewords them.

The text, for a detailed briefing of a repeated stage:

```markdown
Before you first ask the human for anything, remind them of the task with a briefing: they filed it a while ago, and its id and title may not bring it back.

- Put it at the top of the first message that asks them for anything: a question, a choice, a confirmation, a failure for them to decide on, or a look at your work, such as a plan, a finding triage or the finished result. Do not give it at the start of the session, and give it only once. If this session asks the human nothing, give none.
- When that first request is a question a command or a tool asks for you, such as the one `/autonomous:run --apply --transition` hands off, write the briefing in the session just before you run it: there is no room for it afterwards. If the command then asks nothing, do not repeat the briefing.
- In at most 150 words, say where the task comes from and when it was created (2026-11-15), the problem it solves, and what is already decided.
- This is another attempt at this stage for this task. Add one sentence, beyond that limit, on what changed since the previous attempt, or since the task last left this stage. If you find no trace of it, say only that this is a new attempt.
- Leave out what this stage does and what you will ask: the human knows the stages, and the request follows right below.
- Write it as plain text in this session only: never in the task, the pull request or a file.
```

For a returned grill whose last definition is the task's creation, the fourth line reads instead: "The task was returned to this stage without ever having been grilled. Add one sentence, beyond that limit, on why it came back and what changed since it was filed." Section 1 of the same prompt says that such a task has never been grilled. The usual line asks what changed "since the previous attempt, or since the task last left this stage", and such a task has no finished grill to compare with. What it has is the reason it came back and the time since it was filed.

The short version differs in two lines, the second and the third. In the second, before "If the command then asks nothing", it adds a limit for the message written before the command: "A text longer than a sentence or two written there can reach the human condensed, with points missing. So make that message the briefing alone, with no word on your own work, in two plain sentences of at most 12 words each: the first on what the task is for, the second on where it stands, such as whether its pull request is still open." For `ready-to-merge` the second sentence is on "where it stands and what its pull request changes". For a repeated stage the size is "three plain sentences of at most 8 words each", and the line ends with ", the third on what changed". The limit is there because the agent's longer texts right before a tool call can reach the person as a condensed progress update, while two or three short sentences mostly arrive as written. The detailed version has no such limit: its points do not fit in so few words.

The third line of the short version reads: "In two or three sentences and at most 60 words, say what the task is for and where it stands." For `ready-to-merge` it goes on: "…, where it stands and what its pull request changes. Read the pull request for that first (`gh pr view`, `gh pr diff`), changing nothing on it; if you cannot read it, use its title and the description above."

The implementation may polish the wording; the specs fix what it must say.

*Alternative:* the text in `renderPrompt`, the frame every stage shares. Rejected: the frame does not know the autonomy or the stage's context, and `test` uses it too.

### D2. Where each prompt places it

| Prompt | Place |
| --- | --- |
| `proposal` to `wrap-up`, `HITL` | a section `Briefing`, right after "Working with the human (HITL)" |
| the same, `AFK` | nothing |
| `grill-me` | an unnumbered `### Briefing`, right before `### 1. Obsolescence check` |
| `ready-to-merge` | a `Briefing:` block between the steps and the constraints; step 1 starts by giving it, then runs the transition |

The place in the prompt is not the moment in the session, so each instruction names the moment. In the grill it comes before section 1 because an obsolete, drifted or returned task makes the check's outcome the first message. Where the obsolescence specs say that the grill "opens" by proposing the close or with the return's reason, the briefing is the top of that same message.

Adding a section after the `HITL` one moves the numbers of the sections after it, which only their tests name.

The first request of each stage, for whoever checks the prompts:

| Stage | First request |
| --- | --- |
| `grill-me` | the close proposal, what drifted, the return's reason, or the first round of questions |
| `proposal` | a gap in the definition, else the review of the proposal |
| `implement` | a gap or a deviation, else the quick look |
| `verify`, `code-review`, `external-review`, `wrap-up` | uncommitted changes to settle, else the finding triage, a doubt or a decision, else the review of the outcome or the approval question |
| `qa` | a missing tool or another question, else the checked plan |
| `ready-to-merge` | the merge question |

A failure the prompt tells the agent to take to the human is a request too, and can come before any of these.

### D3. The briefing goes before the command, not inside it

The agent writes the briefing and then runs `/autonomous:run --apply --transition …`. If the transition is refused, the person reads the briefing and then the reason, which still helps them place it.

*Alternative:* let `commands/run.md` put text between its report and its question. Rejected: that file keeps its relay strict on purpose, serves people who type the command, and the definition leaves the questions as they are.

### D4. What counts as a repeated stage

A function in the same module answers yes when any of these holds:

1. the attempt's number is above 1;
2. the context holds a stage summary comment of the same stage for this same task, recognised by the header persist mode writes;
3. for `grill-me`, the context the stage kept holds a return's reason.

The second covers a stage repeated on another machine, at no cost: the comments are already read. `definition.ts` recognises such a header for `grill-me` and `proposal`; the function is exported and takes any stage that persists. Of the comment's attempt id only the task is compared, so a comment that holds another task's summary does not count. The attempt number is not compared: two machines number apart, so it may equal this attempt's own. GitHub task ids are compared ignoring case, because GitHub ignores it in `owner/name` and the id spells that as the machine's configuration does.

`ready-to-merge` has no context and leaves no stage summary, so only its number counts. Reading its comments for this would be a new tracker read.

An attempt whose session was never created uses a number too. The next one then asks for the sentence with nothing to tell, which is why the text says what to do when there is no trace.

*Alternative:* the count of rounds in the external review's and the wrap-up's reports. Not needed: a round that acted always leaves a stage summary, so the second signal covers it.

### D5. The grill keeps the context it reads

`grill-me/stage.ts` reads the context once, passes it to `obsolescenceContext` as `proposal` does, and keeps it under `CONTEXT_KEY`. `readObsolescence`, whose only caller this is, goes away; the reason for a failed read stays the same text. The order of the checks stays: skills, context, lagging label.

The Context section uses `contextSection`, whose `stage` parameter also accepts `grill-me`, so the rule on trusted authors reaches the grill with no work here.

It is an unnumbered `### Context`, right before `### Briefing`, and one entry in the list the prompt joins. Nothing else names it: the briefing says "what is already decided", not "the comments in the Context section". The creation date and the repetition come from the stage's context, not from the section, so they survive its removal. The opening sentence of the prompt, which lists sections 1 to 5, does not change.

A returned task's stage summary then appears twice, quoted in section 1 and among the comments. Leaving it out of either would tie the two together.

### D6. The creation date

The detailed briefing prints `createdAt` as `YYYY-MM-DD`. A date that cannot be parsed is left out rather than failing the launch, since the prerequisites fail already when they need it.

## Assumptions

Made while preparing the proposal, with no human to ask:

- The sentence of a repeated stage does not count towards the 150 or 60 words: the definition calls it an addition to "the same version".
- What the pull request changes does count towards the 60 words of `ready-to-merge`.
- A repeated stage is recognised by its stage summaries as well as by its number (D4). The definition names only the returned grill as an exception to the number.
- In `ready-to-merge`, the session itself reads the pull request. The definition's limit is on what a launch reads.
- An `AFK` prompt "does not mention" a briefing in its own instructions. The task's description and comments, which it quotes, may hold the word, as this task's do.

Made while implementing it:

- The list of what counts as a request is wider than the proposal had it ("a question, a choice, a confirmation or a look at finished work"). Reading the rendered prompts showed that the first request of `verify`, `code-review`, `qa`, `external-review` and `wrap-up` can be a finding triage or a plan, which are not finished work, and that a failure taken to the person was not named. D1 and the spec now name them.
- The creation date is the UTC day of `createdAt`, so near midnight it can differ by one from the person's own calendar.
- In the grill, the Context section tells the agent to weigh the material "with the description above during the grill". The later stages each have a sentence of their own there, and the design named none for this one.

Made while verifying it, with no human to ask:

- A task returned to a grill it never had gets a sentence of its own (D1), whatever the attempt's number. It needs no words for a missing trace: the return's reason is in the prompt.

## Risks / Trade-offs

- [An agent gives the briefing too early, or forgets it after hours of work] → The instruction names the moment and the common first requests, and `ready-to-merge` has it as part of a step. Only use shows whether it holds.
- [The question tool covers the text above it in some interfaces] → The briefing is still in the session, just above. Changing the questions is a non-goal.
- [Many comments make a long grill prompt] → Accepted for the trial; the later stages carry the same text, and removing the section is one line.
