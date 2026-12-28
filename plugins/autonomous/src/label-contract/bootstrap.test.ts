import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
    CONFIG_SCHEMA,
    shippedAdvice,
    shippedReview,
    type AutonomousConfig,
    type Source,
    type StageMapping,
} from "../config.ts";
import { inertDocumentMethods, inertStateMethods } from "../label-triage/test-fixtures.ts";
import type {
    Tracker,
    TrackerLabel,
    TrackerResult,
    Trackers,
    TrackerState,
} from "../label-triage/trackers/tracker.ts";
import { mappingId, stateDigest } from "../state-mapping/scope.ts";
import { bootstrapLabels, renderBootstrapJson, renderBootstrapText } from "./bootstrap.ts";

const STARTED = new Date("2026-09-26T10:00:00.000Z");

const UNAUTHENTICATED =
    "linear label list --all --json: Linear CLI is not authenticated, run `linear auth login`";

interface Fake {
    tracker: Tracker;
    listed: number;
    created: [string, string, string][];
    recoloured: [TrackerLabel, string][];
    automationRead: string[];
}

function fake(
    source: Source,
    options: {
        labelScopes?: string[];
        createsLabels?: boolean;
        labels?: TrackerResult<TrackerLabel[]>;
        create?: (scope: string, name: string) => TrackerResult<void>;
        recolour?: (label: TrackerLabel, colour: string) => TrackerResult<void>;
        stateScopes?: TrackerResult<string[]>;
        states?: Record<string, TrackerResult<TrackerState[]>>;
        automation?: Record<string, TrackerResult<string[]>>;
    } = {},
): Fake {
    const unused = async () => Promise.reject(new Error("not used by the bootstrap"));
    const result: Fake = {
        listed: 0,
        created: [],
        recoloured: [],
        automationRead: [],
        tracker: {
            source,
            labelScopes: options.labelScopes ?? [],
            createsLabels: options.createsLabels ?? true,
            listTasks: unused,
            readTask: unused,
            addLabel: unused,
            removeLabel: unused,
            ...inertDocumentMethods,
            ...inertStateMethods,
            listStateScopes: async () =>
                Promise.resolve(options.stateScopes ?? { ok: true, value: [] }),
            readStates: async (scope) =>
                Promise.resolve(options.states?.[scope] ?? { ok: true, value: [] }),
            readGitAutomation: async (scope) => {
                result.automationRead.push(scope);
                return Promise.resolve(options.automation?.[scope] ?? { ok: true, value: [] });
            },
            listLabels: async () => {
                result.listed++;
                return Promise.resolve(options.labels ?? { ok: true, value: [] });
            },
            createLabel: async (scope, name, colour) => {
                result.created.push([scope, name, colour]);
                return Promise.resolve(
                    options.create?.(scope, name) ?? { ok: true, value: undefined },
                );
            },
            recolourLabel: async (label, colour) => {
                result.recoloured.push([label, colour]);
                return Promise.resolve(
                    options.recolour?.(label, colour) ?? { ok: true, value: undefined },
                );
            },
        },
    };
    return result;
}

function beads(options: Parameters<typeof fake>[1] = {}): Fake {
    return fake("beads", {
        ...options,
        createsLabels: false,
        create: () => ({ ok: false, error: "Beads needs no label creation: labels exist by use" }),
    });
}

function trackers(fakes: { beads: Fake; github: Fake; linear: Fake }): Trackers {
    return {
        beads: fakes.beads.tracker,
        github: fakes.github.tracker,
        linear: fakes.linear.tracker,
    };
}

function config(
    enabled: Partial<Record<Source, boolean>> = {},
    states: { linear?: Record<string, StageMapping>; beads?: StageMapping } = {},
): AutonomousConfig {
    return {
        schema: CONFIG_SCHEMA,
        hosts: [],
        sources: {
            linear: {
                enabled: enabled.linear ?? true,
                ...(states.linear !== undefined && { states: states.linear }),
            },
            beads: {
                enabled: enabled.beads ?? true,
                directory: "/repo",
                ...(states.beads !== undefined && { states: states.beads }),
            },
            github: { enabled: enabled.github ?? true, repos: ["owner/repo"] },
        },
        judgement: {
            model: "claude-sonnet-5",
            effort: "medium",
            threshold: 0.95,
            cap: 25,
            batch: 20,
        },
        selection: { model: "sonnet", effort: "high" },
        obsolescence: { fullJudgementAfterDays: 30 },
        sessions: { tool: "claude", manager: "aoe", profile: null, binary: null },
        workspace: { root: "/home/me/WebstormProjects" },
        naming: { model: "haiku", effort: "low" },
        runner: { grills: 1, parallel: 2, merges: 2, intervalMinutes: 10, updateCheckMinutes: 60 },
        review: shippedReview(),
        advice: shippedAdvice(),
        teammates: { codex: { mode: "auto", minWeeklyRemainingPercent: 20 } },
        merge: { method: "squash", askAgainIterations: 10 },
    };
}

const workspace = (name: string, colour: string): TrackerLabel => ({
    scope: "workspace",
    name,
    colour,
});

const everyWorkspaceLabelExcept = (missing: string): TrackerLabel[] =>
    (
        [
            ["work", "#2f80ed"],
            ["personal", "#27ae60"],
            ["AFK", "#5e6ad2"],
            ["HITL", "#eb5757"],
            ["grill-me", "#f2994a"],
            ["proposal", "#bb87fc"],
            ["implement", "#26b5ce"],
            ["verify", "#d6409f"],
            ["code-review", "#a3e635"],
            ["qa", "#0d9488"],
            ["external-review", "#8b5e3c"],
            ["wrap-up", "#64748b"],
            ["ready-to-merge", "#15803d"],
            ["taken", "#95a2b3"],
            ["triage-me", "#f2c94c"],
            ["no-loop", "#374151"],
            ["bug", "#d73a4a"],
            ["by-autonomous", "#7c3aed"],
        ] as const
    )
        .filter(([name]) => name !== missing)
        .map(([name, colour]) => workspace(name, colour));

describe("bootstrapLabels", () => {
    it("creates proposal, missing on Linear, at workspace level with its colour", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("proposal") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "proposal", "#bb87fc"]]);
        expect(linear.recoloured).toEqual([]);
        expect(report.sources).toHaveLength(1);
        expect(report.sources[0]?.labels.find((label) => label.label === "proposal")).toEqual({
            scope: "workspace",
            label: "proposal",
            status: "created",
            colour: "#bb87fc",
            expected: null,
            note: null,
        });
        expect(report.outcome).toBe("advance");
    });

    it("implement bootstrapped: missing on Linear, it is created at workspace level with its colour", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("implement") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "implement", "#26b5ce"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "implement")).toEqual({
            scope: "workspace",
            label: "implement",
            status: "created",
            colour: "#26b5ce",
            expected: null,
            note: null,
        });
    });

    it("verify bootstrapped: missing on Linear, it is created at workspace level with its colour", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("verify") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "verify", "#d6409f"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "verify")).toEqual({
            scope: "workspace",
            label: "verify",
            status: "created",
            colour: "#d6409f",
            expected: null,
            note: null,
        });
    });

    it("code-review bootstrapped: missing on Linear, it is created at workspace level with its colour", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("code-review") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "code-review", "#a3e635"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "code-review")).toEqual({
            scope: "workspace",
            label: "code-review",
            status: "created",
            colour: "#a3e635",
            expected: null,
            note: null,
        });
    });

    it("Declared stage labels bootstrapped: missing on Linear, each is created at workspace level with its colour", async () => {
        const declared = [
            ["qa", "#0d9488"],
            ["external-review", "#8b5e3c"],
            ["wrap-up", "#64748b"],
            ["ready-to-merge", "#15803d"],
        ] as const;
        const present = everyWorkspaceLabelExcept("").filter(({ name }) =>
            declared.every(([label]) => label !== name),
        );
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: present },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual(
            declared.map(([name, colour]) => ["workspace", name, colour]),
        );
        for (const [name, colour] of declared) {
            expect(report.sources[0]?.labels.find((label) => label.label === name)).toEqual({
                scope: "workspace",
                label: name,
                status: "created",
                colour,
                expected: null,
                note: null,
            });
        }
    });

    it("recolours a GitHub label with another colour and reports it as recoloured", async () => {
        const dotfiles = { scope: "owner/dotfiles", name: "AFK", colour: "#000000" };
        const github = fake("github", {
            labelScopes: ["owner/dotfiles"],
            labels: { ok: true, value: [dotfiles] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created.map(([, name]) => name)).toEqual([
            "work",
            "personal",
            "HITL",
            "grill-me",
            "proposal",
            "implement",
            "verify",
            "code-review",
            "qa",
            "external-review",
            "wrap-up",
            "ready-to-merge",
            "taken",
            "triage-me",
            "no-loop",
            "bug",
            "by-autonomous",
        ]);
        expect(github.recoloured).toEqual([[dotfiles, "#5e6ad2"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "AFK")).toEqual({
            scope: "owner/dotfiles",
            label: "AFK",
            status: "recoloured",
            colour: "#5e6ad2",
            expected: null,
            note: "was #000000",
        });
        expect(report.outcome).toBe("advance");
    });

    it("recolours a Linear team label where it exists and creates no workspace duplicate", async () => {
        const team = { scope: "DOT", name: "HITL", colour: "#000000", id: "label-hitl" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("HITL"), team] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([[team, "#eb5757"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "HITL")).toEqual({
            scope: "DOT",
            label: "HITL",
            status: "recoloured",
            colour: "#eb5757",
            expected: null,
            note: "was #000000",
        });
        expect(report.outcome).toBe("advance");
    });

    it("recolours a contract label that appears in two Linear teams in each of them", async () => {
        const dot = { scope: "DOT", name: "HITL", colour: "#000000", id: "label-dot" };
        const web = { scope: "WEB", name: "HITL", colour: "#111111", id: "label-web" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("HITL"), dot, web] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([
            [dot, "#eb5757"],
            [web, "#eb5757"],
        ]);
        expect(report.sources[0]?.labels.filter((label) => label.label === "HITL")).toEqual([
            {
                scope: "DOT",
                label: "HITL",
                status: "recoloured",
                colour: "#eb5757",
                expected: null,
                note: "was #000000",
            },
            {
                scope: "WEB",
                label: "HITL",
                status: "recoloured",
                colour: "#eb5757",
                expected: null,
                note: "was #111111",
            },
        ]);
        expect(report.outcome).toBe("advance");
    });

    it("recolours the team label beside a workspace label of the same name with the contract colour", async () => {
        const team = { scope: "DOT", name: "HITL", colour: "#000000", id: "label-dot" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("none"), team] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([[team, "#eb5757"]]);
        expect(report.sources[0]?.labels.filter((label) => label.label === "HITL")).toEqual([
            {
                scope: "workspace",
                label: "HITL",
                status: "present",
                colour: "#eb5757",
                expected: null,
                note: null,
            },
            {
                scope: "DOT",
                label: "HITL",
                status: "recoloured",
                colour: "#eb5757",
                expected: null,
                note: "was #000000",
            },
        ]);
        expect(report.outcome).toBe("advance");
    });

    it("leaves a Linear label outside the contract untouched in every team", async () => {
        const bug = { scope: "DOT", name: "enhancement", colour: "#d73a4a", id: "label-bug" };
        const other = { scope: "WEB", name: "enhancement", colour: "#000000", id: "label-other" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("none"), bug, other] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([]);
        expect(report.sources[0]?.labels).toHaveLength(18);
        expect(report.sources[0]?.labels.map((label) => label.status)).toEqual(
            new Array(18).fill("present"),
        );
    });

    it("creates triage-me on Linear at workspace level with colour #f2c94c and reports it created", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("triage-me") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "triage-me", "#f2c94c"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "triage-me")).toEqual({
            scope: "workspace",
            label: "triage-me",
            status: "created",
            colour: "#f2c94c",
            expected: null,
            note: null,
        });
    });

    it("creates triage-me on each configured GitHub repository that lacks it", async () => {
        const github = fake("github", {
            labelScopes: ["owner/a", "owner/b"],
            labels: {
                ok: true,
                value: ["owner/a", "owner/b"].flatMap((scope) =>
                    everyWorkspaceLabelExcept("triage-me").map((label) => ({ ...label, scope })),
                ),
            },
        });
        await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([
            ["owner/a", "triage-me", "#f2c94c"],
            ["owner/b", "triage-me", "#f2c94c"],
        ]);
    });

    it("Bootstrap of no-loop on Linear: creates it at workspace level with colour #374151 and reports it created", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("no-loop") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "no-loop", "#374151"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "no-loop")).toEqual({
            scope: "workspace",
            label: "no-loop",
            status: "created",
            colour: "#374151",
            expected: null,
            note: null,
        });
    });

    it("Bootstrap of no-loop on GitHub: creates it on each configured repository that lacks it", async () => {
        const github = fake("github", {
            labelScopes: ["owner/a"],
            labels: {
                ok: true,
                value: everyWorkspaceLabelExcept("no-loop").map((label) => ({
                    ...label,
                    scope: "owner/a",
                })),
            },
        });
        await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([["owner/a", "no-loop", "#374151"]]);
    });

    it("bug bootstrapped: missing on Linear, it is created at workspace level with colour #d73a4a and reported created", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("bug") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "bug", "#d73a4a"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "bug")).toEqual({
            scope: "workspace",
            label: "bug",
            status: "created",
            colour: "#d73a4a",
            expected: null,
            note: null,
        });
        expect(report.outcome).toBe("advance");
    });

    it("Bootstrap of bug on GitHub: recolours #ee0701 to #d73a4a and reports it recoloured", async () => {
        const bug = { scope: "owner/repo", name: "bug", colour: "#ee0701" };
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: true,
                value: [
                    bug,
                    ...everyWorkspaceLabelExcept("bug").map((label) => ({
                        ...label,
                        scope: "owner/repo",
                    })),
                ],
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([]);
        expect(github.recoloured).toEqual([[bug, "#d73a4a"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "bug")).toEqual({
            scope: "owner/repo",
            label: "bug",
            status: "recoloured",
            colour: "#d73a4a",
            expected: null,
            note: "was #ee0701",
        });
    });

    it("Bootstrap of bug on Beads: reports that Beads needs no label creation and writes nothing", async () => {
        const source = beads();
        const report = await bootstrapLabels(
            trackers({ beads: source, github: fake("github"), linear: fake("linear") }),
            config({ github: false, linear: false }),
            STARTED,
        );
        expect(source.listed).toBe(0);
        expect(source.created).toEqual([]);
        expect(source.recoloured).toEqual([]);
        expect(report.sources[0]?.reason).toBe(
            "Beads needs no label creation: labels exist by use",
        );
    });

    it("Case variant on Linear: creates no bug beside Bug, leaves Bug untouched and reports bug failed", async () => {
        const variant = { scope: "workspace", name: "Bug", colour: "#eb5757", id: "label-bug" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("bug"), variant] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([]);
        expect(report.sources[0]?.labels.find((label) => label.label === "bug")).toEqual({
            scope: "workspace",
            label: "bug",
            status: "failed",
            colour: null,
            expected: null,
            note: "a label Bug differs only in case: rename it to bug by hand",
        });
        expect(report.sources[0]?.evaluable).toBe(true);
        expect(report.outcome).toBe("not-evaluable");
    });

    it("Case variant renamed: bug in colour #eb5757 is recoloured to #d73a4a and reported recoloured", async () => {
        const renamed = { scope: "workspace", name: "bug", colour: "#eb5757", id: "label-bug" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("bug"), renamed] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([[renamed, "#d73a4a"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "bug")).toEqual({
            scope: "workspace",
            label: "bug",
            status: "recoloured",
            colour: "#d73a4a",
            expected: null,
            note: "was #eb5757",
        });
        expect(report.outcome).toBe("advance");
    });

    it("by-autonomous bootstrapped: missing on Linear, it is created at workspace level with colour #7c3aed and reported created", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("by-autonomous") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([["workspace", "by-autonomous", "#7c3aed"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "by-autonomous")).toEqual({
            scope: "workspace",
            label: "by-autonomous",
            status: "created",
            colour: "#7c3aed",
            expected: null,
            note: null,
        });
        expect(report.outcome).toBe("advance");
    });

    it("Bootstrap of by-autonomous on GitHub: creates it with colour #7c3aed on a repository that lacks it and reports it created", async () => {
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: true,
                value: everyWorkspaceLabelExcept("by-autonomous").map((label) => ({
                    ...label,
                    scope: "owner/repo",
                })),
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([["owner/repo", "by-autonomous", "#7c3aed"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "by-autonomous")).toEqual({
            scope: "owner/repo",
            label: "by-autonomous",
            status: "created",
            colour: "#7c3aed",
            expected: null,
            note: null,
        });
    });

    it("Bootstrap of by-autonomous on Beads: reports that Beads needs no label creation and writes nothing", async () => {
        const source = beads();
        const report = await bootstrapLabels(
            trackers({ beads: source, github: fake("github"), linear: fake("linear") }),
            config({ github: false, linear: false }),
            STARTED,
        );
        expect(source.created).toEqual([]);
        expect(source.recoloured).toEqual([]);
        expect(report.sources[0]?.reason).toBe(
            "Beads needs no label creation: labels exist by use",
        );
    });

    it("reports a GitHub case variant as failed and creates nothing", async () => {
        const variant = { scope: "owner/repo", name: "Bug", colour: "#d73a4a" };
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: true,
                value: [
                    variant,
                    ...everyWorkspaceLabelExcept("bug").map((label) => ({
                        ...label,
                        scope: "owner/repo",
                    })),
                ],
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([]);
        expect(github.recoloured).toEqual([]);
        expect(report.sources[0]?.labels.find((label) => label.label === "bug")).toEqual({
            scope: "owner/repo",
            label: "bug",
            status: "failed",
            colour: null,
            expected: null,
            note: "a label Bug differs only in case: rename it to bug by hand",
        });
        expect(report.outcome).toBe("not-evaluable");
    });

    it("applies the case-variant guard to every contract label, not only bug", async () => {
        const variant = { scope: "workspace", name: "hitl", colour: "#000000", id: "label-hitl" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("HITL"), variant] },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(report.sources[0]?.labels.find((label) => label.label === "HITL")).toMatchObject({
            status: "failed",
            note: "a label hitl differs only in case: rename it to HITL by hand",
        });
    });

    it("sees a case variant in a Linear team, but only the repository in scope on GitHub", async () => {
        const team = { scope: "DOT", name: "Bug", colour: "#eb5757", id: "label-bug" };
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: [...everyWorkspaceLabelExcept("bug"), team] },
        });
        const elsewhere = { scope: "owner/other", name: "Bug", colour: "#d73a4a" };
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: true,
                value: [
                    elsewhere,
                    ...everyWorkspaceLabelExcept("bug").map((label) => ({
                        ...label,
                        scope: "owner/repo",
                    })),
                ],
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear }),
            config({ beads: false }),
            STARTED,
        );
        const status = (source: number) =>
            report.sources[source]?.labels.find((label) => label.label === "bug")?.status;
        expect(status(0)).toBe("created");
        expect(github.created).toEqual([["owner/repo", "bug", "#d73a4a"]]);
        expect(status(1)).toBe("failed");
        expect(linear.created).toEqual([]);
    });

    it("creates nothing on Beads, triage-me included", async () => {
        const source = beads();
        await bootstrapLabels(
            trackers({ beads: source, github: fake("github"), linear: fake("linear") }),
            config({ github: false, linear: false }),
            STARTED,
        );
        expect(source.created).toEqual([]);
    });

    it("creates taken on a GitHub repository that lacks it, with its colour", async () => {
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: true,
                value: everyWorkspaceLabelExcept("taken").map((label) => ({
                    ...label,
                    scope: "owner/repo",
                })),
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([["owner/repo", "taken", "#95a2b3"]]);
        expect(report.sources[0]?.labels.find((label) => label.label === "taken")).toEqual({
            scope: "owner/repo",
            label: "taken",
            status: "created",
            colour: "#95a2b3",
            expected: null,
            note: null,
        });
        expect(report.outcome).toBe("advance");
    });

    it("reports a present label with the contract colour without a note", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("none") },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([]);
        expect(report.sources[0]?.labels.every((label) => label.note === null)).toBe(true);
        expect(report.sources[0]?.labels.map((label) => label.status)).toEqual(
            new Array(18).fill("present"),
        );
    });

    it("reads the colour case-insensitively and leaves a label with no listed colour as present", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: {
                ok: true,
                value: everyWorkspaceLabelExcept("none").map((label) => {
                    if (label.name === "AFK") {
                        return { ...label, colour: "#5E6AD2" };
                    }
                    return label.name === "HITL" ? { ...label, colour: null } : label;
                }),
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.recoloured).toEqual([]);
        expect(report.sources[0]?.labels.map((label) => label.status)).toEqual(
            new Array(18).fill("present"),
        );
    });

    it("counts a same-name Linear team label with the contract colour as present in its team", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: {
                ok: true,
                value: [
                    ...everyWorkspaceLabelExcept("AFK"),
                    { scope: "DOT", name: "AFK", colour: "#5e6ad2", id: "label-afk" },
                ],
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(linear.created).toEqual([]);
        expect(linear.recoloured).toEqual([]);
        expect(report.sources[0]?.labels.find((label) => label.label === "AFK")).toEqual({
            scope: "DOT",
            label: "AFK",
            status: "present",
            colour: "#5e6ad2",
            expected: null,
            note: null,
        });
        expect(report.outcome).toBe("advance");
    });

    it("creates labels per configured repository, matching labels only in their own scope", async () => {
        const github = fake("github", {
            labelScopes: ["owner/a", "owner/b"],
            labels: {
                ok: true,
                value: [
                    { scope: "owner/a", name: "work", colour: "#2f80ed" },
                    { scope: "owner/b", name: "personal", colour: "#27ae60" },
                ],
            },
        });
        await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created.map(([scope, name]) => `${scope} ${name}`)).toEqual([
            "owner/a personal",
            "owner/a AFK",
            "owner/a HITL",
            "owner/a grill-me",
            "owner/a proposal",
            "owner/a implement",
            "owner/a verify",
            "owner/a code-review",
            "owner/a qa",
            "owner/a external-review",
            "owner/a wrap-up",
            "owner/a ready-to-merge",
            "owner/a taken",
            "owner/a triage-me",
            "owner/a no-loop",
            "owner/a bug",
            "owner/a by-autonomous",
            "owner/b work",
            "owner/b AFK",
            "owner/b HITL",
            "owner/b grill-me",
            "owner/b proposal",
            "owner/b implement",
            "owner/b verify",
            "owner/b code-review",
            "owner/b qa",
            "owner/b external-review",
            "owner/b wrap-up",
            "owner/b ready-to-merge",
            "owner/b taken",
            "owner/b triage-me",
            "owner/b no-loop",
            "owner/b bug",
            "owner/b by-autonomous",
        ]);
    });

    it("reports that Beads needs no label creation and creates nothing there", async () => {
        const source = beads();
        const report = await bootstrapLabels(
            trackers({ beads: source, github: fake("github"), linear: fake("linear") }),
            config({ github: false, linear: false }),
            STARTED,
        );
        expect(source.listed).toBe(0);
        expect(source.created).toEqual([]);
        expect(source.recoloured).toEqual([]);
        expect(report.sources).toEqual([
            {
                source: "beads",
                applicable: false,
                evaluable: true,
                reason: "Beads needs no label creation: labels exist by use",
                labels: [],
            },
        ]);
        expect(report.outcome).toBe("advance");
    });

    it("reports an unauthenticated Linear as not evaluable and still processes GitHub and Beads", async () => {
        const github = fake("github", { labelScopes: ["owner/repo"] });
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: false, error: UNAUTHENTICATED },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear }),
            config(),
            STARTED,
        );
        expect(report.sources.map((entry) => entry.source)).toEqual(["beads", "github", "linear"]);
        expect(github.created).toHaveLength(18);
        expect(linear.created).toEqual([]);
        expect(report.sources[2]).toEqual({
            source: "linear",
            applicable: true,
            evaluable: false,
            reason: UNAUTHENTICATED,
            labels: [],
        });
        expect(report.sources[2]?.reason).toContain("linear auth login");
        expect(report.outcome).toBe("not-evaluable");
    });

    it("processes every later source although an earlier one fails", async () => {
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: false,
                error: "gh label list --repo owner/repo: gh CLI not found on PATH",
            },
        });
        const linear = fake("linear", { labelScopes: ["workspace"] });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear }),
            config(),
            STARTED,
        );
        expect(linear.created).toHaveLength(18);
        expect(report.sources[1]).toMatchObject({ source: "github", evaluable: false });
        expect(report.sources[2]).toMatchObject({ source: "linear", evaluable: true });
        expect(report.outcome).toBe("not-evaluable");
    });

    it("reports a label that could not be created as failed and the run as not evaluable", async () => {
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: true, value: everyWorkspaceLabelExcept("HITL") },
            create: () => ({
                ok: false,
                error: "linear label create: linear failed: rate limited",
            }),
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.sources[0]?.evaluable).toBe(true);
        expect(report.sources[0]?.labels.find((label) => label.label === "HITL")).toEqual({
            scope: "workspace",
            label: "HITL",
            status: "failed",
            colour: null,
            expected: null,
            note: "linear label create: linear failed: rate limited",
        });
        expect(report.outcome).toBe("not-evaluable");
    });

    it("reports a label that could not be recoloured as failed, processes the others and is not evaluable", async () => {
        const error =
            "linear api issueLabelUpdate --variable id=label-afk --variable color=#5e6ad2: Linear did not report success";
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: {
                ok: true,
                value: everyWorkspaceLabelExcept("taken").map((label) =>
                    label.name === "AFK" || label.name === "HITL"
                        ? { ...label, colour: "#000000", id: `label-${label.name.toLowerCase()}` }
                        : label,
                ),
            },
            recolour: (label) =>
                label.name === "AFK" ? { ok: false, error } : { ok: true, value: undefined },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        const labels = report.sources[0]?.labels ?? [];
        expect(labels.find((label) => label.label === "AFK")).toEqual({
            scope: "workspace",
            label: "AFK",
            status: "failed",
            colour: null,
            expected: null,
            note: error,
        });
        expect(linear.recoloured.map(([label, colour]) => [label.name, colour])).toEqual([
            ["AFK", "#5e6ad2"],
            ["HITL", "#eb5757"],
        ]);
        expect(labels.find((label) => label.label === "HITL")?.status).toBe("recoloured");
        expect(linear.created).toEqual([["workspace", "taken", "#95a2b3"]]);
        expect(report.sources[0]?.evaluable).toBe(true);
        expect(report.outcome).toBe("not-evaluable");
    });

    it("leaves a label outside the contract untouched and does not report it", async () => {
        const bug = { scope: "owner/dotfiles", name: "enhancement", colour: "#d73a4a" };
        const github = fake("github", {
            labelScopes: ["owner/dotfiles"],
            labels: {
                ok: true,
                value: [
                    bug,
                    ...everyWorkspaceLabelExcept("none").map((label) => ({
                        ...label,
                        scope: "owner/dotfiles",
                    })),
                ],
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.created).toEqual([]);
        expect(github.recoloured).toEqual([]);
        expect(report.sources[0]?.labels.map((label) => label.label as string)).not.toContain(
            "enhancement",
        );
        expect(report.sources[0]?.labels).toHaveLength(18);
    });

    it("omits a disabled source and never calls its tracker", async () => {
        const github = fake("github", { labelScopes: ["owner/repo"] });
        const linear = fake("linear", { labelScopes: ["workspace"] });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear }),
            config({ github: false }),
            STARTED,
        );
        expect(report.sources.map((entry) => entry.source)).toEqual(["beads", "linear"]);
        expect(github.listed).toBe(0);
        expect(github.created).toEqual([]);
    });

    it("does not list labels for a source with no label scopes", async () => {
        const github = fake("github");
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(github.listed).toBe(0);
        expect(report.sources).toEqual([
            { source: "github", applicable: true, evaluable: true, reason: null, labels: [] },
        ]);
        expect(report.outcome).toBe("advance");
    });
});

describe("renderBootstrapText", () => {
    it("prints one line per source and per GitHub repository, with each status in order", async () => {
        const github = fake("github", {
            labelScopes: ["owner/repo", "owner/other"],
            labels: {
                ok: true,
                value: [
                    { scope: "owner/repo", name: "AFK", colour: "#000000" },
                    ...everyWorkspaceLabelExcept("none").map((label) => ({
                        ...label,
                        scope: "owner/other",
                    })),
                ],
            },
            create: (scope, name) =>
                name === "grill-me"
                    ? {
                          ok: false,
                          error: `gh label create grill-me --repo ${scope}: gh failed: HTTP 403`,
                      }
                    : { ok: true, value: undefined },
        });
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: false, error: UNAUTHENTICATED },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear }),
            config(),
            STARTED,
        );
        expect(renderBootstrapText(report)).toBe(
            [
                "label bootstrap — started 2026-09-26T10:00:00.000Z",
                "outcome: not-evaluable",
                "  beads     not applicable — Beads needs no label creation: labels exist by use",
                "  github    owner/repo: created work, personal, HITL, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous; recoloured AFK (was #000000); failed grill-me (gh label create grill-me --repo owner/repo: gh failed: HTTP 403)",
                "  github    owner/other: present work, personal, AFK, HITL, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous",
                `  linear    not evaluable — ${UNAUTHENTICATED}`,
            ].join("\n"),
        );
    });

    it("lists a label whose recolour failed under failed with its error", async () => {
        const github = fake("github", {
            labelScopes: ["owner/repo"],
            labels: {
                ok: true,
                value: everyWorkspaceLabelExcept("none").map((label) => ({
                    ...label,
                    scope: "owner/repo",
                    colour: label.name === "HITL" ? "#000000" : label.colour,
                })),
            },
            recolour: () => ({
                ok: false,
                error: "gh label edit HITL --repo owner/repo: gh failed: HTTP 403",
            }),
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(renderBootstrapText(report)).toBe(
            [
                "label bootstrap — started 2026-09-26T10:00:00.000Z",
                "outcome: not-evaluable",
                "  github    owner/repo: present work, personal, AFK, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge, taken, triage-me, no-loop, bug, by-autonomous; failed HITL (gh label edit HITL --repo owner/repo: gh failed: HTTP 403)",
            ].join("\n"),
        );
    });

    it("says so when an evaluable source has no label scopes", async () => {
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear: fake("linear") }),
            config({ beads: false, linear: false }),
            STARTED,
        );
        expect(renderBootstrapText(report)).toBe(
            [
                "label bootstrap — started 2026-09-26T10:00:00.000Z",
                "outcome: advance",
                "  github    no label scopes to bootstrap",
            ].join("\n"),
        );
    });
});

describe("renderBootstrapJson", () => {
    it("prints the report as one autonomous.bootstrap.v1 JSON document", async () => {
        const report = await bootstrapLabels(
            trackers({
                beads: beads(),
                github: fake("github", { labelScopes: ["owner/repo"] }),
                linear: fake("linear", { labelScopes: ["workspace"] }),
            }),
            config(),
            STARTED,
        );
        const json = renderBootstrapJson(report);
        expect(json).toBe(JSON.stringify(report, null, 2));
        expect(JSON.parse(json)).toMatchObject({
            schema: "autonomous.bootstrap.v1",
            startedAt: "2026-09-26T10:00:00.000Z",
            outcome: "advance",
        });
    });
});

const PHASES: Readonly<Record<string, TrackerState["phase"]>> = {
    Todo: "unstarted",
    "In Progress": "started",
    "In Review": "started",
    Doing: "started",
    open: "unstarted",
    in_progress: "started",
};
const open = (...names: string[]): TrackerState[] =>
    names.map((name) => ({ name, finished: false, phase: PHASES[name] ?? null }));
const finished = (...names: string[]): TrackerState[] =>
    names.map((name) => ({ name, finished: true, phase: null }));

const DOT_STATES: TrackerState[] = [
    ...open("Backlog", "Todo", "In Progress", "In Review"),
    ...finished("Done", "Canceled", "Duplicate"),
];
const DOT_OFFERED = ["Backlog", "Todo", "In Progress", "In Review"];
const MON_STATES: TrackerState[] = [...open("Triage", "Todo", "Doing"), ...finished("Done")];
const DOT_MAPPING: StageMapping = { implement: "In Progress", "code-review": "In Review" };

function teams(
    options: {
        automation?: Record<string, TrackerResult<string[]>>;
        mon?: TrackerResult<TrackerState[]>;
    } = {},
): Fake {
    return fake("linear", {
        stateScopes: { ok: true, value: ["DOT", "MON"] },
        states: {
            DOT: { ok: true, value: DOT_STATES },
            MON: options.mon ?? { ok: true, value: MON_STATES },
        },
        ...(options.automation !== undefined && { automation: options.automation }),
    });
}

describe("The bootstrap reads the states of each scope", () => {
    it("Team DOT", async () => {
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear: teams() }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.mappings?.find((entry) => entry.scope === "DOT")?.offered).toEqual(
            DOT_OFFERED,
        );
    });

    it("Beads statuses", async () => {
        const statuses = beads({
            stateScopes: { ok: true, value: ["beads"] },
            states: {
                beads: {
                    ok: true,
                    value: [
                        ...open("open", "in_progress", "blocked", "hooked", "deferred", "pinned"),
                        ...finished("closed"),
                    ],
                },
            },
        });
        const report = await bootstrapLabels(
            trackers({ beads: statuses, github: fake("github"), linear: fake("linear") }),
            config({ github: false, linear: false }),
            STARTED,
        );
        expect(report.mappings).toMatchObject([
            {
                source: "beads",
                scope: "beads",
                name: "Beads directory /repo",
                offered: ["open", "in_progress", "blocked", "hooked", "deferred", "pinned"],
                saved: null,
            },
        ]);
        expect(report.outcome).toBe("advance");
    });

    it("reads no state of a disabled source", async () => {
        const linear = teams();
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ linear: false }),
            STARTED,
        );
        expect(report.mappings).toEqual([]);
        expect(report.mappingQuestions).toEqual([]);
    });
});

describe("States unreadable", () => {
    it("States unreadable", async () => {
        const error = "linear api teams --variable key=MON: Linear CLI is not authenticated";
        const github = fake("github", { labelScopes: ["owner/repo"] });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github, linear: teams({ mon: { ok: false, error } }) }),
            config(),
            STARTED,
        );
        expect(
            report.sources.map((entry) => [entry.source, entry.evaluable, entry.reason]),
        ).toEqual([
            ["beads", true, "Beads needs no label creation: labels exist by use"],
            ["github", true, null],
            ["linear", false, error],
        ]);
        expect(github.created).toHaveLength(18);
        expect(report.mappings?.map((entry) => entry.scope)).toEqual(["DOT"]);
        expect(report.outcome).toBe("not-evaluable");
    });

    it("reports a failed team listing naming its command", async () => {
        const error = "linear team list --json: linear CLI not found on PATH";
        const linear = fake("linear", { stateScopes: { ok: false, error } });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.sources[0]).toMatchObject({ evaluable: false, reason: error });
        expect(report.outcome).toBe("not-evaluable");
    });

    it("appends a team's state error to a failed label listing", async () => {
        const error = "linear api teams --variable key=MON: Linear CLI is not authenticated";
        const linear = fake("linear", {
            labelScopes: ["workspace"],
            labels: { ok: false, error: UNAUTHENTICATED },
            stateScopes: { ok: true, value: ["MON"] },
            states: { MON: { ok: false, error } },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.sources[0]).toMatchObject({
            evaluable: false,
            reason: `${UNAUTHENTICATED}; ${error}`,
        });
    });

    it("joins the state errors of two teams", async () => {
        const dot = "linear api teams --variable key=DOT: Linear CLI is not authenticated";
        const mon = "linear api teams --variable key=MON: Linear CLI is not authenticated";
        const linear = fake("linear", {
            stateScopes: { ok: true, value: ["DOT", "MON"] },
            states: { DOT: { ok: false, error: dot }, MON: { ok: false, error: mon } },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.sources[0]).toMatchObject({ evaluable: false, reason: `${dot}; ${mon}` });
    });

    it("reports Beads statuses that cannot be read as not evaluable, not as not applicable", async () => {
        const error = "bd statuses --json: bd CLI not found on PATH";
        const statuses = beads({
            stateScopes: { ok: true, value: ["beads"] },
            states: { beads: { ok: false, error } },
        });
        const report = await bootstrapLabels(
            trackers({ beads: statuses, github: fake("github"), linear: fake("linear") }),
            config({ github: false, linear: false }),
            STARTED,
        );
        expect(report.sources[0]).toMatchObject({
            source: "beads",
            evaluable: false,
            reason: error,
        });
        expect(renderBootstrapText(report)).toContain(`  beads     not evaluable — ${error}`);
    });
});

describe("The bootstrap asks for a missing mapping", () => {
    it("Team without a mapping", async () => {
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear: teams() }),
            config({ beads: false, github: false }, { linear: { DOT: DOT_MAPPING } }),
            STARTED,
        );
        expect(report.mappingQuestions?.map((question) => question.id)).toEqual([
            mappingId("linear", "MON", stateDigest(MON_STATES)),
        ]);
        expect(report.mappings?.find((entry) => entry.scope === "DOT")).toMatchObject({
            saved: DOT_MAPPING,
            question: null,
        });
    });

    it("asks nothing about a scope that offers no state", async () => {
        const linear = fake("linear", {
            stateScopes: { ok: true, value: ["OPS"] },
            states: { OPS: { ok: true, value: finished("Done") } },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.mappingQuestions).toEqual([]);
        expect(report.mappings).toMatchObject([{ scope: "OPS", offered: [], question: null }]);
        expect(renderBootstrapText(report)).toContain(
            "  Linear team OPS: offers no state; no mapping, not asked: no state to offer",
        );
    });

    it("asks nothing about a scope whose saved mapping is empty", async () => {
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear: teams() }),
            config({ beads: false, github: false }, { linear: { DOT: {}, MON: {} } }),
            STARTED,
        );
        expect(report.mappingQuestions).toEqual([]);
    });

    it("asks at most four questions and leaves the rest for a later bootstrap", async () => {
        const keys = ["AAA", "BBB", "CCC", "DDD", "EEE"];
        const linear = fake("linear", {
            stateScopes: { ok: true, value: keys },
            states: Object.fromEntries(keys.map((key) => [key, { ok: true, value: open("Todo") }])),
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.mappingQuestions?.map((question) => question.header)).toEqual([
            "AAA states",
            "BBB states",
            "CCC states",
            "DDD states",
        ]);
        expect(report.mappings?.[4]).toMatchObject({ scope: "EEE", saved: null, question: null });
    });
});

describe("What a mapping question holds", () => {
    it("Question for DOT", async () => {
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear: teams() }),
            config({ beads: false, github: false }),
            STARTED,
        );
        const [question] = report.mappingQuestions ?? [];
        expect(question).toMatchObject({
            id: mappingId("linear", "DOT", stateDigest(DOT_STATES)),
            step: "state-mapping",
            header: "DOT states",
            options: [
                { label: "Use this mapping", value: "proposed" },
                { label: "Customize", value: "customize" },
                { label: "Leave unchanged", value: "none" },
                { label: "Later", value: null },
            ],
            multiSelect: false,
        });
        expect(question?.id).toMatch(/^state-mapping:linear:DOT:[0-9a-f]{10}$/);
        expect(question?.question.split("\n")).toEqual([
            "Proposed from the order of Linear team DOT's own states:",
            "",
            "Stage            →  State",
            "grill-me         →  Todo",
            "proposal         →  Todo",
            "implement        →  In Progress",
            "verify           →  In Review",
            "code-review      →  In Review",
            "qa               →  In Review",
            "external-review  →  In Review",
            "wrap-up          →  In Review",
            "ready-to-merge   →  In Review",
            "",
            "DOT states: 1 Backlog · 2 Todo · 3 In Progress · 4 In Review",
            "",
            "To edit it, type through Other <stage>=<number or state name> pairs separated by spaces, or <stage>=none to leave a stage unchanged, for example implement=3 qa=none; a stage not named keeps the proposed state.",
        ]);
    });

    it("shows a stage with no state of its phase as unchanged", async () => {
        const linear = fake("linear", {
            stateScopes: { ok: true, value: ["OPS"] },
            states: { OPS: { ok: true, value: open("Triage", "Doing") } },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        const lines = report.mappingQuestions?.[0]?.question.split("\n") ?? [];
        expect(lines.slice(3, 6)).toEqual([
            "grill-me         →  unchanged",
            "proposal         →  unchanged",
            "implement        →  Doing",
        ]);
        expect(lines).toContain("OPS states: 1 Triage · 2 Doing");
    });

    it("keeps the header within 12 characters", async () => {
        const linear = fake("linear", {
            stateScopes: { ok: true, value: ["PLATFORM"] },
            states: { PLATFORM: { ok: true, value: open("Todo") } },
        });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }),
            STARTED,
        );
        expect(report.mappingQuestions?.[0]?.header).toBe("PLATFORM");
    });
});

describe("Warning about Linear Git automation", () => {
    it("Automation on", async () => {
        const linear = teams({ automation: { DOT: { ok: true, value: ["In Review"] } } });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }, { linear: { DOT: DOT_MAPPING } }),
            STARTED,
        );
        expect(linear.automationRead).toEqual(["DOT"]);
        const warning = report.mappings?.find((entry) => entry.scope === "DOT")?.warning;
        expect(warning).toContain("Linear team DOT's Git automation also moves its issues");
        expect(warning).toContain("In Review");
        expect(report.mappings?.find((entry) => entry.scope === "MON")?.warning).toBeNull();
        expect(report.outcome).toBe("advance");
    });

    it("warns nothing when the automation moves no issue", async () => {
        const linear = teams();
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }, { linear: { DOT: DOT_MAPPING } }),
            STARTED,
        );
        expect(report.mappings?.map((entry) => entry.warning)).toEqual([null, null]);
    });

    it("makes Linear not evaluable when the automation cannot be read", async () => {
        const error = "linear api gitAutomationStates --variable key=DOT: rate limited";
        const linear = teams({ automation: { DOT: { ok: false, error } } });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }, { linear: { DOT: DOT_MAPPING } }),
            STARTED,
        );
        expect(report.sources[0]).toMatchObject({ evaluable: false, reason: error });
        expect(report.mappings?.find((entry) => entry.scope === "DOT")).toMatchObject({
            offered: DOT_OFFERED,
            saved: DOT_MAPPING,
            warning: null,
        });
        expect(report.outcome).toBe("not-evaluable");
    });
});

describe("Mapping section", () => {
    it("Mapping section", async () => {
        const linear = teams({ automation: { DOT: { ok: true, value: ["In Review"] } } });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }, { linear: { DOT: DOT_MAPPING } }),
            STARTED,
        );
        const document = JSON.parse(renderBootstrapJson(report)) as typeof report;
        const monId = mappingId("linear", "MON", stateDigest(MON_STATES));
        expect(document.mappings).toEqual([
            {
                source: "linear",
                scope: "DOT",
                name: "Linear team DOT",
                offered: DOT_OFFERED,
                saved: DOT_MAPPING,
                warning: expect.stringContaining("Git automation") as unknown,
                question: null,
            },
            {
                source: "linear",
                scope: "MON",
                name: "Linear team MON",
                offered: ["Triage", "Todo", "Doing"],
                saved: null,
                warning: null,
                question: monId,
            },
        ]);
        expect(document.mappingQuestions?.map((question) => question.id)).toEqual([monId]);
    });

    it("prints each scope, its warning and, last, the questions as one JSON line", async () => {
        const linear = teams({ automation: { DOT: { ok: true, value: ["In Review"] } } });
        const report = await bootstrapLabels(
            trackers({ beads: beads(), github: fake("github"), linear }),
            config({ beads: false, github: false }, { linear: { DOT: DOT_MAPPING } }),
            STARTED,
        );
        const lines = renderBootstrapText(report).split("\n");
        const monId = mappingId("linear", "MON", stateDigest(MON_STATES));
        expect(lines.slice(3)).toEqual([
            "  Linear team DOT: offers Backlog, Todo, In Progress, In Review; maps implement → In Progress, code-review → In Review",
            `  warning: ${report.mappings?.[0]?.warning ?? ""}`,
            `  Linear team MON: offers Triage, Todo, Doing; no mapping, asked as ${monId}`,
            `mapping questions: ${JSON.stringify(report.mappingQuestions)}`,
        ]);
    });

    it("is relayed by the command in full, its mapping questions line included", () => {
        const runMd = readFileSync(
            join(import.meta.dirname, "../../commands/run.md"),
            "utf8",
        ).replaceAll(/\s+/g, " ");
        expect(runMd).toContain(
            "Verbatim means every line in full, however long, the `handoff:` and `mapping questions:` lines with all their JSON included: never shorten, elide, retype or summarise a line, or put a placeholder such as `[...]` in its place.",
        );
        expect(runMd).toContain(
            "end the command after relaying the report as step 2 says, its `mapping questions:` line included.",
        );
        expect(runMd).toContain(
            "Outside them, write at most one short sentence, as in step 2 of Steps.",
        );
        expect(runMd).not.toContain("as in step 2. 4. When this report carries");
    });
});
