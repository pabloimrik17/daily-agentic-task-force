# Design

## Context

- Today the plugin writes labels only. Its one state write is the close (`closeTask`,
  `cancelTask`): Linear's `closeAs` in `label-triage/trackers/linear.ts` reads the issue's
  state and its team's states in one query and moves the issue to the first state of type
  completed or canceled; Beads runs `bd close`.
- A stage label is written in three places: the transition (`transition/apply.ts`: add the
  next stage, read back, remove the stage left, read back), the return to the grill
  (`transition/return.ts`), and label triage (`label-triage/write.ts` for rule and judgement
  writes, `label-triage/answer.ts` for answers). `label-at-creation` only composes the
  labels a creating agent applies; it writes nothing itself.
- The label bootstrap (`--bootstrap-labels`) writes labels without `--apply`, takes only
  `--json` and carries no handoff. Handoff questions are limited to two to four options (one
  of them null), four questions per round, one round, and free text is dropped
  (`autonomous-run` spec).
- Linear teams seen on 2026-12-12: DOT has four unfinished states (Backlog, Todo, In
  Progress, In Review); MON has seven. Both teams have Git automation on, readable through
  `team.gitAutomationStates` one team at a time.
- Beads: `bd statuses --json` lists the built-in statuses with a category (open active;
  in_progress, blocked, hooked wip; deferred, pinned frozen; closed done) and any custom
  status. The triage listing reads only open and in_progress; selection lists more but keeps
  only open and in_progress.
- The configuration file is validated strictly and the plugin has never written it. For this
  person it is kept in a dotfiles manager.

## Goals / Non-Goals

**Goals:**

- The tracker state follows every stage label the plugin writes, for mapped stages of Linear
  teams and of the Beads directory.
- The person sets the mapping once, through the bootstrap, choosing among the tracker's own
  states; the plugin holds no opinion and ships no default.
- A state write never undoes or blocks a stage change.

**Non-Goals:**

- GitHub, Projects included.
- Bringing open tasks in line when a mapping is first saved; they catch up at their next
  stage change.
- Detecting or correcting a state moved by hand.
- A state on launch, on `taken`, on the merge, or at a task's creation.
- Changing how close and merge write the finished state.
- Turning off Linear's Git automation.

## Decisions

### D1. Configuration shape

`sources.linear.states: { "<TEAM>": { "<stage>": "<state name>" } }` and
`sources.beads.states: { "<stage>": "<status>" }`. Keys are the nine stage labels; a stage
left out is unmapped; an empty object is a mapping of no stage, which marks the scope as asked.
State names, not ids: they are what the person reads, `linear issue update --state` takes a
name, and a renamed state surfaces as a notice (D5) instead of a silent wrong write. The block
is optional and has no shipped default, so ADR 0003's defaults file is untouched.
_Alternative_: one mapping per tracker. Rejected in the grill: Linear states belong to the team.

### D2. Where the state is written

One shared function, called with the tracker, the task and the stage just written, after the
stage label was written and read back: at the end of `applyTransition` (every forward
transition that adds a stage label; the merge adds none), at the end of the return, and in
label triage after the read-back of a task whose write included a stage label. It looks up the
mapping (Linear: the team key is the identifier's prefix, `DOT-172` → `DOT`; Beads: the one
directory), returns nothing for an unmapped stage, and otherwise checks and writes the state.

### D3. No read of the task's state

The write is unconditional: no read of the issue's state before, no read-back after; the CLI's
exit code is the result. This keeps the rule that the plugin never reads a task's state to
decide anything, and avoids reusing `CLOSE_QUERY`, which reads `issue.state`. A new query reads
only the team's states by team key (`teams(filter: { key: { eq } }) { states { name type } }`).
_Alternative_: read back the state like the labels. Rejected: a read-back is a read of the
state, and a failed state write is only a notice.

### D4. Finished states rejected in three places

The configuration loader can reject only Beads `closed` offline. The bootstrap never offers a
finished state. Before each write, the team's states (or `bd statuses`) are read and a mapped
state that is finished or absent is refused with a notice. Finished means Linear types
`completed` and `canceled`, or the state named Duplicate (as `isExcluded` does today), and
Beads `closed` or any status in the `done` category.

### D5. Failure is a notice, never a failure of the stage change

A refused or failed state write adds a note naming the task, the team (or Beads directory),
the state and the error: `Settlement.notes` for the transition, the return report's detail
for the return, and the task's entry in the triage report. The stage change stays `applied`
and its exit code is unchanged. Nothing is retried; the next stage change writes again.

### D6. The bootstrap asks one free-text question per unmapped scope

The handoff's two-to-four options cannot offer DOT's four states plus "leave unchanged" plus
the null option, let alone MON's seven, and one question per stage would mean nine questions
per team over many rounds. So the bootstrap carries a separate list of mapping questions, one
per Linear team or Beads directory without a saved mapping, shaped like handoff questions so
the command asks them with the same tool. Each has two options, "Leave unchanged" (saves an
empty mapping) and the null option, and its text numbers the offered states and names the nine
stages; the answer is typed through "Other" as `<stage>=<number>` pairs separated by spaces.
Code parses and validates it; the agent passes the text verbatim. At most four questions are
asked per round, as the asking tool allows; the bootstrap is run again for the rest.
_Alternatives_: one question per stage paged across rounds (many rounds, still cannot list
seven states); asking the agent to interpret a free reply (moves parsing to the LLM tier); a
skeleton written into the file for the person to edit (the definition asks for a question).

### D7. State mapping mode saves the answer

`--apply --state-mapping <id>=<answer>` (repeatable, with `--json`) runs nothing else. The id
is `state-mapping:<source>:<scope>:<digest>`, the digest a short hash of the offered state
names in order; the mode reads the states again and rejects a stale answer, so a number always
means the state the person saw. It reads the configuration file as raw JSON, sets only that
scope's entry, validates the result with the strict loader, and replaces the file atomically
(temporary file and rename), writing JSON with four-space indentation and keeping key order.
_Alternative_: route it through answer mode. Rejected: answer values are comma-separated
labels, and a mapping answer is text with its own syntax.

### D8. Scopes the bootstrap asks about

Every team `linear team list --json` returns (the Linear reader already reads all teams), and
the configured Beads directory. A scope with a saved mapping, empty included, is not asked; to
change a mapping the person edits it or deletes it and runs the bootstrap again.

### D9. Git automation warning

For each Linear team with a saved mapping, the bootstrap queries `team.gitAutomationStates`
for that team alone and warns when any automation moves issues to a state. The outcome and
exit code are unchanged. The README recommends turning it off; the plugin does not.

### D10. Beads listings follow the mapping

The triage listing (`bd list --status open,in_progress`) and the selection reader's filter
add every status named in `sources.beads.states`. Without it, a task mapped to `blocked` or a
custom status would vanish from the plugin, which would then be deciding by state. Linear needs
nothing: its listings drop only finished states, which a mapping cannot name.

## Assumptions

Made without a human (AFK proposal preparation); each is open to review.

- A1. The bootstrap is `--bootstrap-labels`: the definition's `--bootstrap` names the
  existing flag.
- A2. The mapping questions use a free-text answer with a fixed syntax (D6), an exception to
  "free text is dropped" that applies only to them.
- A3. Saving the mapping is a separate mode that needs `--apply` (D7); `--bootstrap-labels`
  itself still saves nothing and still rejects `--apply`.
- A4. Only scopes without a saved mapping are asked; an empty mapping marks a scope as asked.
- A5. A finished or missing mapped state is refused at write time with a notice; only Beads
  `closed` is rejected when the configuration loads.
- A6. No read-back of the state; the CLI's exit code is the result.
- A7. A stage set at a task's creation writes no state: it is not a stage change by the
  plugin.
- A8. A failed bootstrap read of a scope's states makes its source not evaluable (exit 3).
- A9. Beads listings widen to the mapped statuses (D10).
- A10. Config: team keys under `sources.linear.states` are not validated beyond being keys; Linear finished state names are not checked at load (only at write time, A5); Beads `closed` is matched exactly.
- A11. Trackers: Linear team states are returned in Linear's position order; Linear "finished" includes state type duplicate as well as the name Duplicate; an unknown team key makes the states read fail, naming the command.
- A12. Trackers: the `bd statuses` parser treats custom statuses like built-in ones (name, optional category); the shape of custom statuses was not seen in a real directory.
- A13. Trackers: Git automation entries with no target state are skipped.
- A14. Listings: the selection reader keeps requesting `blocked,deferred` as before; only its visibility filter widens to the mapped statuses.
- A15. State write: it runs only when the flow has the configuration (the transition's config is optional and every real caller passes it).
- A16. State write: the return's notice goes in its reasons, because the return report has no detail field.
- A17. State write: label triage writes states after all of a run's label writes.
- A18. State write: when the scope's states cannot be read nothing is written and a notice is given.
- A19. State write: the notice reads `<source> <id>: state <S> of <team K | Beads directory D> not written: <reason>`; the Linear team key is the text before the first `-`.
- A20. Bootstrap: the "Leave unchanged" answer value is `none` and saves `{}`.
- A21. Bootstrap: the report carries top-level `mappings` and `mappingQuestions` (step `state-mapping`), and the text report ends with a `mapping questions: <JSON>` line.
- A22. Bootstrap: at most four mapping questions per bootstrap; the rest are asked at a later run.
- A23. Bootstrap: a failed Git automation read also makes Linear not evaluable; the warning is read for every team with a saved mapping, an empty one included.
- A24. State mapping mode: saved stages are written in pipeline order and a new team key goes last.
- A25. State mapping mode: a malformed or foreign question id is rejected in the report (exit 3), while a malformed `--state-mapping` value or a repeated id is a usage error (exit 1); one rejected answer does not stop the others; the mode takes no run lock.

## Risks / Trade-offs

- [The plugin rewrites `config.json`] → A file kept in a dotfiles manager drifts from its
  source, and its formatting is normalised. The README says to add the file back after saving
  a mapping; the mode changes only one entry and validates before replacing the file.
- [Git automation moves states too] → The state can disagree with the label between stage
  changes; the bootstrap warns and the README recommends turning it off.
- [A state renamed in Linear] → Every write for that stage becomes a notice until the person
  updates the mapping.
- [The free-text exception] → A mistyped answer saves nothing and is reported rejected; the
  person runs the bootstrap again.
- [Size] → The change touches the trackers, the transition, the return, triage, selection,
  the bootstrap, a new mode and the command. The bootstrap and its mode (D6 to D9) could ship
  separately after the writes (D1 to D5, D10), with mappings written by hand meanwhile.
- [Extra CLI calls] → One team-states or `bd statuses` read and one write per mapped stage
  change; unmapped stages cost nothing.
