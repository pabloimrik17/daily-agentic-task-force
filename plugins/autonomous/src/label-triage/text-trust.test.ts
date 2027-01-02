import { describe, expect, it } from "vitest";

import type { Source } from "../config.ts";
import type { TextTrustReader } from "../context/types.ts";
import type { DecidedGroup } from "../label-contract/contract.ts";
import { fakeTextTrust } from "../trust-fixtures.ts";
import { TRUSTED_TEXT, type TextTrust } from "../trust.ts";
import type { JudgementAnswer, JudgementRequest } from "./judgement.ts";
import { labelTriageStep } from "./step.ts";
import { config, fakeJudgement, task, trackers, triageContext } from "./test-fixtures.ts";
import type { TrackerTask } from "./trackers/tracker.ts";

const STRANGER: TextTrust = {
    authorTrusted: false,
    description: { trusted: false, reason: "its author wrote it last" },
    title: { trusted: false, reason: "a bot renamed it last" },
};

const GRILL_REASON =
    "the description is not trusted: its author wrote it last; the title is not trusted: a bot renamed it last";

const READ_ERROR = "gh api graphql (issue owner/repo#1): HTTP 502";

const UNDECIDED = `autonomy and stage left undecided, who wrote its text could not be read: ${READ_ERROR}`;

const ONE = "owner/repo#1";
const TWO = "owner/repo#2";

type GroupAnswer = NonNullable<JudgementAnswer["scope"]>;

const judged = (labels: string[], confidence: number): GroupAnswer => ({
    labels,
    confidence,
    reason: "judged",
});

type Judgement = ReturnType<typeof fakeJudgement>;

// Answers `work` and `AFK`, each at the confidence given.
const judgeAll = (confidence: number): Judgement =>
    fakeJudgement((request: JudgementRequest) => ({
        ok: true,
        answers: request.tasks.map(({ id, groups }): JudgementAnswer => ({
            id,
            ...(groups.includes("scope") && { scope: judged(["work"], confidence) }),
            ...(groups.includes("autonomy") && { autonomy: judged(["AFK"], confidence) }),
        })),
    }));

interface Given {
    answers?: Record<string, TextTrust | string>; // per task id; trusted when absent
    judgement?: Judgement;
    settings?: ReturnType<typeof config>;
    apply?: boolean;
    github?: NonNullable<Parameters<typeof trackers>[2]>["github"];
}

interface Triaged {
    result: Awaited<ReturnType<typeof labelTriageStep.run>>;
    writes: string[]; // the labels added and removed, in order
    reads: string[]; // the ids whose writers were read
    requested: [string, DecidedGroup[]][]; // each task sent to the judgement, with its groups
    records: [string, string, string[], string][];
}

const triage = async (
    listings: Partial<Record<Source, TrackerTask[]>>,
    { answers = {}, judgement = judgeAll(0.97), settings = config(), apply = true, github }: Given,
): Promise<Triaged> => {
    const calls: string[] = [];
    const read: TextTrustReader["read"] = async (given) =>
        fakeTextTrust(answers[given.id] ?? TRUSTED_TEXT, calls).github.read(given);
    const result = await labelTriageStep.run(
        triageContext({
            config: settings,
            trackers: trackers(calls, listings, { github }),
            judgement,
            args: { apply },
            textTrust: () => ({ beads: { read }, github: { read }, linear: { read } }),
        }),
    );
    return {
        result,
        writes: calls.filter((call) => /:(?:add|remove)Label:/.test(call)),
        reads: calls.filter((call) => call.startsWith("textTrust:")),
        requested: judgement.requests.flatMap((request) =>
            request.tasks.map(({ id, groups }): [string, DecidedGroup[]] => [id, groups]),
        ),
        records: result.data.records.map(({ taskId, group, labels, status }) => [
            taskId,
            group,
            labels,
            status,
        ]),
    };
};

const issue = (
    labels: string[],
    { id = ONE, ...overrides }: Partial<TrackerTask> = {},
): TrackerTask => task("github", id, labels, overrides);

const withAliases = (
    aliases: Partial<Record<"AFK" | "HITL" | "grill-me", string[]>>,
): ReturnType<typeof config> => {
    const settings = config();
    settings.sources.github.aliases = aliases;
    return settings;
};

const untrusted = { answers: { [ONE]: STRANGER } };
const failed = { answers: { [ONE]: READ_ERROR } };

describe("label triage: a GitHub task whose text is not trusted goes to the grill", () => {
    it("Stranger's unlabelled issue: grill-me by code, and only its scope is judged", async () => {
        const { result, writes, requested } = await triage({ github: [issue([])] }, untrusted);
        expect(requested).toEqual([[ONE, ["scope"]]]);
        expect(result.data.records.find((record) => record.group === "stage")).toEqual({
            source: "github",
            taskId: ONE,
            title: `Task ${ONE}`,
            group: "stage",
            labels: ["grill-me"],
            confidence: 1,
            reason: GRILL_REASON,
            tier: "code",
            status: "applied",
            detail: null,
        });
        expect(writes).toEqual([`github:addLabel:${ONE}:work`, `github:addLabel:${ONE}:grill-me`]);
    });

    it.each([
        ["description", { ...STRANGER, title: TRUSTED_TEXT.title }, "its author wrote it last"],
        ["title", { ...STRANGER, description: TRUSTED_TEXT.description }, "a bot renamed it last"],
    ])("only the %s not trusted: the reason names it alone", async (part, answer, reason) => {
        const { result } = await triage(
            { github: [issue(["personal"])] },
            { answers: { [ONE]: answer } },
        );
        expect(result.data.records.map((record) => [record.labels, record.reason])).toEqual([
            [["grill-me"], `the ${part} is not trusted: ${reason}`],
        ]);
    });

    it("a stranger's issue that someone else approved is triaged as any other", async () => {
        const { records } = await triage(
            { github: [issue(["personal", "AFK"])] },
            { answers: { [ONE]: { ...TRUSTED_TEXT, authorTrusted: false } } },
        );
        expect(records).toEqual([[ONE, "stage", ["proposal"], "applied"]]);
    });

    it("Autonomy already present: grill-me beside AFK, which stays, and no proposal", async () => {
        const { result, records, writes } = await triage(
            { github: [issue(["personal", "AFK"])] },
            untrusted,
        );
        expect(records).toEqual([[ONE, "stage", ["grill-me"], "applied"]]);
        expect(writes).toEqual([`github:addLabel:${ONE}:grill-me`]);
        expect(result.reasons[1]).toContain("0 missing autonomy, 1 missing stage");
    });

    it.each([
        ["AFK", { AFK: ["auto"] }],
        ["grill-me", { "grill-me": ["auto"] }],
        ["both AFK and HITL", { AFK: ["auto"], HITL: ["auto"] }],
    ])("Alias for %s: only grill-me, with nothing asked and no mark", async (_, aliases) => {
        const { result, records, writes } = await triage(
            { github: [issue(["personal", "auto"])] },
            { ...untrusted, settings: withAliases(aliases) },
        );
        expect(records).toEqual([[ONE, "stage", ["grill-me"], "applied"]]);
        expect(writes).toEqual([`github:addLabel:${ONE}:grill-me`]);
        expect(result.questions).toEqual([]);
    });

    it("two autonomy labels stay reported as a conflict, and the mark stays", async () => {
        const { result, records, writes } = await triage(
            { github: [issue(["personal", "AFK", "HITL", "triage-me"])] },
            untrusted,
        );
        expect(result.data.conflicts.map(({ group, labels }) => [group, labels])).toEqual([
            ["autonomy", ["AFK", "HITL"]],
        ]);
        expect(records).toEqual([[ONE, "stage", ["grill-me"], "applied"]]);
        expect(writes).toEqual([`github:addLabel:${ONE}:grill-me`]);
    });

    it.each([[["personal", "triage-me"]], [["personal", "AFK", "triage-me"]]])(
        "Marked task %j: grill-me, not listed for the human, and the mark is removed",
        async (labels) => {
            const { result, records, writes } = await triage(
                { github: [issue(labels)] },
                untrusted,
            );
            expect(records).toEqual([[ONE, "stage", ["grill-me"], "applied"]]);
            expect(result.questions).toEqual([]);
            expect(writes).toEqual([
                `github:addLabel:${ONE}:grill-me`,
                `github:removeLabel:${ONE}:triage-me`,
            ]);
        },
    );

    it("Marked task without --apply: both writes are proposed", async () => {
        const { result, records, writes } = await triage(
            { github: [issue(["personal", "triage-me"])] },
            { ...untrusted, apply: false },
        );
        expect(records).toEqual([[ONE, "stage", ["grill-me"], "proposed"]]);
        expect(result.data.unmarked.map((mark) => mark.status)).toEqual(["proposed"]);
        expect(writes).toEqual([]);
    });

    it("keeps the mark when the repository lacks grill-me", async () => {
        const { result, writes } = await triage(
            { github: [issue(["personal", "triage-me"])] },
            { ...untrusted, github: { createsLabels: true, labels: [] } },
        );
        expect(result.data.records[0]).toMatchObject({
            status: "proposed",
            detail: "grill-me is missing on github; run --bootstrap-labels",
        });
        expect(writes).toEqual([]);
    });

    it("a marked task without a scope is asked for its scope only", async () => {
        const { result, writes } = await triage({ github: [issue(["triage-me"])] }, untrusted);
        expect(result.questions?.map((question) => question.id)).toEqual([
            `label-triage:github:${ONE}:scope`,
        ]);
        expect(writes).toEqual([`github:addLabel:${ONE}:grill-me`]);
    });

    it("Scope without evidence: a doubt about it is asked and marks the task", async () => {
        const { result, writes } = await triage(
            { github: [issue([])] },
            { ...untrusted, judgement: judgeAll(0.5) },
        );
        expect(result.questions?.map((question) => question.id)).toEqual([
            `label-triage:github:${ONE}:scope`,
        ]);
        expect(writes).toEqual([
            `github:addLabel:${ONE}:grill-me`,
            `github:addLabel:${ONE}:triage-me`,
        ]);
    });

    it("its autonomy takes no place under the cap", async () => {
        const settings = config();
        settings.judgement.cap = 1;
        const { result, requested } = await triage(
            {
                github: [
                    issue(["personal"], { updatedAt: "2026-10-01T10:00:00Z" }),
                    issue(["personal"], { id: TWO }),
                ],
            },
            { ...untrusted, settings },
        );
        expect(requested).toEqual([[TWO, ["autonomy"]]]);
        expect(result.data.remainder).toBe(0);
    });
});

describe("label triage: whose writers are read", () => {
    it("Task already in a stage: one read per GitHub task with no stage label, and none elsewhere", async () => {
        const { reads, records } = await triage(
            {
                beads: [task("beads", "B-1", ["work", "AFK"])],
                github: [
                    issue(["personal", "AFK", "proposal"], { id: "owner/repo#3" }),
                    issue(["personal", "AFK", "proposal", "verify"], { id: "owner/repo#4" }),
                    issue(["personal", "AFK"]),
                    issue(["personal", "triage-me"], { id: TWO }),
                ],
                linear: [task("linear", "DOT-1", ["personal", "HITL"])],
            },
            {
                answers: Object.fromEntries(
                    ["B-1", "DOT-1", ONE, TWO, "owner/repo#3", "owner/repo#4"].map((id) => [
                        id,
                        STRANGER,
                    ]),
                ),
            },
        );
        expect(reads).toEqual([`textTrust:${ONE}`, `textTrust:${TWO}`]);
        expect(records).toEqual([
            ["B-1", "stage", ["proposal"], "applied"],
            [ONE, "stage", ["grill-me"], "applied"],
            [TWO, "stage", ["grill-me"], "applied"],
            ["DOT-1", "stage", ["proposal"], "applied"],
        ]);
    });
});

describe("label triage: a failed read of the writers leaves the task undecided", () => {
    it.each([
        ["AFK present", ["personal", "AFK"]],
        ["an alias for AFK", ["personal", "auto"]],
        ["no evidence", ["personal"]],
        ["a mark", ["personal", "triage-me"]],
        ["a mark and AFK", ["personal", "AFK", "triage-me"]],
    ])("with %s: no write, judgement or question, and the error once", async (_, labels) => {
        const { result, writes, requested, records } = await triage(
            { github: [issue(labels)] },
            { ...failed, settings: withAliases({ AFK: ["auto"] }) },
        );
        expect(result.outcome).toBe("advance");
        expect(result.data.notJudged).toEqual([
            { source: "github", taskId: ONE, reason: UNDECIDED },
        ]);
        expect(result.reasons).toContain("1 task not judged, 0 beyond the cap of 25");
        expect(records).toEqual([]);
        expect(requested).toEqual([]);
        expect(result.questions).toEqual([]);
        expect(writes).toEqual([]);
    });

    it("Read fails for one task: its scope is still decided and the others are triaged as usual", async () => {
        const { records, requested } = await triage(
            {
                beads: [task("beads", "B-1", ["work", "AFK"])],
                github: [issue(["AFK"]), issue(["personal", "HITL"], { id: TWO })],
            },
            failed,
        );
        expect(requested).toEqual([[ONE, ["scope"]]]);
        expect(records).toEqual([
            ["B-1", "stage", ["proposal"], "applied"],
            [TWO, "stage", ["proposal"], "applied"],
            [ONE, "scope", ["work"], "applied"],
        ]);
    });

    it("a scope judgement that fails too joins the same entry, so one task is counted", async () => {
        const { result } = await triage(
            { github: [issue([])] },
            {
                ...failed,
                judgement: fakeJudgement(() => ({ ok: false, error: "claude timed out" })),
            },
        );
        expect(result.data.notJudged).toEqual([
            { source: "github", taskId: ONE, reason: `${UNDECIDED}; claude timed out` },
        ]);
        expect(result.reasons).toContain("1 task not judged, 0 beyond the cap of 25");
    });

    it("two autonomy labels stay reported as a conflict", async () => {
        const { result, writes } = await triage(
            { github: [issue(["personal", "AFK", "HITL"])] },
            failed,
        );
        expect(result.data.conflicts.map((conflict) => conflict.group)).toEqual(["autonomy"]);
        expect(writes).toEqual([]);
    });
});
