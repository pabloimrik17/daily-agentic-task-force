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
