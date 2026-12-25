# End-to-end re-run: add-loop-update-check (DOT-182)

Run on 2026-11-29, 15:31 to 15:37 Europe/Madrid, with the person present,
after the adversarial review's fixes. The plugin was the branch at `1001d16`.

## Setup

- A scratch `CLAUDE_CONFIG_DIR`, so the person's own plugin install and cache
  were not touched.
- A local marketplace, `datf-e2e2`, whose `autonomous` entry has a git source:
  a local repository holding a copy of the branch's plugin. Each new version
  was a commit there and a version bump in the marketplace. A directory source
  does not serve: Claude Code loads a plugin from a directory marketplace
  straight from its folder (`readFromFolder`), so the runner never sees an
  installed copy.
- `AUTONOMOUS_CONFIG` with every source disabled and
  `runner.updateCheckMinutes: 1`, so iterations launched nothing, and
  `AUTONOMOUS_STATE` in the same scratch directory.
- One interactive Claude Code session (2.1.332, Opus 5.5) started with those
  variables. The loop was started from it with
  `/autonomous:loop --apply --interval 1`.

## Steps and lines

1. Start: the update check printed `autonomous 2.8.0-e2e.5 is current`, and
   the loop started from the cached `2.8.0-e2e.5` (the root in
   `loop.args.json`).
2. Automatic restart: `2.8.0-e2e.6` was published at 15:31:56. The loop
   recorded
   `15:32 ↻ update 2.8.0-e2e.5 → 2.8.0-e2e.6: restarting the loop · /reload-plugins to load it here`.
   The session ran `Skill(autonomous:loop-restart)` on its own.
   `--restart-loop` printed
   `autonomous 2.8.0-e2e.6 installed (this session runs 2.8.0-e2e.5) · /reload-plugins to load it here`
   and `loop stopped`, and the session started its `start:` line. At 15:33:18
   the loop's recorded root was `2.8.0-e2e.6`.
3. Held release: `2.8.0-e2e.7`, declaring the hold `e2e-hold`, was published
   at 15:34:00. The loop recorded
   `15:34 ⚠ update 2.8.0-e2e.6 → 2.8.0-e2e.7 waits for you: the e2e run holds this release · /autonomous:loop-restart when ready`.
   The session showed it, started `--notices 3` again, and showed the 15:35 and
   15:36 notices.
4. Hold question: the person ran `/autonomous:loop-restart`. It showed
   `update 2.8.0-e2e.5 → 2.8.0-e2e.7 waits for you: the e2e run holds this release`
   and asked `Use 2.8.0-e2e.7` or `Later`. The person answered
   `Use 2.8.0-e2e.7`. The state directory recorded
   `{"accepted":["e2e-hold"]}`, the loop stopped, and at 15:37:37 its recorded
   root was `2.8.0-e2e.7`. Its first notice was
   `15:37 ⏸ nothing to launch: select: no open task · next 15:38`.

## Findings

- Before this run, `commands/loop.md` and `commands/loop-restart.md` listed a
  held line as a case that "starts nothing", so a relay that read the rule
  literally stopped relaying. Fixed in `1001d16` before the run; step 3 shows
  the relay waiting again.
- A runner-only rehearsal in the same kind of sandbox, with the relay's steps
  run by hand, found that `--restart-loop` run from a copy that is not
  installed (a checkout) restarts the loop on the copy it recorded. That copy
  announces the same update after its first iteration, so the loop restarts
  once per iteration. A normal start does not reach it. Moved to DOT-184.
- The held line of `/autonomous:loop-restart`'s check names the session's
  version (`2.8.0-e2e.5`), not the loop's (`2.8.0-e2e.6`), because that check
  runs from the session's copy (design D4). Noted, not changed.
- The relay added sentences of its own between notices, against both commands'
  rules. Noted, not changed.

## Not covered

- A marketplace hosted on GitHub, and Claude Code's own `autoUpdate`.
- The stop 13 days after the loop's version was replaced, and the daily repeat
  of an unanswered line: covered by tests only.
