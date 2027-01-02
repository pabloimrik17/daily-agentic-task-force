# Design

## Context

See proposal.md for the problem. Today, in `plugins/autonomous/src`:

- `select/readers/github.ts` lists each issue with its title and body; `stages/prompt.ts` puts them in every prompt as they are. Nothing reads who wrote them.
- `openspecChecks` in `stages/openspec-stage.ts` holds the checks that proposal, implement, verify, code-review, qa, external-review and wrap-up share. `ready-to-merge` and `grill-me` have their own prerequisites. Selection and launch both run a stage's prerequisites, and a failure already makes a stuck task.
- `context/github.ts` reads the parent's body with a second call, and `context/render.ts` renders it unquoted.
- `trust.ts` holds the association rule. `persist/splice.ts` holds the layout of a saved definition; its separator matches only `\n`.
- Label triage derives `proposal` from an autonomy label that is present, from an alias or from a judgement.

Read from GitHub's GraphQL API on 2027-01-02, on public issues:

- `Issue` gives `author`, `authorAssociation`, `lastEditedAt` and `editor`, and an actor's `__typename` is `User`, `Bot`, `Mannequin`, `Organization` or `EnterpriseUserAccount`. `gh issue view --json` has none of the edit fields.
- A rename is a `RENAMED_TITLE_EVENT` of the timeline and does not change `lastEditedAt`: oven-sh/bun#51916 was edited at 19:30:47 and renamed at 19:30:58.
- Title and body changed in one save carry the same second (oven-sh/bun#46778).
- Bodies written on the website hold `\r\n`.

## Goals / Non-Goals

**Goals:** one verdict per issue, made in one place and used by the launch gate, the prompt and label triage. Any doubt counts as not trusted or as unreadable.

**Non-Goals:** the models that name a session, compare candidates, advise a session or judge a scope still receive a task's raw text. Those calls already fence it as untrusted data, and the task is about stage prompts. The `test` stage does not change.

## Decisions

1. **One GraphQL query per issue** (agent). It asks for `title`, `body`, `author`, `authorAssociation`, `lastEditedAt`, `editor` and the last `RENAMED_TITLE_EVENT` (`createdAt`, `actor`), through `gh api graphql`. A pure function in `trust.ts` turns the answer into three facts: whether the author is a trusted author, and a verdict with its reason for the description and for the title. Separate reads could mix an old author with a new text.
2. **The rule.** Only a `User` is a person. `lastEditedAt` set with a null `editor` is an unknown writer. `lastEditedAt` null means that the author wrote the text. The author and the editor are compared by login. The title follows its last rename in the same way. Otherwise it is trusted when the description is trusted, `lastEditedAt` is set, and the last rename is absent or strictly earlier. The editor may be another person or a trusted author: without the second case, an owner's issue that a bot renamed could not be cleared by the owner's own grill. On a tie in seconds the rename's own actor decides, since the order is unknown (agent).
3. **The text judged must be the text used** (agent). The prompt's text comes from the listing, read earlier. When the query's title or body differs from it, the prerequisites are unreadable, and the next run reads both again. The query gave the same text as `gh issue list` for the 30 newest open issues of oven-sh/bun. The implementation compared it again, and it was the same for oven-sh/bun#5000 and #51759, whose bodies have `\r\n`. Replacing the task's text with the query's was the alternative; it would leave the session's name and the advice made from another text.
4. **A reader per source in `StageReaders`.** For Linear and Beads it answers "trusted" with no call, so no check asks which tracker it has. The check goes into `openspecChecks` just before the context is read, so a stopped task costs no context read. `ready-to-merge` runs it last, so that a pull request merged by hand keeps its own reason. `grill-me` reads the same facts but fails only when they cannot be read.
5. **The facts travel in `StageContext`, and `renderPrompt` applies them.** It is the one place that writes the title and description, so no stage can miss the rule. It quotes and marks what is not trusted, which only a grill can hold, and swaps an untrusted author's original description for a note. A stage that read no facts (`test`) renders as today. The note does not tell the agent to go and read the part.
6. **The original description is cut whatever the line endings** (agent). A person who approves an issue by editing it on the website turns the separator into `\r\n`, and today's match would then keep the stranger's text. The cut applies to a text whose first line is `## Definition`, and starts at the first line that is exactly `## Original description`, with the `---` above it. It needs no intact separator, so a damaged one leaves out more, never less. `definitionOf` and `spliceDefinition` keep their behaviour; the helper sits beside them.
7. **The parent uses the same query** in place of today's body-only call, so it costs no extra call. The reader decides what the context holds: no description, the definition alone, or all of it, with a line in `notes`. The renderer quotes what it gets, for every tracker, and the section's opening says that it is material (human: quote it for Linear and Beads too).
8. **Titles are quoted for GitHub contexts only** (agent). The definition says that Linear and Beads change only in the parent's description. The GitHub reader sets a flag in the context that the renderer follows.
9. **Triage reads the facts only for GitHub tasks with no stage label**, one call each, before any derivation. Text that is not trusted replaces every other source of the stage: a present autonomy, an alias or a judgement. A failed read leaves autonomy and stage undecided for that task alone; the step stays evaluable, as when a description cannot be read for a judgement. The read has no cap, like the other rules.
10. **The questions mode of label triage does not change** (agent). It writes nothing, and a person answers its question; an `AFK` answer on a stranger's issue still meets the launch gate. Such a question is rare, since triage no longer leaves the autonomy of these tasks in doubt.
11. **Where the requirements live** (agent). The rules about the context and the prompts are added in the new capability, not as changes to "The run gathers the task's context" and "The grill-me prompt holds the task's context", which pabloimrik17/daily-agentic-task-force#127 modifies. Two open changes touch `ready-to-merge-stage`, so that delta adds a requirement too. In label triage, only "The stage follows the autonomy" contradicts the new rule, so only it is modified, from the text on `main`. The exception to the judgement is an added requirement, as the one for marked tasks is.

## Assumptions

- Everything marked (agent) above.
- "Every stage after the grill" includes `ready-to-merge`, whose prompt holds the title and the description.
- The original description is left out in every prompt, another grill's included, because the definition says "the prompt" without naming a stage.
- A stranger's issue that a person approved without a grill keeps its whole text: the edit approved all of it.
- An issue opened by a bot, such as a review bot, is not trusted until a person edits it or grills it.
- The reason names the role of the writer, not the login.
- "Reported as stuck" holds for a task that selection chose. A launch named with `--task` has no list of stuck tasks: it reports `launch` waiting with the same reason.

Made while implementing:

- `main` was merged into the branch first, because it had changed label triage since the proposal. The text of "The stage follows the autonomy" on `main` is still the one this change modifies.
- A field that is missing from GitHub's answer is an error; only an explicit null means "never edited", "deleted" or "unknown". An editor with no edit date is an error too.
- A deleted author's text that a named person edited last is trusted: that person is not the author, whose account GitHub no longer names.
- A machine account that GitHub types as `User` counts as a person, as does an app that acts with a person's token: GitHub does not tell them apart.
- The reason of a stopped launch says to edit the description, whichever text is not trusted: a rename alone never clears a description, while an edit of the description also clears a title last changed before it.
- `select` leaves the prerequisites of a task that goes to another host to that host's launch, as it did before, so the check runs there. A host on an older version of the plugin does not have it.
- In label triage, the autonomy of a task whose text is not trusted, or whose writers could not be read, takes the state `deferred` that an autonomy left to the grill already has. Nothing derives, judges, asks or marks from that state. The counts and conflicts of the report still come from the labels as read.
- `renderPrompt` throws when a stage other than `test` has no facts, so a stage that forgets them cannot render a stranger's text as it is.
- A text is split into lines at `\r\n`, `\n` and a lone `\r`, both to quote it and to find the original description. Quoting comments and the grill's return reason follows the same rule now.
- A description that is not trusted is quoted whole, the saved definition included, since the cut applies to a trusted one only.
- An empty description, the task's or the parent's, and an empty original description get no mark and no note: nothing was left out.
- After a failed read a marked task keeps its mark, and its scope is still decided.
- An account that is neither a `User` nor a `Bot` is never trusted, whatever its association.

## Risks / Trade-offs

- [A rename by a stranger during a grill is approved when the grill saves its definition] → accepted in ADR 0022: an edit approves the title the text stands under.
- [A save that changes no text may leave no edit on GitHub, so it would clear nothing] → the README says that the text must change.
- [GitHub shows a member with private membership as `CONTRIBUTOR` or `NONE` to some tokens] → their issues stop after the grill with the reason, and an edit by another person clears them.
- [Tasks already past the grill can stop on the first run after the update, such as issues opened by a bot] → they are reported as stuck with the way to clear them.
- [pabloimrik17/daily-agentic-task-force#127 and #270 change `context/github.ts`, `context/render.ts`, `contextSection`, the stage prompts or `trust.ts`] → expect conflicts in whichever merges later. Keep both rules, and use #127's "Not read" style for the new lines.
- [The cover of a pull request takes the definition with `definitionOf`, which does not find the separator on `\r\n` text, so it can copy a section of the original description] → it behaved so before this change, and a pull request's text belongs to agentic-task-v748.1.2; left for a follow-up.
- [The obsolescence check sends the agent to read the state of the parent and the sibling tasks, so a session can still open a text that the prompt left out] → accepted: the prompt never asks it to follow that text.
- [ADR 0022 and the glossary terms are only in #247] → this change does not copy them. Merge #247 first, or the README's link to the ADR leads nowhere.

## Migration Plan

Nothing to migrate: no stored data or configuration changes. Going back to the previous version restores today's behaviour.
