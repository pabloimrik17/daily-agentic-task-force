import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listRecords, writeRecord } from "../attempts/state.ts";
import { fakeSessions, fakeWorkspace, record, resolverOf } from "../attempts/test-fixtures.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import type { RunContext } from "../runner.ts";
import {
    fakeChezmoi,
    holdPrerequisites,
    locatedReader,
    REPOSITORY,
    selectContext,
    type SelectWorkspace,
    selectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import { STAGES } from "../stages/registry.ts";
import { gitWithBranches } from "../workspace/branch-fixtures.ts";
import { missingBranch } from "../workspace/branch.ts";
import { branchFor } from "../workspace/infer.ts";
import { answerHostRequest } from "./answer.ts";
import { LAUNCH } from "./request-fixtures.ts";

const TASK = workTask("linear", "DOT-9", ["personal", "AFK", "verify"]);

let machine: SelectWorkspace;

beforeEach(() => {
    machine = selectWorkspace();
    holdPrerequisites();
    vi.spyOn(STAGES.get("verify")!, "prompt").mockReturnValue("the prompt");
});

afterEach(async () => {
    vi.restoreAllMocks();
    await machine.remove();
});

const succeed =
    <T>(value: T) =>
    () =>
        Promise.resolve({ ok: true as const, value });
const fail = (error: string) => () => Promise.resolve({ ok: false as const, error });

// A closed attempt this host made of DOT-9, on a branch its title does not derive.
async function earlier(
    stage: "proposal" | "implement",
    attempt: number,
    branch: string,
): Promise<void> {
    await writeRecord(
        machine.state,
        record({
            id: `linear:DOT-9:${stage}:${attempt}`,
            task: { ...LAUNCH.task, title: "A task" },
            stage,
            attempt,
            state: "completed",
            workspace: { ...record().workspace, branch },
        }),
    );
}

async function askForNextStage(git?: Exec) {
    const calls: string[] = [];
    const sessions = fakeSessions({
        calls,
        placement: succeed("Repo"),
        create: succeed({ id: "session-1", group: "Repo" }),
        start: succeed(undefined),
    });
    const workspace = fakeWorkspace({
        prepare: succeed({ path: join(machine.root, "wt"), created: true }),
    });
    const base = selectContext({
        calls,
        readers: [locatedReader("linear", [TASK], calls)],
        workspace: machine,
        trackers: trackers(calls, { linear: [TASK] }),
        chezmoi: fakeChezmoi({ machineType: "personal" }, calls),
        config: { ...config(), workspace: { root: machine.root } },
        args: { apply: true },
    });
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            sessions: () => resolverOf(sessions),
            workspace: () => workspace,
            ...(git === undefined ? {} : { git }),
            naming: fail("no model"),
            advice: fail("no model"),
        },
    };
    const answer = await answerHostRequest(JSON.stringify({ ...LAUNCH, stage: "verify" }), {
        ctx,
        now: () => ctx.now,
        copyDir: "/unused/copy",
        openspecIn: () => fail("unused"),
    });
    return { answer, prepared: workspace.calls };
}

async function branchOfTheNewRecord(): Promise<string[]> {
    const records = await listRecords(machine.state);
    return records.filter((made) => made.stage === "verify").map((made) => made.workspace.branch);
}

describe("Branch of the next stage, on the host the loop asks", () => {
    it("uses the branch of the task's latest record on that host", async () => {
        await earlier("proposal", 1, "feature/DOT-9-first-title");
        await earlier("implement", 2, "feature/DOT-9-latest-title");

        const { answer, prepared } = await askForNextStage();

        expect(answer).toMatchObject({ outcome: "launched" });
        expect(prepared).toEqual([
            `prepare ${join(machine.root, REPOSITORY)} feature/DOT-9-latest-title`,
        ]);
        expect(await branchOfTheNewRecord()).toEqual(["feature/DOT-9-latest-title"]);
    });

    it("Task launched on another host: the host reads the branch in its own repository, and launches on the one found", async () => {
        const read: string[] = [];
        const branches = gitWithBranches(() => ["feature/DOT-9-first-title"], fail("unused"));
        const git: Exec = (args, input) => {
            read.push(`${args[1]} ${args[2]}`);
            return branches(args, input);
        };

        const { answer, prepared } = await askForNextStage(git);

        const repository = join(machine.root, REPOSITORY);
        expect(answer).toMatchObject({ outcome: "launched" });
        const reads = ["fetch", "rev-parse", "for-each-ref"].map((name) => `${repository} ${name}`);
        expect(read.slice(0, 3)).toEqual(reads);
        expect(prepared).toEqual([`prepare ${repository} feature/DOT-9-first-title`]);
        expect(await branchOfTheNewRecord()).toEqual(["feature/DOT-9-first-title"]);
    });

    // For this answer the loop sets the task aside on the host; one that failed puts the host out.
    it("Refused on another host: it answers that the launch waits, with the reason", async () => {
        const { answer, prepared } = await askForNextStage(
            gitWithBranches(() => [], fail("unused")),
        );

        const refused = missingBranch(branchFor(TASK));
        expect(answer).toMatchObject({
            outcome: "waits",
            waited: "prerequisites",
            reason: refused.reason,
        });
        expect(prepared).toEqual([]);
        expect(await branchOfTheNewRecord()).toEqual([]);
    });
});
