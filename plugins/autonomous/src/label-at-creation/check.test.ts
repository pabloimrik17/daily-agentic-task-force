import { describe, expect, it } from "vitest";

import { loadConfig, type ConfigLoad } from "../config.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { JudgedBug } from "./bug.ts";
import { check, prepare, type CheckInput, type JudgedGroup } from "./check.ts";

const configured: ConfigLoad = {
    ok: true,
    path: "/home/me/.config/autonomous/config.json",
    config: config(),
    defaulted: [],
};

function input(
    source: CheckInput["source"],
    labels: string[] = [],
    repository?: string,
    type?: string,
): CheckInput {
    return { source, labels, ...(repository && { repo: repository }), ...(type && { type }) };
}

function judged(group: JudgedGroup["group"], labels: string[], confidence: number): JudgedGroup {
    return { group, labels, confidence };
}

// The shipped Linear alias for `grill-me` (config.example.json).
function withGrillAlias(): ConfigLoad {
    const load = { ...configured, config: config() };
    if (load.ok) load.config.sources.linear.aliases = { "grill-me": ["Grill Me"] };
    return load;
}

describe("Helper reports the state of each group", () => {
    it("Linear with a structural rule", () => {
        expect(prepare(input("linear"), configured)).toEqual([
            "scope: derived personal (every linear task is personal)",
            "autonomy: judge (AFK, HITL, grill-me)",
            "stage: follows autonomy",
            "bug: judge (bug)",
        ]);
    });

    it("Unconfigured GitHub repository", () => {
        const load = { ...configured, config: config() };
        if (load.ok) load.config.sources.github.scope = "personal";
        expect(prepare(input("github", [], "other/repo"), load)).toEqual([
            "scope: judge (work, personal)",
            "autonomy: judge (AFK, HITL, grill-me)",
            "stage: follows autonomy",
            "bug: judge (bug)",
            "repository other/repo is not configured; contract labels may not exist there",
        ]);
    });

    it("uses the GitHub structural rule in a configured repository, in any letter case", () => {
        const load = { ...configured, config: config() };
        if (load.ok) load.config.sources.github.scope = "personal";
        for (const repository of ["owner/repo", "Owner/Repo"]) {
            expect(prepare(input("github", [], repository), load)).toEqual([
                "scope: derived personal (every github task is personal)",
                "autonomy: judge (AFK, HITL, grill-me)",
                "stage: follows autonomy",
                "bug: judge (bug)",
            ]);
        }
    });

    it("Labels named by the user", () => {
        expect(prepare(input("linear", ["HITL"]), configured)).toEqual([
            "scope: derived personal (every linear task is personal)",
            "autonomy: present HITL",
            "stage: derived proposal (autonomy HITL)",
            "bug: judge (bug)",
        ]);
    });

    it("Labels inherited from a parent", () => {
        expect(prepare(input("beads", ["work", "AFK"]), configured)).toEqual([
            "scope: present work",
            "autonomy: present AFK",
            "stage: derived proposal (autonomy AFK)",
            "bug: judge (bug)",
        ]);
    });

    it("Grill named by the user", () => {
        expect(prepare(input("linear", ["grill-me"]), configured)).toEqual([
            "scope: derived personal (every linear task is personal)",
            "autonomy: not needed (grill-me)",
            "stage: present grill-me",
            "bug: judge (bug)",
        ]);
    });

    it("Both scopes named", () => {
        expect(prepare(input("beads", ["work", "personal"]), configured)[0]).toBe(
            "scope: conflict work, personal",
        );
    });

    it("offers no grill when the task will carry a stage label", () => {
        expect(prepare(input("beads", ["proposal"]), configured)).toEqual([
            "scope: judge (work, personal)",
            "autonomy: judge (AFK, HITL)",
            "stage: present proposal",
            "bug: judge (bug)",
        ]);
    });

    it("reports two named stage labels as a conflict, with no grill to offer", () => {
        expect(prepare(input("beads", ["grill-me", "proposal"]), configured)).toEqual([
            "scope: judge (work, personal)",
            "autonomy: judge (AFK, HITL)",
            "stage: conflict grill-me, proposal",
            "bug: judge (bug)",
        ]);
    });

    it("reports two named autonomy labels as a conflict and the stage as following it", () => {
        expect(prepare(input("beads", ["work", "AFK", "HITL"]), configured)).toEqual([
            "scope: present work",
            "autonomy: conflict AFK, HITL",
            "stage: follows autonomy",
            "bug: judge (bug)",
        ]);
    });

    it("derives the stage from a grill-me alias in the autonomy evidence", () => {
        expect(prepare(input("linear", ["Grill Me"]), withGrillAlias())).toEqual([
            "scope: derived personal (every linear task is personal)",
            "autonomy: derived grill-me (alias Grill Me)",
            "stage: derived grill-me (alias Grill Me)",
            "bug: judge (bug)",
        ]);
    });
});

describe("Helper decides what to apply and what to ask", () => {
    it("Confident entry", () => {
        expect(check(input("linear"), configured, [judged("autonomy", ["AFK"], 0.97)])).toEqual([
            "apply: personal, AFK, proposal",
            "bug: none",
        ]);
    });

    it("Entry below threshold", () => {
        expect(check(input("linear"), configured, [judged("autonomy", ["AFK"], 0.8)])).toEqual([
            "apply: personal",
            "ask autonomy: below threshold 0.95: 0.80; options AFK, HITL, grill-me",
            "bug: none",
        ]);
    });

    it("Invalid judgement", () => {
        expect(
            check(input("linear"), configured, [judged("autonomy", ["AFK", "HITL"], 0.99)]),
        ).toEqual([
            "apply: personal",
            "ask autonomy: invalid under the contract: AFK with HITL; options AFK, HITL, grill-me",
            "bug: none",
        ]);
    });

    it("Grill judged", () => {
        expect(
            check(input("linear"), configured, [judged("autonomy", ["grill-me"], 0.97)]),
        ).toEqual(["apply: personal, grill-me", "bug: none"]);
    });

    it("Judgement disagrees with evidence", () => {
        const lines = check(input("linear"), configured, [judged("scope", ["work"], 0.99)]);
        expect(lines[0]).toBe("apply: none");
        expect(lines[1]).toContain(
            "evidence personal (every linear task is personal) disagrees with judgement work",
        );
        expect(lines[2]).toContain("ask autonomy: no judgement given");
    });

    it("One group applied, one asked", () => {
        expect(check(input("linear"), configured, [judged("autonomy", ["AFK"], 0.6)])).toEqual([
            "apply: personal",
            "ask autonomy: below threshold 0.95: 0.60; options AFK, HITL, grill-me",
            "bug: none",
        ]);
    });

    it("applies a judgement exactly at the threshold", () => {
        expect(check(input("linear"), configured, [judged("autonomy", ["AFK"], 0.95)])[0]).toBe(
            "apply: personal, AFK, proposal",
        );
    });

    it("uses the configured threshold of 0.9", () => {
        const load = { ...configured, config: config() };
        if (load.ok) load.config.judgement.threshold = 0.9;
        expect(check(input("linear"), load, [judged("autonomy", ["AFK"], 0.92)])[0]).toBe(
            "apply: personal, AFK, proposal",
        );
    });

    it("applies a judgement that agrees with evidence", () => {
        expect(check(input("linear"), configured, [judged("scope", ["personal"], 0.1)])[0]).toBe(
            "apply: personal",
        );
    });

    it("brings proposal with an autonomy label the user named", () => {
        expect(check(input("linear", ["HITL"]), configured, [])).toEqual([
            "apply: personal, HITL, proposal",
            "bug: none",
        ]);
    });

    it("applies the stage the user named and never adds a second one", () => {
        expect(
            check(input("linear", ["proposal"]), configured, [judged("autonomy", ["AFK"], 0.99)]),
        ).toEqual(["apply: personal, AFK, proposal", "bug: none"]);
    });

    it("applies grill-me named by the user with no autonomy to ask about", () => {
        expect(check(input("linear", ["grill-me"]), configured, [])).toEqual([
            "apply: personal, grill-me",
            "bug: none",
        ]);
    });

    it("asks about grill-me judged for a task that will carry a stage label", () => {
        expect(
            check(input("linear", ["proposal"]), configured, [
                judged("autonomy", ["grill-me"], 0.99),
            ]),
        ).toEqual([
            "apply: personal, proposal",
            "ask autonomy: invalid under the contract: grill-me with a stage label: proposal; options AFK, HITL",
            "bug: none",
        ]);
    });

    it.each(["qa", "external-review", "wrap-up", "ready-to-merge"])(
        "offers AFK and HITL, never grill-me, for a task already in %s",
        (stage) => {
            expect(
                check(input("linear", [stage]), configured, [
                    judged("autonomy", ["grill-me"], 0.99),
                ]),
            ).toEqual([
                `apply: personal, ${stage}`,
                `ask autonomy: invalid under the contract: grill-me with a stage label: ${stage}; options AFK, HITL`,
                "bug: none",
            ]);
        },
    );

    it("applies grill-me alone for a grill-me alias, with no judgement needed", () => {
        expect(check(input("linear", ["Grill Me"]), withGrillAlias(), [])).toEqual([
            "apply: personal, grill-me",
            "bug: none",
        ]);
    });

    it("asks when the judgement disagrees with a grill-me alias", () => {
        const lines = check(input("linear", ["Grill Me"]), withGrillAlias(), [
            judged("autonomy", ["AFK"], 0.99),
        ]);
        expect(lines[0]).toBe("apply: personal");
        expect(lines[1]).toContain(
            "evidence grill-me (alias Grill Me) disagrees with judgement AFK",
        );
        expect(lines[1]).toContain("options AFK, HITL, grill-me");
    });

    it("Both stages named", () => {
        expect(check(input("linear", ["grill-me", "proposal"]), configured, [])).toEqual([
            "apply: personal",
            "ask autonomy: no judgement given; options AFK, HITL",
            "ask stage: conflicting present labels: grill-me, proposal; options grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge",
            "bug: none",
        ]);
    });

    it("asks about two named autonomy labels and applies no stage", () => {
        expect(check(input("beads", ["work", "AFK", "HITL"]), configured, [])).toEqual([
            "apply: work",
            "ask autonomy: conflicting present labels: AFK, HITL; options AFK, HITL, grill-me",
            "bug: none",
        ]);
    });
});

describe("Missing configuration degrades to asking", () => {
    it("No configuration file", () => {
        const missing = loadConfig({ AUTONOMOUS_CONFIG: "/missing/config.json" }, () => {
            const error = new Error("not found") as NodeJS.ErrnoException;
            error.code = "ENOENT";
            throw error;
        });
        expect(prepare(input("linear", ["personal"]), missing).join("\n")).toContain(
            "/missing/config.json",
        );
        const result = check(input("linear", ["personal"]), missing, [
            judged("autonomy", ["AFK"], 1),
        ]);
        expect(result[0]).toBe("apply: personal");
        expect(result[1]).toBe(
            "ask autonomy: configuration unavailable; options AFK, HITL, grill-me",
        );
        expect(result[2]).toBe("bug: none");
        expect(result[3]).toContain("configuration /missing/config.json:");
        // The stage follows the autonomy and is never asked about on its own.
        expect(result).toHaveLength(4);
    });
});

const REPO = "owner/repo";

function bugLines(lines: string[]): string[] {
    return lines.filter((line) => /^(?:ask )?bug:/.test(line));
}

function bug(confidence: number): JudgedBug {
    return { confidence };
}

describe("Helper reports whether the task is a bug", () => {
    it("Type named on Beads", () => {
        expect(bugLines(prepare(input("beads", [], undefined, "bug"), configured))).toEqual([
            "bug: named (type bug)",
        ]);
    });

    it("Nothing named", () => {
        expect(bugLines(prepare(input("github", [], REPO), configured))).toEqual([
            "bug: judge (bug)",
        ]);
    });

    it("reports a bug label as named", () => {
        expect(bugLines(prepare(input("github", ["bug"], REPO), configured))).toEqual([
            "bug: named (label bug)",
        ]);
    });

    it("reports another type as named", () => {
        expect(bugLines(prepare(input("beads", [], undefined, "feature"), configured))).toEqual([
            "bug: named (type feature)",
        ]);
    });

    it("reports a named type, not the bug label, when both are named", () => {
        expect(bugLines(prepare(input("beads", ["bug"], undefined, "task"), configured))).toEqual([
            "bug: named (type task)",
        ]);
        expect(bugLines(prepare(input("github", ["bug"], REPO, "task"), configured))).toEqual([
            "bug: named (type task)",
        ]);
    });
});

describe("Helper returns the tracker's bug mark", () => {
    it("Confident bug on Beads", () => {
        expect(bugLines(check(input("beads"), configured, [], bug(0.97)))).toEqual([
            "bug: --type bug",
        ]);
    });

    it("Bug label named on GitHub", () => {
        const lines = check(input("github", ["bug"], REPO), configured, []);
        expect(bugLines(lines)).toEqual(["bug: --type Bug"]);
        expect(lines[0]).not.toContain("bug");
    });

    it("Other type named", () => {
        expect(
            bugLines(check(input("beads", [], undefined, "feature"), configured, [], bug(0.99))),
        ).toEqual(["bug: none"]);
    });

    it("a named type wins over a bug label named beside it", () => {
        expect(bugLines(check(input("beads", ["bug"], undefined, "task"), configured, []))).toEqual(
            ["bug: none"],
        );
        expect(bugLines(check(input("github", ["bug"], REPO, "task"), configured, []))).toEqual([
            "bug: none",
        ]);
    });

    it("No judgement", () => {
        expect(bugLines(check(input("linear"), configured, []))).toEqual(["bug: none"]);
    });

    it("marks a Linear bug with the bug label", () => {
        expect(bugLines(check(input("linear"), configured, [], bug(0.97)))).toEqual([
            "bug: --label bug",
        ]);
        expect(bugLines(check(input("linear", ["bug"]), configured, []))).toEqual([
            "bug: --label bug",
        ]);
    });

    it("marks a GitHub bug type named by the user without a judgement", () => {
        expect(bugLines(check(input("github", [], REPO, "Bug"), configured, []))).toEqual([
            "bug: --type Bug",
        ]);
    });

    it.each([
        ["beads", undefined, "bug", "--type bug"],
        ["github", REPO, "bug", "--type Bug"],
    ] as const)(
        "matches a named bug type in any case on %s",
        (source, repository, mark, expected) => {
            for (const type of [mark, "Bug", "BUG"]) {
                expect(
                    bugLines(check(input(source, [], repository, type), configured, [])),
                ).toEqual([`bug: ${expected}`]);
            }
        },
    );

    it("applies a judgement exactly at the threshold", () => {
        expect(bugLines(check(input("beads"), configured, [], bug(0.95)))).toEqual([
            "bug: --type bug",
        ]);
    });
});

describe("An unsure bug judgement is asked about", () => {
    it("Unsure bug", () => {
        expect(bugLines(check(input("github", [], REPO), configured, [], bug(0.7)))).toEqual([
            "bug: none",
            "ask bug: below threshold 0.95: 0.70; options bug, not a bug",
        ]);
    });

    it("Answer bug", () => {
        // The second decide runs with the bug named and no bug judgement.
        expect(bugLines(check(input("github", [], REPO, "Bug"), configured, []))).toEqual([
            "bug: --type Bug",
        ]);
    });

    it("asks about a bug judgement when the configuration cannot be loaded", () => {
        const missing = loadConfig({ AUTONOMOUS_CONFIG: "/missing/config.json" }, () => {
            const error = new Error("not found") as NodeJS.ErrnoException;
            error.code = "ENOENT";
            throw error;
        });
        expect(bugLines(check(input("beads"), missing, [], bug(1)))).toEqual([
            "bug: none",
            "ask bug: configuration unavailable; options bug, not a bug",
        ]);
        expect(bugLines(check(input("beads"), missing, []))).toEqual(["bug: none"]);
    });
});
