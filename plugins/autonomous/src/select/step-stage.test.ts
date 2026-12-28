// Stage order in the step (spec work-selection, "Most advanced stage first").

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_PASSED } from "../review-bots/test-fixtures.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { SKILLS_PLUGIN } from "../stages/grill-me/prompt.ts";
import { installHandoff, unlagged } from "../stages/test-fixtures.ts";
import { branchFor } from "../workspace/infer.ts";
import { stateWithWorkspace } from "../transition/test-fixtures.ts";
import { buildSelectionPrompt } from "./compare.ts";
import { selectStep } from "./step.ts";
import {
    fakeChezmoi,
    fakePullRequests,
    fakeSelection,
    holdPrerequisites,
    locatedReader,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "./test-fixtures.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const GRILL = ["personal", "grill-me"];
const PROPOSAL = ["personal", "AFK", "proposal"];

function readers(calls: string[], tasks: ReturnType<typeof workTask>[]) {
    return [locatedReader("linear", tasks, calls)];
}

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

describe("select: most advanced stage first", () => {
    it("selects the only proposal candidate by code and sets the grill-me ones aside", async () => {
        const calls: string[] = [];
        const selection = fakeSelection(() => ({ ok: false, error: "not expected" }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "G-1", GRILL),
                    workTask("linear", "P-1", PROPOSAL),
                    workTask("linear", "G-2", GRILL),
                ]),
                selection,
            }),
        );

        expect(result.outcome).toBe("advance");
        expect(result.tier).toBe("code");
        expect(result.data.selected).toMatchObject({ id: "P-1", stage: "proposal" });
        expect(result.data.candidates.map((c) => c.id)).toEqual(["P-1"]);
        expect(result.data.setAside.map((c) => c.id)).toEqual(["G-1", "G-2"]);
        expect(new Set(result.data.setAside.map((c) => c.reason))).toEqual(
            new Set(["less-advanced-stage"]),
        );
        expect(result.data.excluded).toEqual([]);
        expect(selection.requests).toEqual([]);
    });

    it("Implementation before proposal: selects the implement candidate and sets the proposal one aside", async () => {
        const calls: string[] = [];
        const selection = fakeSelection(() => ({ ok: false, error: "not expected" }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "P-1", PROPOSAL),
                    workTask("linear", "I-1", ["personal", "AFK", "implement"]),
                ]),
                selection,
            }),
        );

        expect(result.outcome).toBe("advance");
        expect(result.data.selected).toMatchObject({ id: "I-1", stage: "implement" });
        expect(result.data.setAside.map((c) => c.id)).toEqual(["P-1"]);
    });

    it("External review before code review: selects the external-review candidate and sets the code-review one aside", async () => {
        const calls: string[] = [];
        // E-1's pull request is settled, so it is not waiting for its review bots.
        const { state, workspace: path } = await stateWithWorkspace({
            source: "linear",
            id: "E-1",
        });
        kept.push(state, path);
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "C-1", ["personal", "AFK", "code-review"]),
                    workTask("linear", "E-1", ["personal", "HITL", "external-review"]),
                ]),
                pullRequests: fakePullRequests(calls, { checkRuns: ALL_PASSED }),
                state,
            }),
        );

        expect(result.data.selected).toMatchObject({ id: "E-1", stage: "external-review" });
        expect(result.data.setAside.map((c) => c.id)).toEqual(["C-1"]);
    });

    it("QA before code review: selects the qa candidate and sets the code-review one aside", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "C-1", ["personal", "AFK", "code-review"]),
                    workTask("linear", "Q-1", ["personal", "HITL", "qa"]),
                ]),
            }),
        );

        expect(result.data.selected).toMatchObject({ id: "Q-1", stage: "qa" });
        expect(result.data.setAside.map((c) => c.id)).toEqual(["C-1"]);
    });

    it("External review before QA: selects the external-review candidate and sets the qa one aside", async () => {
        const calls: string[] = [];
        const { state, workspace: path } = await stateWithWorkspace({
            source: "linear",
            id: "E-1",
        });
        kept.push(state, path);
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "Q-1", ["personal", "HITL", "qa"]),
                    workTask("linear", "E-1", ["personal", "HITL", "external-review"]),
                ]),
                pullRequests: fakePullRequests(calls, { checkRuns: ALL_PASSED }),
                state,
            }),
        );

        expect(result.data.selected).toMatchObject({ id: "E-1", stage: "external-review" });
        expect(result.data.setAside.map((c) => c.id)).toEqual(["Q-1"]);
    });

    it("Ready to merge before external review: selects the ready-to-merge candidate and sets the external-review one aside", async () => {
        const calls: string[] = [];
        // E-1's pull request is settled, so it is a candidate and not waiting for its review bots.
        const { state, workspace: path } = await stateWithWorkspace({
            source: "linear",
            id: "E-1",
        });
        kept.push(state, path);
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "E-1", ["personal", "HITL", "external-review"]),
                    workTask("linear", "M-1", ["personal", "AFK", "ready-to-merge"]),
                ]),
                pullRequests: fakePullRequests(calls, { checkRuns: ALL_PASSED }),
                state,
            }),
        );

        expect(result.data.selected).toMatchObject({ id: "M-1", stage: "ready-to-merge" });
        expect(result.data.setAside.map((c) => c.id)).toEqual(["E-1"]);
    });

    it("gives the LLM the two proposal candidates only", async () => {
        const calls: string[] = [];
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "linear", id: "P-2", explanation: "Sooner." },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "P-1", PROPOSAL),
                    workTask("linear", "G-1", GRILL),
                    workTask("linear", "P-2", PROPOSAL),
                ]),
                selection,
            }),
        );

        expect(result.tier).toBe("llm");
        expect(selection.requests).toHaveLength(1);
        expect(selection.requests[0]?.candidates.map((c) => c.task.id)).toEqual(["P-1", "P-2"]);
        expect(result.reasons).toEqual(["selected linear → P-2 for proposal, from 2 candidates"]);
        expect(result.data.setAside.map((c) => c.id)).toEqual(["G-1"]);
    });

    it("Other scope at a later stage: selects the work candidate and sets the personal one aside as lower scope tier", async () => {
        const calls: string[] = [];
        const selection = fakeSelection(() => ({ ok: false, error: "not expected" }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                chezmoi: fakeChezmoi({ machineType: "work" }, calls),
                readers: readers(calls, [
                    workTask("linear", "W-1", ["work", "grill-me"]),
                    workTask("linear", "P-1", PROPOSAL),
                ]),
                selection,
            }),
        );

        expect(result.data.selected).toMatchObject({ id: "W-1", scope: "work" });
        expect(result.data.selected).not.toHaveProperty("exception");
        expect(result.data.setAside).toMatchObject([{ id: "P-1", reason: "lower-scope-tier" }]);
    });

    it("keeps every candidate and sets none aside at the same stage", async () => {
        const calls: string[] = [];
        const selection = fakeSelection(() => ({
            ok: true,
            answer: { source: "linear", id: "G-1", explanation: "Sooner." },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "G-1", GRILL),
                    workTask("linear", "G-2", GRILL),
                ]),
                selection,
            }),
        );

        expect(result.data.candidates).toHaveLength(2);
        expect(result.data.setAside).toEqual([]);
    });

    it("renders the set-aside candidate apart from the excluded tasks", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "G-1", GRILL),
                    workTask("linear", "P-1", PROPOSAL),
                    workTask("linear", "T-1", [...GRILL, "taken"]),
                ]),
            }),
        );

        const text = selectStep.render(result);
        expect(text).toContain(
            "    linear → G-1 → Task G-1 (personal, grill-me, less advanced stage)",
        );
        expect(text.indexOf("set aside")).toBeLessThan(text.indexOf("excluded:"));
        expect(text.slice(text.indexOf("excluded:"))).not.toContain("G-1");
    });
});

describe("select: Triage and selection ignore whether a task is a bug", () => {
    async function compared(tasks: ReturnType<typeof workTask>[]) {
        const calls: string[] = [];
        const selection = fakeSelection((request) => ({
            ok: true,
            answer: {
                source: "beads",
                id: request.candidates[0]!.task.id,
                explanation: "First.",
            },
        }));
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: [locatedReader("beads", tasks, calls)],
                selection,
            }),
        );
        return { result, request: selection.requests[0]! };
    }

    it("Selection of a Beads bug task: two proposal tasks that differ only in bug are judged and ordered alike", async () => {
        const plain = (isBug: boolean) => [
            workTask("beads", "B-1", PROPOSAL, { title: "Same task", bug: isBug }),
            workTask("beads", "B-2", PROPOSAL, { title: "Same task", bug: !isBug }),
        ];
        const first = await compared(plain(true));
        const second = await compared(plain(false));

        for (const { result, request } of [first, second]) {
            expect(result.outcome).toBe("advance");
            expect(result.data.excluded).toEqual([]);
            expect(result.data.setAside).toEqual([]);
            expect(result.data.candidates.map((c) => [c.id, c.stage])).toEqual([
                ["B-1", "proposal"],
                ["B-2", "proposal"],
            ]);
            expect(request.candidates.map((c) => [c.task.id, c.stage, c.autonomy])).toEqual([
                ["B-1", "proposal", "AFK"],
                ["B-2", "proposal", "AFK"],
            ]);
        }
        expect(first.request.candidates.map((c) => c.task.bug)).toEqual([true, false]);
        expect(buildSelectionPrompt(first.request)).toBe(buildSelectionPrompt(second.request));
    });
});

describe("select: slots in a loop", () => {
    function capacity(isGrillFull: boolean, isWorkFull = false, isMergeFull = false) {
        const kind = { occupied: 0, limit: 1, source: "default", attempts: [] };
        return {
            step: "capacity",
            tier: "code" as const,
            outcome: "advance" as const,
            reasons: [],
            data: {
                grill: { ...kind, full: isGrillFull },
                work: { ...kind, full: isWorkFull },
                merge: { ...kind, full: isMergeFull },
            },
        };
    }

    it("excludes the grill-me task as no free slot and selects the proposal one, in a loop", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "G-1", GRILL),
                    workTask("linear", "P-1", PROPOSAL),
                ]),
                results: [capacity(true)],
                args: { loop: true },
            }),
        );

        expect(result.data.excluded).toMatchObject([{ id: "G-1", reason: "no-free-slot" }]);
        expect(result.data.selected).toMatchObject({ id: "P-1" });
        expect(result.data.setAside).toEqual([]);
    });

    it("excludes the proposal task as no free slot and selects the grill-me one, in a loop", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "G-1", GRILL),
                    workTask("linear", "P-1", PROPOSAL),
                ]),
                results: [capacity(false, true)],
                args: { loop: true },
            }),
        );

        expect(result.data.excluded).toMatchObject([{ id: "P-1", reason: "no-free-slot" }]);
        expect(result.data.selected).toMatchObject({ id: "G-1" });
        expect(result.data.setAside).toEqual([]);
    });

    it("Merge slot: excludes the ready-to-merge task as no free slot and selects the implement one, in a loop", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "M-1", ["personal", "AFK", "ready-to-merge"]),
                    workTask("linear", "I-1", ["personal", "AFK", "implement"]),
                ]),
                results: [capacity(false, false, true)],
                args: { loop: true },
                selection: fakeSelection(() => ({
                    ok: true,
                    answer: {
                        source: "linear",
                        id: "I-1",
                        explanation: "only one",
                    },
                })),
            }),
        );

        expect(result.data.excluded).toMatchObject([{ id: "M-1", reason: "no-free-slot" }]);
        expect(result.data.selected).toMatchObject({ id: "I-1", stage: "implement" });
    });

    it("Merge slot: selects the ready-to-merge task with a free merge slot while the work kind is full", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [
                    workTask("linear", "M-1", ["personal", "AFK", "ready-to-merge"]),
                    workTask("linear", "I-1", ["personal", "AFK", "implement"]),
                ]),
                results: [capacity(false, true, false)],
                args: { loop: true },
                selection: fakeSelection(() => ({
                    ok: true,
                    answer: {
                        source: "linear",
                        id: "M-1",
                        explanation: "only one",
                    },
                })),
            }),
        );

        expect(result.data.excluded).toMatchObject([{ id: "I-1", reason: "no-free-slot" }]);
        expect(result.data.selected).toMatchObject({ id: "M-1", stage: "ready-to-merge" });
    });

    it("applies no slot outside a loop", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [workTask("linear", "G-1", GRILL)]),
                results: [capacity(true)],
            }),
        );

        expect(result.data.excluded).toEqual([]);
        expect(result.data.selected).toMatchObject({ id: "G-1" });
    });

    it("applies no slot in a loop when capacity could not be evaluated", async () => {
        const calls: string[] = [];
        const result = await selectStep.run(
            selectContext({
                workspace,
                calls,
                readers: readers(calls, [workTask("linear", "G-1", GRILL)]),
                results: [{ ...capacity(true), outcome: "not-evaluable", data: null }],
                args: { loop: true },
            }),
        );

        expect(result.data.selected).toMatchObject({ id: "G-1" });
    });
});

describe("select: a lagging stage label", () => {
    // Both grill-me skills where the run finds them, so only the lagging label fails.
    function grillSkills(): string {
        const home = installHandoff(mkdtempSync(join(tmpdir(), "select-home-")), "Hand off.");
        kept.push(home);
        const skill = join(home, ".claude", "plugins", "cache", "mattpocock", SKILLS_PLUGIN, "1");
        const dir = join(skill, "skills", "engineering", "grill-with-docs");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "SKILL.md"), "---\nname: grill-with-docs\n---\n\nGrill.\n");
        return home;
    }

    it("reports the chosen grill-me task whose pull request is merged as stuck, with the reason", async () => {
        vi.spyOn(grillMeStage, "prerequisites").mockRestore();
        const task = workTask("linear", "G-1", GRILL);
        const url = "https://github.com/demo/dotfiles/pull/12";
        const merged = { number: 12, url, title: "Task G-1", state: "MERGED" as const };
        const readers = unlagged(undefined, { ok: true, value: merged });
        const calls: string[] = [];
        const ctx = selectContext({
            workspace,
            calls,
            readers: [locatedReader("linear", [task], calls)],
            pullRequests: () => readers.pullRequests,
            git: readers.git,
        });

        const result = await selectStep.run({
            ...ctx,
            io: {
                ...ctx.io,
                home: grillSkills(),
                context: () => ({
                    beads: readers.context,
                    github: readers.context,
                    linear: readers.context,
                }),
            },
        });

        expect(result.data.selected).toBeNull();
        expect(result.data.excluded).toMatchObject([
            {
                id: "G-1",
                reason: "prerequisites",
                detail: `the stage label grill-me lags: the pull request ${url} from ${branchFor(task)} is merged`,
                stuck: true,
            },
        ]);
    });
});
