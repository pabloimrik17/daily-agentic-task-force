import { describe, expect, it } from "vitest";

import { shellQuote } from "./shell-quote.ts";

describe("shellQuote", () => {
    it("single-quotes the value and escapes ' as '\\''", () => {
        expect(shellQuote("Read /tmp/it's/prompt.md and follow it.")).toBe(
            "'Read /tmp/it'\\''s/prompt.md and follow it.'",
        );
    });
});
