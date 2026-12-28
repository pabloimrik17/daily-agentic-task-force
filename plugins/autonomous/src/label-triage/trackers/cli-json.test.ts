import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../../exec.ts";
import { ParseError } from "../../validate.ts";
import {
    authoredComments,
    commentBodies,
    parseError,
    parseJson,
    run,
    runJson,
} from "./cli-json.ts";

function fakeExec(handler: (args: string[]) => ExecResult): Exec & { calls: string[][] } {
    const calls: string[][] = [];
    const exec = async (args: string[]) => {
        calls.push(args);
        return Promise.resolve(handler(args));
    };
    return Object.assign(exec, { calls });
}

describe("parseError", () => {
    it("names the command and the shape error for a ParseError", () => {
        expect(parseError("bd list --json", new ParseError("$.id must be a string"))).toBe(
            "bd list --json: output does not match the expected shape: $.id must be a string",
        );
    });

    it("names the command and the underlying message for any other error", () => {
        expect(parseError("bd list --json", new Error("Unexpected token"))).toBe(
            "bd list --json: output is not valid JSON: Unexpected token",
        );
    });
});

describe("parseJson", () => {
    it("parses valid JSON", () => {
        expect(parseJson("cmd", '{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    });

    it("reports invalid JSON naming the command", () => {
        const result = parseJson("cmd", "not json");
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error).toMatch(/^cmd: output is not valid JSON: /);
    });
});

describe("runJson", () => {
    it("runs the exec, parses stdout and returns the parsed value on success", async () => {
        const exec = fakeExec(() => ({ ok: true, stdout: JSON.stringify({ id: "x" }) }));
        const result = await runJson(exec, "cmd", ["a", "b"], (value) => {
            const object = value as { id: string };
            return object.id;
        });

        expect(exec.calls).toEqual([["a", "b"]]);
        expect(result).toEqual({ ok: true, value: "x" });
    });

    it("maps an exec failure to the command and the error, by default", async () => {
        const exec = fakeExec(() => ({ ok: false, error: "cmd CLI not found on PATH" }));
        const result = await runJson(exec, "cmd", [], () => "unused");

        expect(result).toEqual({ ok: false, error: "cmd: cmd CLI not found on PATH" });
    });

    it("routes an exec failure through a custom mapError", async () => {
        const exec = fakeExec(() => ({ ok: false, error: "not authenticated" }));
        const result = await runJson(
            exec,
            "cmd",
            [],
            () => "unused",
            () => "cmd: mapped",
        );

        expect(result).toEqual({ ok: false, error: "cmd: mapped" });
    });

    it("reports invalid JSON naming the command", async () => {
        const exec = fakeExec(() => ({ ok: true, stdout: "not json" }));
        const result = await runJson(exec, "cmd", [], () => "unused");

        expect(result.ok).toBe(false);
        expect(!result.ok && result.error).toMatch(/^cmd: output is not valid JSON: /);
    });

    it("reports a shape error thrown by the parser, naming the command", async () => {
        const exec = fakeExec(() => ({ ok: true, stdout: "{}" }));
        const result = await runJson(exec, "cmd", [], () => {
            throw new ParseError("$.id must be a string");
        });

        expect(result).toEqual({
            ok: false,
            error: "cmd: output does not match the expected shape: $.id must be a string",
        });
    });
});

describe("run", () => {
    it("succeeds with no value on a successful exec", async () => {
        const exec = fakeExec(() => ({ ok: true, stdout: "" }));
        const result = await run(exec, "cmd", ["a"]);

        expect(exec.calls).toEqual([["a"]]);
        expect(result).toEqual({ ok: true, value: undefined });
    });

    it("maps an exec failure to the command and the error, by default", async () => {
        const exec = fakeExec(() => ({ ok: false, error: "cmd failed: boom" }));
        const result = await run(exec, "cmd", []);

        expect(result).toEqual({ ok: false, error: "cmd: cmd failed: boom" });
    });

    it("routes an exec failure through a custom mapError", async () => {
        const exec = fakeExec(() => ({ ok: false, error: "not authenticated" }));
        const result = await run(exec, "cmd", [], () => "cmd: mapped");

        expect(result).toEqual({ ok: false, error: "cmd: mapped" });
    });
});

describe("authoredComments", () => {
    it("pairs each body with its author, oldest first", () => {
        expect(
            authoredComments(
                [
                    { text: "second", at: "2026-01-02T00:00:00Z", by: "b" },
                    { text: "first", at: "2026-01-01T00:00:00Z" },
                ],
                "$",
                { body: "text", createdAt: "at" },
                (entry) => (typeof entry.by === "string" ? entry.by : null),
            ),
        ).toEqual([
            { author: null, body: "first", createdAt: "2026-01-01T00:00:00Z" },
            { author: "b", body: "second", createdAt: "2026-01-02T00:00:00Z" },
        ]);
    });
});

describe("commentBodies", () => {
    const keys = { body: "text", createdAt: "at" };

    it("orders bodies by creation time and keeps the order of simultaneous ones", () => {
        expect(
            commentBodies(
                [
                    { text: "third", at: "2026-01-01T12:00:00Z" },
                    { text: "first", at: "2026-01-01T10:00:00Z" },
                    { text: "second a", at: "2026-01-01T11:00:00Z" },
                    { text: "second b", at: "2026-01-01T11:00:00Z" },
                ],
                "$",
                keys,
            ),
        ).toEqual(["first", "second a", "second b", "third"]);
    });

    it("does not reorder the list it is given", () => {
        const items = [
            { text: "later", at: "2026-01-02T00:00:00Z" },
            { text: "earlier", at: "2026-01-01T00:00:00Z" },
        ];
        commentBodies(items, "$", keys);

        expect(items.map((item) => item.text)).toEqual(["later", "earlier"]);
    });

    it("names the path of an entry whose field is missing", () => {
        expect(() => commentBodies([{ at: "x" }], "$.comments", keys)).toThrow(
            "$.comments[0].text must be a string",
        );
    });
});
