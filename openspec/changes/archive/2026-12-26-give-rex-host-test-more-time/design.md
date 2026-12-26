# Design

## Context

See proposal.md - Why. No Vitest configuration sets `testTimeout`, so every test has the default 5 s.

Measured on 2026-12-24 with a load average above 100 on 12 cores (from the task): the first execution of a new script took 0.6 to 1.2 s and the second about 0.02 s; the rex test alone, with a 60 s limit, passed in 1.6 to 2.2 s.

Measured on 2026-12-25 with a load average of about 16, running only the three files (4.3 s in total):

| Test | Time |
| --- | --- |
| rex: finds `claude` and `bun` with a bare PATH | 3.6 s |
| oxfmt config: first test of the file | 2.9 s |
| beads sync: asks the configured database | 1.9 s |
| oxfmt config: each later test | about 0.2 s |

A first execution of a new script alone took 0.9 s, and the second 0.01 s. That the macOS malware scanner causes this is likely, not proven.

## Goals / Non-Goals

**Goals:**

- The three test files have room for a slow first execution or a cold start several times slower than the ones measured.
- A test that hangs anywhere else is still caught after 5 s.

**Non-Goals:**

- Making the first execution faster, or finding out why it is slow.
- Raising limits of tests that do not execute new files or start `oxfmt`.
- Changing the pre-push hook.

## Decisions

### Longer limit, not a test without new files

The rex test runs the script the host contract builds and reads which `claude` and `bun` answered. Executing the fake binaries is what proves the resolution end to end.

Alternative: have the contract send `command -v claude`, which looks the name up in the script's `PATH` without executing the file. It would avoid the first execution. Not chosen: the task asks first for more time, and reading which binary answered proves more than a lookup.

### 30 s, set where the slow work is

- rex and beads sync: the limit goes on the one test, as `it(name, { timeout: 30_000 }, fn)`, the form `plugins/autonomous/src/exec.test.ts` uses.
- oxfmt config: the limit goes on the `describe` block, because whichever test runs first pays the cold start, and that changes with a filter such as `-t`.

30 s is about eight times the slowest time measured above, and other tests here that start processes already use it. A hung rex or beads sync test still ends in half a minute. The oxfmt tests use `spawnSync`, which blocks the worker, so no Vitest limit interrupts a hung `oxfmt`, today or after this change; the longer limit only helps a slow run that finishes.

Alternatives: 15 s leaves about four times, thin for a load that already made the rex test fail; 60 s only delays the report of a hang.

### No global change

The global `testTimeout` stays at its default, as the task requires.

## Assumptions

Made without a human, for review:

- 30 s is enough room. The time of the rex test inside the full suite at a load above 100 was not measured: it is only known to have passed 5 s.
- The beads sync test gets the longer limit although it has not been seen to time out: it executes a new file, and 1.9 s on a lightly loaded Mac leaves little room.
- The oxfmt tests get it too: one timed out on 2026-12-24. Its cost is read as a cold start of `oxfmt`; that was not isolated.
- No other test executes a file it has just written. This comes from a search of the test files for shebang lines and executable modes: `codex-teammates.test.ts` writes executable files but only reads their mode, and the other tests in `beads-sync.test.ts` do not execute the fake `bd`.

## Risks / Trade-offs

- [A much busier Mac could still pass 30 s] → The push fails with a timeout that names the test; the limit can be raised then.
- [A hang in the rex or beads sync test takes 30 s to report] → Accepted: it affects only these tests.
- [The open pull request for DOT-271 (#224) adds tests to `rex.test.ts`, and new files whose tests execute scripts they write, such as `ask.test.ts` and `computer.test.ts` under `plugins/autonomous/src/hosts/`] → The implementation repeats the search on its base, so tests merged by then get the same limit. Tests merged later need their own.
- [The load that caused the failures cannot be reproduced on demand] → The limit is checked only by a simulated slow execution.
- [Another test of the suite can time out under the same load] → Out of scope; the task names the tests that execute new files.
