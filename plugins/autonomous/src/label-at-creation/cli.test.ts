import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { buildPrompt } from "../label-triage/judgement.ts";
import { main, USAGE } from "./cli.ts";

function invoke(argv: string[], readConfig = () => JSON.stringify(config())) {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = main(argv, {
        env: { AUTONOMOUS_CONFIG: "/home/me/.config/autonomous/config.json" },
        readConfig,
        stdout: (value) => stdout.push(value),
        stderr: (value) => stderr.push(value),
    });
    return { code, stdout, stderr };
}

describe("label-at-creation CLI", () => {
    it("prepares using the exact criteria bytes embedded in the triage prompt", () => {
        const result = invoke(["prepare", "--source", "linear"]);
        const criteria = readFileSync(
            new URL("../label-triage/criteria.md", import.meta.url),
            "utf8",
        );
        expect(result.code).toBe(0);
        expect(result.stdout[0]).toBe(criteria);
        expect(buildPrompt([]).startsWith(`${criteria}\n`)).toBe(true);
        expect(result.stdout[1]).toContain("scope: derived personal");
    });

    it("prints the state of the scope, autonomy and stage groups for a prepare", () => {
        const result = invoke(["prepare", "--source", "linear", "--label", "HITL"]);
        expect(result.code).toBe(0);
        expect(result.stdout[1]).toBe(
            [
                "scope: derived personal (every linear task is personal)",
                "autonomy: present HITL",
                "stage: derived proposal (autonomy HITL)",
                "bug: judge (bug)",
            ].join("\n"),
        );
    });

    it("decides using the configured threshold, accepting --judged autonomy", () => {
        const result = invoke(["decide", "--source", "linear", "--judged", "autonomy=AFK@0.97"]);
        expect(result.code).toBe(0);
        expect(result.stdout).toEqual(["apply: personal, AFK, proposal\nbug: none"]);
    });

    it("prints the labels to apply and the group to ask about for a decide", () => {
        const result = invoke(["decide", "--source", "linear", "--judged", "autonomy=AFK@0.8"]);
        expect(result.code).toBe(0);
        expect(result.stdout).toEqual([
            [
                "apply: personal",
                "ask autonomy: below threshold 0.95: 0.80; options AFK, HITL, grill-me",
                "bug: none",
            ].join("\n"),
        ]);
    });

    it("applies grill-me alone for an autonomy judged grill-me", () => {
        const result = invoke([
            "decide",
            "--source",
            "linear",
            "--judged",
            "autonomy=grill-me@0.97",
        ]);
        expect(result.code).toBe(0);
        expect(result.stdout).toEqual(["apply: personal, grill-me\nbug: none"]);
    });

    it("accepts --type for prepare on Beads and reports the bug as named", () => {
        const result = invoke(["prepare", "--source", "beads", "--type", "bug"]);
        expect(result.code).toBe(0);
        expect(result.stdout[1]).toContain("bug: named (type bug)");
    });

    it("accepts --type and --judged bug for decide on GitHub", () => {
        const confident = invoke([
            "decide",
            "--source",
            "github",
            "--repo",
            "owner/repo",
            "--judged",
            "bug=bug@0.97",
        ]);
        expect(confident.code).toBe(0);
        expect(confident.stdout[0]).toContain("bug: --type Bug");
        const named = invoke([
            "decide",
            "--source",
            "github",
            "--repo",
            "owner/repo",
            "--type",
            "Bug",
        ]);
        expect(named.stdout[0]).toContain("bug: --type Bug");
        const unsure = invoke([
            "decide",
            "--source",
            "github",
            "--repo",
            "owner/repo",
            "--judged",
            "bug=bug@0.7",
        ]);
        expect(unsure.stdout[0]).toContain(
            "bug: none\nask bug: below threshold 0.95: 0.70; options bug, not a bug",
        );
    });

    it.each([
        [["prepare", "--source", "other"], "--source"],
        [["prepare", "--source", "github"], "--repo is required"],
        [["prepare", "--source", "linear", "--repo", "owner/repo"], "--repo is only"],
        [["prepare", "--source", "linear", "--judged", "autonomy=AFK@0.97"], "--judged is only"],
        [["prepare", "--source", "linear", "--type", "bug"], "--type is not accepted for linear"],
        [["decide", "--source", "linear", "--type", "Bug"], "--type is not accepted for linear"],
        [["prepare", "--source", "beads", "--type", "bug", "--type", "task"], "--type given twice"],
        [["decide", "--source", "beads", "--judged", "bug=AFK@0.9"], "invalid --judged"],
        [["decide", "--source", "beads", "--judged", "bug=bug@1.2"], "confidence"],
        [
            ["decide", "--source", "beads", "--judged", "bug=bug@0.9", "--judged", "bug=bug@0.8"],
            "--judged bug given twice",
        ],
        [["decide", "--source", "linear", "--judged", "entry=AFK@0.97"], "invalid --judged"],
        [["decide", "--source", "linear", "--judged", "stage=proposal@0.97"], "invalid --judged"],
        [["decide", "--source", "linear", "--judged", "autonomy=AFK@1.2"], "confidence"],
        [
            [
                "decide",
                "--source",
                "linear",
                "--judged",
                "autonomy=AFK@0.9",
                "--judged",
                "autonomy=HITL@0.9",
            ],
            "group given twice",
        ],
    ])("rejects a usage error: %j", (args, error) => {
        const result = invoke(args);
        expect(result.code).toBe(1);
        expect(result.stdout).toEqual([]);
        expect(result.stderr[0]).toContain(error);
        expect(result.stderr[0]).toContain(USAGE);
    });

    it("prints criteria and a decision after an ENOENT config read", () => {
        const result = invoke(
            ["decide", "--source", "linear", "--label", "personal", "--judged", "autonomy=AFK@1"],
            () => {
                const error = new Error("not found") as NodeJS.ErrnoException;
                error.code = "ENOENT";
                throw error;
            },
        );
        expect(result.code).toBe(0);
        expect(result.stdout[0]).toContain("Every task carries");
        expect(result.stdout[1]).toContain("apply: personal");
        expect(result.stdout[1]).toContain("ask autonomy:");
        expect(result.stdout[1]).toContain("/home/me/.config/autonomous/config.json");
    });
});
