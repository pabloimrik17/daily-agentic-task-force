import { describe, expect, it } from "vitest";

import { logbookMarker } from "../logbook/marker.ts";
import { renderMarker, type Marker } from "../publish/markers.ts";
import { renderQaMarker } from "../qa-comment/marker.ts";
import { humanRoundReads, qaCommentRead } from "./comment-reads.ts";

// What the rendered `staged` filter asks of a body. The tests run without jq, which mise.toml does
// not pin, so the three jq functions it may use are evaluated here; any other fails the test.
function isStaged(body: string): boolean {
    const read = humanRoundReads(7, []).join("\n");
    const program = /def staged: \(trusted or \.viewerDidAuthor\) and \((.*?)\); def /u.exec(
        read,
    )?.[1];
    const rest = (program ?? "no staged filter").replaceAll(
        /\.body \| (?:contains|startswith|test)\("[^"]*"\)|[() ]|\bor\b/gu,
        "",
    );
    expect(rest).toBe("");
    const calls = (program ?? "").matchAll(/(contains|startswith|test)\("([^"]*)"\)/gu).toArray();
    return calls.some(([, name, text = ""]) => {
        if (name === "test") {
            return new RegExp(text, "u").test(body);
        }
        return name === "startswith" ? body.startsWith(text) : body.includes(text);
    });
}

const BOT_FILTER =
    /def bot: \(\.author\.login \/\/ ""\) as \$login \| \(if \.author\.__typename == "(\w+)" then \$login \+ "([^"]*)" else \$login end\) as \$name \| (\[.*?\]) \| any\(\.\[\]; \. == \$name or \. == \$login\);/u;

interface Author {
    login: string;
    __typename?: string;
}

// What the rendered `bot` filter says of a comment's author, evaluated here as above.
const isBot = (read: readonly string[], author: Author | null): boolean => {
    const [, type, suffix = "", list = ""] = BOT_FILTER.exec(read.join("\n")) ?? [];
    expect(type).toBeDefined();
    const login = author?.login ?? "";
    const name = author?.__typename === type ? login + suffix : login;
    return (JSON.parse(list) as string[]).some((item) => item === name || item === login);
};

const ATTEMPT = "linear:DOT-121:code-review:1";
const MARKERS: Marker[] = [
    { kind: "finding", attempt: ATTEMPT, finding: "f1" },
    { kind: "finding", attempt: ATTEMPT, finding: "f1", for: "qa" },
    { kind: "doubt", attempt: ATTEMPT, finding: "d1" },
    { kind: "resolution", attempt: ATTEMPT, finding: "f1", state: "fixed" },
    { kind: "review", attempt: ATTEMPT, round: 1 },
    { kind: "decision", attempt: ATTEMPT, finding: "f1" },
    { kind: "decision", attempt: ATTEMPT, finding: "f1", options: ["adopt", "dismiss"] },
];

describe("humanRoundReads: which comments are a stage's own", () => {
    it.each([
        'issue: the filter matches any "<!-- autonomous:" text, so it drops too much.',
        "Why does `<!-- autonomous:finding v1 ... -->` show in the mail?",
    ])("shows a trusted person's comment that only mentions the marker: %s", (body) => {
        expect(isStaged(body)).toBe(false);
    });

    it.each(MARKERS.map((marker) => renderMarker(marker)))(
        "skips a comment a stage ends with %s",
        (marker) => {
            expect(isStaged(`Status: fixed in abc1234\n${marker}`)).toBe(true);
        },
    );

    it.each([
        logbookMarker("linear:DOT-121:grill-me:1"),
        renderQaMarker({ attempt: "linear:DOT-121:qa:1", digest: "a1b2" }),
    ])("skips a comment a stage starts with %s", (marker) => {
        expect(isStaged(`${marker}\n### entry`)).toBe(true);
    });
});

describe.each([
    ["humanRoundReads", humanRoundReads],
    ["qaCommentRead", qaCommentRead],
])("%s: which authors are a configured review bot", (_name, readsFor) => {
    const login = "greptile-apps";
    const bot = { login, __typename: "Bot" };
    const user = { login, __typename: "User" };

    it("takes the bot, and no user account of its name nor an author of unknown type", () => {
        const read = readsFor(7, ["coderabbitai[bot]", "greptile-apps[bot]"]);
        expect(isBot(read, bot)).toBe(true);
        for (const author of [user, { login }, { login: "ana", __typename: "User" }, null]) {
            expect(isBot(read, author)).toBe(false);
        }
    });

    it("takes either account when the login is configured without [bot]", () => {
        const read = readsFor(7, [login]);
        expect([bot, user, { login }].map((author) => isBot(read, author))).toEqual([
            true,
            true,
            true,
        ]);
        expect(isBot(read, null)).toBe(false);
    });

    it("takes none when no bot is configured, and reads the type of every author", () => {
        const read = readsFor(7, []);
        expect(isBot(read, bot)).toBe(false);
        const text = read.join("\n");
        expect(text).toContain("author { __typename login }");
        expect(text).not.toContain("author { login }");
    });
});
