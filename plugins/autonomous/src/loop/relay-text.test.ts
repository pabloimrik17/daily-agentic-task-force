// The relay of /autonomous:loop --apply and /autonomous:loop-restart (commands/loop.md step 5,
// commands/loop-restart.md step 6) runs as an agent, often in print mode, where every turn ends
// with a message. Told only to add no text, the agent filled those messages with its own status
// lines and summaries. The files therefore fix each turn's message: the batch alone, or no text.
// This checks the wording only; whether an agent follows it is shown by real sessions.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const COMMANDS = join(import.meta.dirname, "../../commands");

function commandText(name: string): string {
    return readFileSync(join(COMMANDS, name), "utf8").replaceAll(/\s+/g, " ");
}

describe.each(["loop.md", "loop-restart.md"])("The relay of %s writes only the notices", (name) => {
    const text = commandText(name);

    it("ends the turn that starts the wait for notices with no text", () => {
        expect(text).toContain(
            "Then end the turn at once. Its last message is empty: write nothing after that call, nothing on the loop running, on the questions, or on notices to come.",
        );
    });

    it("starts the next wait first, then ends the turn with the batch alone", () => {
        expect(text).toContain(
            "First, before you write anything, start what follows the batch (below). Then end the turn with a message that is the batch in one code block and nothing else",
        );
        expect(text).toContain(
            "Show each batch once, in the turn its command ended in, and never show a line again.",
        );
    });

    // Text an agent writes before a tool call in the same turn can be kept from the person (in
    // print mode it was stored as a hidden block), so a restart batch shown and then followed by
    // the restart in one turn never reached them. The batch ends its turn; a cue starts the next.
    it("ends the turn with the restart batch, and restarts in the next turn", () => {
        expect(text).toContain(
            "A batch that holds one is shown like any other: whole, the lines after the restart line included, in the message that ends its turn.",
        );
        expect(text).toContain(
            "Start no wait; start this cue in the background instead, which ends at once: ```bash bun --version ``` When the cue ends, show nothing of its output and run `/autonomous:loop-restart --no-handoff --next <m>` once",
        );
        expect(text).toContain("The one exception is the restart's cue (below).");
        expect(text).not.toContain("show it first, as its own message");
    });

    it("shows the waiting line like the other notices", () => {
        expect(text).toContain(
            "Start lines (`▷`), step lines (`⋯`), waiting lines (`⋯ busy: …`), host inventory lines (`⌂`), summary lines, their indented detail lines and the stop line are all shown this way,",
        );
    });

    it("writes nothing when another command ends, the loop's own included", () => {
        expect(text).toContain(
            "it brings no notice: read nothing, start nothing, and end the turn with an empty message, writing nothing at all.",
        );
    });

    it("writes nothing after the stop line", () => {
        expect(text).toContain(
            "write nothing after that batch's code block, no summary of the run.",
        );
    });

    it("runs every command with the plugin path in it, never after a cd", () => {
        expect(text).toContain(
            "Never `cd` first: Claude Code refuses a `cd` outside the working directory.",
        );
        expect(text).not.toMatch(/ run from `\$\{CLAUDE_PLUGIN_ROOT\}`/);
    });

    it("answers a request for visible output with one short sentence at most", () => {
        expect(text).toContain(
            "If Claude Code asks for visible output in a turn without a batch, write one short sentence and nothing else: no list, and no account of the update check, the questions, the restart, a wait or a failed call.",
        );
        expect(text).toMatch(/Show the update check's line .*once/);
    });

    it("no longer leaves a turn's message to the agent", () => {
        expect(text).toContain("and a turn without a batch ends with no text.");
        expect(text).not.toContain("Say nothing while no notice arrives");
    });
});

// Claude Code does not always stop a Bash call at its timeout: it may move the call to the
// background and let it run on, so a held triage push would end beside the loop. The commands
// therefore stop that task before they go on.
describe.each(["loop.md", "loop-restart.md", "run.md"])(
    "The triage push of %s at the Bash tool's timeout",
    (name) => {
        const text = commandText(name);

        it("says its line and stops a push moved to the background before it goes on", () => {
            expect(text).toContain(
                "say in one line that the answers may be only on this machine, and never run it again.",
            );
            expect(text).toContain(
                "if the Bash result says it was moved to the background, stop that task with the TaskStop tool, passing the ID the result gives, before you",
            );
        });

        it("no longer assumes the Bash tool stops the push", () => {
            expect(text).not.toMatch(
                /stops it at the timeout[:,] say in one line that the answers/,
            );
        });
    },
);

// In /autonomous:run the triage push of step 7 follows answer mode at once, and the agent wrote
// no message between the calls: answer mode's output, and a --triage-questions report, reached
// the person only as tool output. The command's last message, written after its last call,
// therefore carries every output of the three runs.
describe("The last message of run.md after the triage push", () => {
    const text = commandText("run.md");

    it("relays, in order, every output of the command's three runs", () => {
        expect(text).toContain(
            "Then end the command with one last message, written after its last tool call. It relays every output of this command's three runs, in the order they ran: step 1's report, answer mode's output and the triage push's output, each verbatim in its own code block followed by its exit code, whether or not an earlier message showed it.",
        );
        expect(text).toContain(
            "When the push reached the timeout, its one line stands in place of its code block. Outside the code blocks and their exit codes, that message holds at most one short sentence, as in step 2, and nothing comes after it.",
        );
    });

    it("allows one short sentence outside the relayed outputs, as in step 2", () => {
        expect(text).toContain(
            "stands in place of its code block. Outside the code blocks and their exit codes, that message holds at most one short sentence, as in step 2,",
        );
        expect(text).not.toContain("Write nothing else in that message");
    });

    it("no longer ends with the push's output alone", () => {
        expect(text).not.toContain("end the command, writing nothing after it.");
    });
});

// With nobody to ask, the agent wrapped the relay of /autonomous:run in a second sentence: why
// no question was asked and what that left undone, such as nothing answered or nothing pushed to
// Beads, written as an introduction or on the exit-code line. The one sentence of step 2 is the
// only place for an explanation, and the steps that did not run are not reported. The block keeps
// the output's lines: a relay dropped two of them, and another added a blank line.
describe("The one sentence of run.md when no question is asked", () => {
    const text = commandText("run.md");

    it("keeps every explanation in the one sentence, off the exit-code line", () => {
        expect(text).toContain(
            'such as "AskUserQuestion is not available, so no question was asked." That sentence is the only place for an explanation. The exit-code line holds the exit code and its meaning, and no sentence; a line that introduces the block is the one sentence.',
        );
    });

    it("keeps the block to the output's lines, never dropping or adding one", () => {
        expect(text).toContain(
            "or put a placeholder such as `[...]` in its place. The block holds the output's lines and no other: never drop a line or add one, a blank line included.",
        );
    });

    it("does not report the steps that did not run", () => {
        expect(text).toContain(
            "Why no question was asked goes in that sentence or nowhere. Your own text says nothing of the steps that did not run or what they left undone, how many tasks were left, or which answer was not passed on; the report itself is still relayed in full.",
        );
        expect(text).not.toContain("Do not explain at length why no question was asked");
        expect(text).toContain(
            "7. After step 6, when step 1's report was a run's or a `--triage-questions` report, run this, once,",
        );
    });
});

// The dry iteration of /autonomous:loop relays its report under the same rule as step 2 of
// run.md: the one sentence is the only place for an explanation, never the exit-code line.
describe("The one sentence of loop.md without --apply", () => {
    it("keeps every explanation in the one sentence, off the exit-code line", () => {
        expect(commandText("loop.md")).toContain(
            "write at most one short sentence, which neither restates nor contradicts the report. That sentence is the only place for an explanation. The exit-code line holds the exit code and its meaning, and no sentence; a line that introduces the block is the one sentence.",
        );
    });
});
