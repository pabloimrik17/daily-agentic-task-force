import { describe, expect, it } from "vitest";

import { closingLine } from "./open-markdown.ts";

describe("closingLine", () => {
    it.each([
        ["an indented fence", "   ```\nls", "```"],
        ["the other character", "```\n~~~", "```"],
        ["a shorter run", "~~~~~\n~~~~", "~~~~~"],
        ["an info string", "```sh title\nls", "```"],
        ["a run with an info string", "```\nls\n``` sh", "```"],
        ["a backtick in a tilde info string", "~~~ a`b\nls", "~~~"],
        ["a comment inside an open fence", "```\n<!-- note", "```"],
        ["a fence inside an open comment", "<!-- note\n```\nls", "-->"],
        ["a comment right after a paragraph", "Done.\n<!-- note\n\nmore", "-->"],
        ["CRLF", "Done.\r\n\r\n```sh\r\nls", "```"],
        ["a fence after a list", "- a\n\n```\nls", "```"],
    ])("closes what is open: %s", (_name, markdown, closer) => {
        expect(closingLine(markdown)).toBe(closer);
    });

    it.each([
        ["a longer closing run", "```\nls\n`````"],
        ["a marker indented as code", "Done:\n\n    ```\n    ls"],
        ["a code span that starts a line", "```ls```\nDone."],
        ["a backtick in a backtick info string", "``` a`b\nDone."],
        ["a comment inside a closed fence", "```\n<!--\n```"],
        ["a fence inside a closed comment", "<!-- note\n```\n-->"],
        ["a comment closed on its own line", "<!-- note -->\nDone."],
        ["a comment in the middle of a line", "Done <!-- note"],
        ["CRLF", "```sh\r\nls\r\n```\r\nDone."],
        ["a fence that starts on a list marker's line", "- ```sh\n  ls\n  ```"],
        ["the same in an ordered list", "1. ```sh\n   ls\n   ```"],
        ["a fence that its list item ends", "- a\n  ```\n  ls\n\nDone."],
        ["a fence that its block quote ends", "> ```\n> ls"],
    ])("is null when nothing is open: %s", (_name, markdown) => {
        expect(closingLine(markdown)).toBeNull();
    });

    it.each([
        ["an HTML block that holds a fence marker", "<div>\n```\n</div>\n\nDone."],
        ["an HTML block before an open fence", "<details>\n\n</details>\n\n```\nls"],
        ["an open HTML block", "<pre>\nls"],
        ["an indented fence after a list item", "- a\ntext\n  ```\nls"],
        ["an open fence after a list item that holds one", "- a\n  ```\n  ls\n  ```\n\n```\nls"],
    ])("is null where it cannot tell: %s", (_name, markdown) => {
        expect(closingLine(markdown)).toBeNull();
    });
});
