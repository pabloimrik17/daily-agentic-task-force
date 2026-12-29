# Design

## Context

See proposal.md, "Why". The title is built in one place (`sessions/naming.ts`) from the task and the stage. The launch notice is built from the launch step's report data (`loop/notices.ts`, `launchedLine`), which carries no autonomy today. The logbook header (`logbook/header.ts`) already receives the autonomy from both its callers, `logbook/logbook.ts` and `merge/entry.ts`. Reconcile matches a session by the title its record holds.

The task's definition dates from before loops could dispatch a launch to another machine, which added a `⌂` mark to the title.

## Goals / Non-Goals

**Goals:** one source for the autonomy emojis, read by the title, the notice and the heading.

**Non-Goals:** renaming open sessions; changing the attempt record or the host protocol.

## Decisions

**D1. The autonomy emojis live beside the autonomy labels.** `label-contract/contract.ts` gets one function from `AutonomyLabel | null` to 🌴, 🙋 or ❔. Every caller finds the label with `labels.find(isAutonomyLabel) ?? null`, as the header does today. The 🦾 and 📡 marks belong to the title only, so they stay in `sessions/naming.ts`. Alternative: a field on each stage, rejected because autonomy does not depend on the stage.

**D2. A dispatched session is titled `📡|<autonomy><stage> …`.** The definition gives no place for `⌂`, and the owner chose 📡 in place of 🦾 after seeing the options drawn. On the machine where the session runs, 🦾 says that it was launched from that machine and 📡 that a loop on another one launched it. The mark is set at launch and does not depend on where the list is read. Both titles take 8 columns before the name. Alternatives: `🦾|⌂ `, built first and replaced because it takes 2 more columns and looks loose beside the emojis; `🦾📡|`, rejected for four emojis in a row and 2 more columns; no mark, rejected because the list would not tell the dispatched sessions apart. `⌂` stays the mark of the hosts in the loop's notices.

**D3. The launch data carries the autonomy.** `LaunchData` gets `autonomy`, the label or null. A local launch reads it from the task the launch read, the same labels as the title. A launch on another host takes it from the selected unit (`SelectedUnit.autonomy`), which already holds it. Alternative: adding it to the host's `launched` answer, rejected because the answer rejects unknown keys, so machines on different versions would stop understanding each other.

**D4. `renderHeader` composes the pair.** It already receives `autonomy`, so it adds the emoji itself and neither caller changes. `renderDiscardEntry` receives none and stays as it is.

**D5. Only launch notices change.** The `⋯ launch <emoji> <stage>` step line keeps the stage emoji alone: the definition names the launch notice only. The `▶ launched … · label-triage follows` line of a run outside a loop shares `launchedLine`, so it shows the pair too.

## Assumptions made in implementation

- A local launch sets `autonomy` in the same place as the title, so a launch that stops before it reports null even when the task has a label. Nothing reads it then: the notice is shown only for a launch with an attempt.
- A launch notice for a stage that declares no emoji shows the autonomy emoji alone before the stage name.

## Risks / Trade-offs

- [`|` or a new emoji is altered by a session manager, so a title no longer matches its record] → QA launches one real session in each manager and checks its title and its reconcile.
- [A terminal draws 🛠️ at another width] → unchanged from today: the stage emojis stay.
- [On another host, the labels change between selection and launch] → the notice shows the autonomy at selection, the title the one at launch. Accepted: the window is one launch long.
- [A host runs an older plugin version] → its sessions keep the former title until it updates; the loop matches nothing by title across machines.

## Migration Plan

None. Only new launches use the new title. Rolling back restores it for later launches.
