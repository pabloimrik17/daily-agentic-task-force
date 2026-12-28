import { rmSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STAGE_ORDER } from "../label-contract/contract.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { renderMarker } from "../publish/markers.ts";
import { ALL_PASSED, comment, CONFIG, thread } from "../review-bots/test-fixtures.ts";
import { stateWithWorkspace } from "../transition/test-fixtures.ts";
import { selectCandidates } from "./candidates.ts";
import { isSupported, nextStage, splitByStage, splitForChoice } from "./stage.ts";
import type { Scope } from "../config.ts";
import type { StageName } from "./types.ts";
import { fakePullRequests, workTask } from "./test-fixtures.ts";
import { wrapUpCheck } from "./wait.ts";

describe("nextStage", () => {
    it("gives grill-me, which is supported, for a grill-me task", () => {
        const stage = nextStage(["personal", "grill-me"]);
        expect(stage).toBe("grill-me");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("gives proposal, which is supported, for an AFK task", () => {
        const stage = nextStage(["personal", "AFK", "proposal"]);
        expect(stage).toBe("proposal");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task ready to implement: gives implement, which is supported", () => {
        const stage = nextStage(["personal", "AFK", "implement"]);
        expect(stage).toBe("implement");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task ready to verify: gives verify, which is supported", () => {
        const stage = nextStage(["personal", "AFK", "verify"]);
        expect(stage).toBe("verify");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task ready for code review: gives code-review, which is supported", () => {
        const stage = nextStage(["personal", "AFK", "code-review"]);
        expect(stage).toBe("code-review");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task waiting for external review: gives external-review, which is supported", () => {
        const stage = nextStage(["personal", "HITL", "external-review"]);
        expect(stage).toBe("external-review");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task ready for QA: gives qa, which is supported", () => {
        const stage = nextStage(["personal", "HITL", "qa"]);
        expect(stage).toBe("qa");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task ready to merge: gives ready-to-merge, which is supported", () => {
        const stage = nextStage(["personal", "AFK", "ready-to-merge"]);
        expect(stage).toBe("ready-to-merge");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("Task ready for wrap-up: gives wrap-up, which is supported", () => {
        const stage = nextStage(["personal", "AFK", "wrap-up"]);
        expect(stage).toBe("wrap-up");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    // A stage declared later is one this build does not list.
    it("Task in a stage declared later: a stage not among the supported ones is not supported", () => {
        expect(STAGE_ORDER.filter((label) => !isSupported(label))).toEqual([]);
        expect(isSupported("merge-queue" as StageName)).toBe(false);
    });

    it("gives grill-me for an HITL task that also carries grill-me", () => {
        const stage = nextStage(["work", "HITL", "grill-me"]);
        expect(stage).toBe("grill-me");
        expect(stage !== null && isSupported(stage)).toBe(true);
    });

    it("gives null for a task without a stage label", () => {
        expect(nextStage(["personal", "AFK"])).toBeNull();
        expect(nextStage([])).toBeNull();
    });

    it("gives null for a task with two stage labels", () => {
        expect(nextStage(["personal", "AFK", "grill-me", "proposal"])).toBeNull();
    });

    it("reads the stage by exact spelling only", () => {
        expect(nextStage(["personal", "Grill Me", "PROPOSAL"])).toBeNull();
    });
});

describe("splitForChoice", () => {
    const at = (id: string, scope: Scope, stage: StageName) => ({ id, scope, stage });
    const WORK_MACHINE: Scope[] = ["work", "personal"];

    it("Work grill before personal implementation: keeps the work candidate, the personal one is lower scope tier", () => {
        const work = at("w", "work", "grill-me");
        const personal = at("p", "personal", "implement");
        expect(splitForChoice([personal, work], WORK_MACHINE)).toEqual({
            kept: [work],
            setAside: [{ candidate: personal, reason: "lower-scope-tier" }],
        });
    });

    it("splits by stage within the first tier and gives a candidate set aside for both its tier", () => {
        const grill = at("w1", "work", "grill-me");
        const proposal = at("w2", "work", "proposal");
        const personal = at("p", "personal", "grill-me");
        expect(splitForChoice([grill, personal, proposal], WORK_MACHINE)).toEqual({
            kept: [proposal],
            setAside: [
                { candidate: grill, reason: "less-advanced-stage" },
                { candidate: personal, reason: "lower-scope-tier" },
            ],
        });
    });

    it("No work candidate: the personal tier is split by stage alone", () => {
        const grill = at("p1", "personal", "grill-me");
        const proposal = at("p2", "personal", "proposal");
        expect(splitForChoice([grill, proposal], WORK_MACHINE)).toEqual({
            kept: [proposal],
            setAside: [{ candidate: grill, reason: "less-advanced-stage" }],
        });
    });

    it("Personal machine: sets no candidate aside as lower scope tier", () => {
        const first = at("p1", "personal", "grill-me");
        const second = at("p2", "personal", "grill-me");
        expect(splitForChoice([first, second], ["personal"])).toEqual({
            kept: [first, second],
            setAside: [],
        });
    });

    it("keeps nothing and sets nothing aside with no candidate", () => {
        expect(splitForChoice([], WORK_MACHINE)).toEqual({ kept: [], setAside: [] });
    });
});

describe("splitByStage", () => {
    const at = (id: string, stage: StageName) => ({ id, stage });

    it("keeps the proposal candidate and sets the grill-me one aside", () => {
        const grill = at("a", "grill-me");
        const proposal = at("b", "proposal");
        expect(splitByStage([grill, proposal])).toEqual({ kept: [proposal], setAside: [grill] });
    });

    it("Implementation before proposal: keeps the implement candidate and sets the proposal one aside", () => {
        const proposal = at("a", "proposal");
        const implement = at("b", "implement");
        expect(splitByStage([proposal, implement])).toEqual({
            kept: [implement],
            setAside: [proposal],
        });
    });

    it("Verification before implementation: keeps the verify candidate and sets the implement one aside", () => {
        const implement = at("a", "implement");
        const verify = at("b", "verify");
        expect(splitByStage([implement, verify])).toEqual({
            kept: [verify],
            setAside: [implement],
        });
    });

    it("Code review before verification: keeps the code-review candidate and sets the verify one aside", () => {
        const verify = at("a", "verify");
        const review = at("b", "code-review");
        expect(splitByStage([verify, review])).toEqual({ kept: [review], setAside: [verify] });
    });

    it("External review before code review: keeps the external-review candidate and sets the code-review one aside", () => {
        const review = at("a", "code-review");
        const external = at("b", "external-review");
        expect(splitByStage([review, external])).toEqual({
            kept: [external],
            setAside: [review],
        });
    });

    it("QA before code review: keeps the qa candidate and sets the code-review one aside", () => {
        const review = at("a", "code-review");
        const qa = at("b", "qa");
        expect(splitByStage([review, qa])).toEqual({ kept: [qa], setAside: [review] });
    });

    it("External review before QA: keeps the external-review candidate and sets the qa one aside", () => {
        const qa = at("a", "qa");
        const external = at("b", "external-review");
        expect(splitByStage([qa, external])).toEqual({ kept: [external], setAside: [qa] });
    });

    it("Ready to merge before external review: keeps the ready-to-merge candidate and sets the external-review one aside", () => {
        const external = at("a", "external-review");
        const merge = at("b", "ready-to-merge");
        expect(splitByStage([external, merge])).toEqual({ kept: [merge], setAside: [external] });
    });

    it("Wrap-up before external review: keeps the wrap-up candidate and sets the external-review one aside", () => {
        const external = at("a", "external-review");
        const wrapUp = at("b", "wrap-up");
        expect(splitByStage([external, wrapUp])).toEqual({ kept: [wrapUp], setAside: [external] });
    });

    it("Ready to merge before wrap-up: keeps the ready-to-merge candidate and sets the wrap-up one aside", () => {
        const wrapUp = at("a", "wrap-up");
        const merge = at("b", "ready-to-merge");
        expect(splitByStage([merge, wrapUp])).toEqual({ kept: [merge], setAside: [wrapUp] });
    });

    it("keeps every candidate of the most advanced stage, in order", () => {
        const [first, grill, second] = [
            at("a", "proposal"),
            at("b", "grill-me"),
            at("c", "proposal"),
        ];
        expect(splitByStage([first, grill, second])).toEqual({
            kept: [first, second],
            setAside: [grill],
        });
    });

    it("keeps all when every candidate is at the same stage", () => {
        const all = [at("a", "grill-me"), at("b", "grill-me")];
        expect(splitByStage(all)).toEqual({ kept: all, setAside: [] });
    });

    it("keeps a single candidate", () => {
        const only = at("a", "grill-me");
        expect(splitByStage([only])).toEqual({ kept: [only], setAside: [] });
    });

    it("keeps nothing for no candidate", () => {
        expect(splitByStage([])).toEqual({ kept: [], setAside: [] });
    });
});

describe("the most advanced stage among the candidates", () => {
    // An excluded task is no candidate, so it holds no stage back.
    it("Task waiting for replies does not hold the others back: the implement candidate is kept", async () => {
        const wrapping = workTask("linear", "DOT-7", ["personal", "AFK", "wrap-up"]);
        const implement = workTask("linear", "DOT-9", ["personal", "AFK", "implement"]);
        const made = await stateWithWorkspace({ source: "linear", id: "DOT-7" });
        const marker = renderMarker({
            kind: "decision",
            attempt: "linear:DOT-7:wrap-up:1",
            finding: "f1",
        });
        const asked = thread([comment("octocat", `Fix or defer?\n${marker}`, undefined, "OWNER")]);
        try {
            const found = await selectCandidates([wrapping, implement], {
                config: config(),
                details: async (listed) => Promise.resolve({ ok: true, value: [...listed] }),
                wrapUp: wrapUpCheck({
                    bots: CONFIG.bots,
                    state: made.state,
                    failureOf: async () => Promise.resolve(null),
                    pullRequests: fakePullRequests([], { checkRuns: ALL_PASSED, threads: [asked] }),
                }),
            });

            const { candidates, excluded } = found.ok
                ? found.value
                : { candidates: [], excluded: [] };
            expect(excluded).toMatchObject([{ id: "DOT-7", reason: "waiting-for-replies" }]);
            expect(splitByStage(candidates)).toMatchObject({
                kept: [{ task: { id: "DOT-9" }, stage: "implement" }],
                setAside: [],
            });
        } finally {
            rmSync(made.state, { recursive: true, force: true });
            rmSync(made.workspace, { recursive: true, force: true });
        }
    });
});
