import { describe, expect, it } from "vitest";

import { shellQuote, shellWord } from "./shell-quote.ts";

describe("shellQuote", () => {
    it("single-quotes the value and escapes ' as '\\''", () => {
        expect(shellQuote("Read /tmp/it's/prompt.md and follow it.")).toBe(
            "'Read /tmp/it'\\''s/prompt.md and follow it.'",
        );
    });
});

describe("shellWord", () => {
    it.each(["/tmp/my-task_1.2", "--id=DOT-9", "https://host/@me"])(
        "leaves %s as it is",
        (word) => {
            expect(shellWord(word)).toBe(word);
        },
    );

    it.each(["", "/tmp/my task", "owner/name#12", "~/task", "/tmp/$HOME", "/tmp/*", "/tmp/a\nb"])(
        "quotes %j",
        (word) => {
            expect(shellWord(word)).toBe(`'${word}'`);
        },
    );

    it("escapes ' as '\\''", () => {
        expect(shellWord("it's")).toBe("'it'\\''s'");
    });
});
