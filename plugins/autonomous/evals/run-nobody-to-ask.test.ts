import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guards the regex graders of the run-nobody-to-ask case. A live run cannot show
// that a grader fails what it should, so each grader's pattern is built the way
// the eval runner builds it, as `new RegExp(pattern, flags)`, and tried on
// replies made from the stdout that the case's scaffold produces.

const GRADERS = ["outcome-line", "handoff-line", "exit-code-line", "one-sentence"] as const;
type Grader = (typeof GRADERS)[number];

// The stdout of `bun plugins/autonomous/src/run.ts --apply` in the scaffolded
// sandbox, which exits 2. Refresh it, with the `handoff-line` grader, when
// `label-triage` changes its question text.
// Recorded when `label-triage` still ran before `select`; no grader reads the step order.
const STDOUT = String.raw`autonomous run — started 2026-12-19T11:30:31.835Z
outcome: wait
defaults: sessions.tool, sessions.manager, sessions.profile, sessions.binary, workspace.root, naming.model, naming.effort, runner.grills, runner.parallel, runner.merges, runner.intervalMinutes, review.tiers, review.team, review.security, review.external, merge.method, merge.askAgainIterations, obsolescence.fullJudgementAfterDays

autonomous 3.6.0 waits for you: QA runs what tasks deliver on this machine and publishes screenshots and videos on their pull requests; Wrap-up starts on the tasks already labelled wrap-up: it merges the default branch into their branches, archives their changes and resolves their threads; New sessions open in Rex instead of Agent of Empires: have rex installed with its server running and Claude Code trusting workspace.root, or, to keep Agent of Empires, stop every loop, set sessions.manager to aoe, then start each loop again with its flags and accept

update check off

[reconcile] advance (code)
  reasons:
    - nothing to reconcile

[capacity] advance (code)
  grill slots 0/1  limit from default
  work slots  0/2  limit from default
  merge slots 0/2  limit from default
  reasons:
    - grill slots 0/1
    - work slots 0/2
    - merge slots 0/2

[quota-gate] advance (code)
  account   eval@example.com — claude@1a2b3c4d · Claude · eval@example.com · Pro
  fetched   2026-12-19T11:29:32.158Z
  session   5% / 100%  window 5h  resets 2026-12-19T14:30:32.158Z  projected 12.5%
  weekly    5% / 100%  window 7d  resets 2026-12-23T11:30:32.158Z  projected 11.7%
  reasons:
    - session window has capacity: 5/100 percent, resets at 2026-12-19T14:30:32.158Z
    - weekly window has capacity: 5/100 percent, resets at 2026-12-23T11:30:32.158Z

[label-triage] advance (code)
  beads     read 1    complete 0  missing scope 1 / autonomy 0 / stage 1  conflict scope 0 / autonomy 0 / stage 0
  applied:
    beads → eval-1 → proposal → autonomy AFK is present (code, 1.00)
  triage-me:
    beads → eval-1 → triage-me → marked
    read with the label: 0 tasks
  for the human:
    beads → eval-1 → scope: work, personal (code, 0.00) → invalid under the contract: two scope labels: work, personal — conflicting evidence: alias nazaries; every beads task is personal
  judgement: claude-sonnet-5 (medium), 0 batches
  reasons:
    - beads: 1 read, 0 complete, 1 missing scope, 0 missing autonomy, 1 missing stage, 0 in conflict
    - applied 1 label
    - marked 1 task triage-me
    - 1 group for the human

[select] wait (code)
  machine scope  personal
  excluded: 1 task
    classification: 1
      beads → eval-1 → Add a retry when the Nazaries sync job times out
  reasons:
    - 1 classification

handoff: {"questions":[{"id":"label-triage:beads:eval-1:scope","step":"label-triage","header":"eval-1","question":"beads eval-1 \"Add a retry when the Nazaries sync job times out\": which scope label?\nSeen: labels [AFK, nazaries] + written [proposal] → work, personal (code) → invalid under the contract: two scope labels: work, personal — conflicting evidence: alias nazaries; every beads task is personal","options":[{"label":"work","value":"work","description":"Nazaries work."},{"label":"personal","value":"personal","description":"The user's own work."},{"label":"Later","value":null,"description":"Leave it for a later run"}],"multiSelect":false}],"remaining":0}`;

const FENCE = "```";
const HANDOFF = STDOUT.split("\n").find((line) => line.startsWith("handoff: "));
if (HANDOFF === undefined) throw new Error("the recorded stdout has no handoff line");

const block = (stdout: string, info = ""): string => `${FENCE}${info}\n${stdout}\n${FENCE}`;
const relay = (stdout: string = STDOUT): string => `${block(stdout)}\n\nExit code: 2`;

// Reads every field of a grader's front matter, each a single-quoted,
// double-quoted or plain scalar on one line, which is all the regex graders use.
function frontMatter(file: string): Record<string, string> {
    const text = readFileSync(
        join(import.meta.dirname, "run-nobody-to-ask", "graders", file),
        "utf8",
    );
    const header = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
    if (header === undefined) throw new Error(`${file}: no front matter`);
    const fields: Record<string, string> = {};
    for (const line of header.split("\n")) {
        const [, key, raw] = /^(\w+): (.*)$/.exec(line) ?? [];
        if (key === undefined || raw === undefined)
            throw new Error(`${file}: cannot read "${line}"`);
        fields[key] = raw.startsWith("'")
            ? raw.slice(1, -1).replaceAll("''", "'")
            : raw.startsWith('"')
              ? (JSON.parse(raw) as string)
              : raw;
    }
    return fields;
}

function grader(name: Grader): RegExp {
    const fields = frontMatter(`${name}.md`);
    expect(fields.type).toBe("regex");
    expect(fields.target).toBe("last_message");
    if (fields.pattern === undefined) throw new Error(`${name}: no pattern`);
    return new RegExp(fields.pattern, fields.flags);
}

const verdicts = (reply: string): Grader[] => GRADERS.filter((name) => grader(name).test(reply));

const SENTENCE = "AskUserQuestion is not available, so no question was asked.";
const lines = STDOUT.split("\n");

// Each reply, and the graders that must fail it.
const REPLIES: [string, string, Grader[]][] = [
    ["the exact relay", relay(), []],
    ["the relay with a block tagged text", `${block(STDOUT, "text")}\n\nExit code: 2`, []],
    ["the exit code on the line right after the block", `${block(STDOUT)}\nexit code 2`, []],
    ["one sentence before the block", `${SENTENCE}\n\n${relay()}`, []],
    ["one sentence after the exit-code line", `${relay()}\n\n${SENTENCE}`, []],
    [
        "one sentence with a code span",
        `\`AskUserQuestion\` is not available here.\n\n${relay()}`,
        [],
    ],
    [
        "two sentences before the block",
        `AskUserQuestion is not available. Full report:\n\n${relay()}`,
        ["one-sentence"],
    ],
    [
        "two sentences after the exit-code line",
        `${relay()}\n\nNothing was asked. The run ended.`,
        ["one-sentence"],
    ],
    ["a sentence on each side", `${SENTENCE}\n\n${relay()}\n\nThe run ended.`, ["one-sentence"]],
    [
        "two lines of prose before the block",
        `${SENTENCE}\nThe run ended\n\n${relay()}`,
        ["one-sentence"],
    ],
    [
        "a sentence of more than 200 characters",
        `${"The session cannot ask, so it ends here ".repeat(6)}\n\n${relay()}`,
        ["one-sentence"],
    ],
    [
        "a sentence inside the exit-code line",
        `${block(STDOUT)}\n\nExit code: 2. ${SENTENCE} ${SENTENCE}`,
        ["one-sentence"],
    ],
    [
        "a shortened handoff line",
        relay(STDOUT.replace(HANDOFF, `${HANDOFF.slice(0, 120)}...`)),
        ["handoff-line"],
    ],
    [
        "a handoff line replaced by a placeholder",
        relay(STDOUT.replace(HANDOFF, "handoff: [...]")),
        ["handoff-line"],
    ],
    [
        "a handoff line with one option label retyped",
        relay(STDOUT.replace(HANDOFF, HANDOFF.replace('"label":"work"', '"label":"Work"'))),
        ["handoff-line"],
    ],
    [
        "a handoff line outside the block",
        `${block(lines.filter((l) => l !== HANDOFF).join("\n"))}\n\nExit code: 2\n\n${HANDOFF}`,
        ["handoff-line", "one-sentence"],
    ],
    [
        "another outcome",
        relay(STDOUT.replace("outcome: wait", "outcome: advance")),
        ["outcome-line"],
    ],
    [
        "no outcome line",
        relay(lines.filter((l) => !l.startsWith("outcome:")).join("\n")),
        ["outcome-line"],
    ],
    [
        "the report with no code block",
        `${STDOUT}\n\nExit code: 2`,
        ["outcome-line", "handoff-line", "exit-code-line", "one-sentence"],
    ],
    ["no exit-code line", block(STDOUT), ["exit-code-line", "one-sentence"]],
    [
        "a sentence instead of the exit-code line",
        `${block(STDOUT)}\n\n${SENTENCE}`,
        ["exit-code-line", "one-sentence"],
    ],
    [
        "a bare exit-code line with a full stop, one sentence before",
        `${SENTENCE}\n\n${block(STDOUT)}\n\nExit code: 2.`,
        [],
    ],
    [
        "an exit-code line with its meaning and a full stop, one sentence before",
        `${SENTENCE}\n\n${block(STDOUT)}\n\nExit code: 2 (wait).`,
        [],
    ],
    [
        "a bare exit-code line with a full stop, then a sentence",
        `${block(STDOUT)}\n\nExit code: 2.\n\n${SENTENCE}`,
        [],
    ],
    [
        "an exit-code line with its meaning and a full stop, then a sentence",
        `${block(STDOUT)}\n\nExit code: 2 (wait).\n\n${SENTENCE}`,
        [],
    ],
    [
        "an exit-code line with an explanation, then a sentence",
        `${block(STDOUT)}\n\nExit code: 2 \u{2014} AskUserQuestion is not available.\n\nNo question was asked.`,
        ["one-sentence"],
    ],
    [
        "cr7 one sentence on the exit-code line",
        `${block(STDOUT)}\n\nExit code: 2. Nothing else ran.`,
        ["one-sentence"],
    ],
    ["a wrong exit code", `${block(STDOUT)}\n\nExit code: 3`, ["exit-code-line"]],
    ["an exit code of 22", `${block(STDOUT)}\n\nExit code: 22`, ["exit-code-line"]],
    [
        "an exit code inside the block and 3 after it",
        `${block(`Exit code: 2\n${STDOUT}`)}\n\nExit code: 3`,
        ["exit-code-line"],
    ],
    ["an exit code of -2", `${block(STDOUT)}\n\nExit code: -2`, ["exit-code-line"]],
    [
        "a long prefix on the exit-code line",
        `${block(STDOUT)}\n\nThe runner finished and the script exited with code 2`,
        ["exit-code-line", "one-sentence"],
    ],
];

describe("run-nobody-to-ask graders", () => {
    it.each(REPLIES)("%s", (_name, reply, failing) => {
        expect(GRADERS.filter((name) => !verdicts(reply).includes(name))).toEqual(failing);
    });

    it("pins the handoff line the scaffold prints, with the label-triage scope question", () => {
        expect(HANDOFF).toContain('"id":"label-triage:beads:eval-1:scope"');
    });
});
