import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CONFIG_SCHEMA, parseConfig } from "./config.ts";

const README = readFileSync(new URL("../README.md", import.meta.url), "utf8");

const NO_OPTIONAL_BLOCKS = {
    schema: CONFIG_SCHEMA,
    sources: {
        linear: { enabled: false, scope: "personal", aliases: {} },
        beads: { enabled: false, directory: "/path/to/repo", aliases: {} },
        github: { enabled: true, repos: ["owner/repo"], scope: "personal" },
    },
    judgement: { model: "claude-sonnet-5", effort: "medium", threshold: 0.95, cap: 25, batch: 20 },
    selection: { model: "sonnet", effort: "high" },
};

function defaultedKeys(): string[] {
    const parsed = parseConfig(NO_OPTIONAL_BLOCKS);
    if (!parsed.ok) {
        throw new Error(parsed.error);
    }
    return parsed.defaulted;
}

describe("README, the order of the defaulted keys", () => {
    it("lists the table in the order the report prints the keys", () => {
        const section = README.slice(README.indexOf("### Optional blocks"));
        const table = [...section.matchAll(/^\| `(sessions\.\w+)`/gm)].map((row) => row[1]);

        expect(table).toEqual(defaultedKeys().filter((key) => key.startsWith("sessions.")));
    });

    it("shows an example `defaults:` line in the order the report prints the keys", () => {
        const example = /`defaults: ([^`]+)`/.exec(README)?.[1]?.split(", ") ?? [];

        expect(example.length).toBeGreaterThan(0);
        expect(example).toEqual(defaultedKeys().filter((key) => example.includes(key)));
    });
});
