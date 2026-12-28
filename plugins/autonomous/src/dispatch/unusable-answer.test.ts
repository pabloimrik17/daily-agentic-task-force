import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostRunResult } from "../hosts/contract.ts";
import type { HostState } from "../hosts/inventory.ts";
import { failedAnswer } from "../hosts/request.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { selectStep } from "../select/step.ts";
import {
    fakeReader,
    holdPrerequisites,
    REPOSITORY,
    selectContext,
    selectWorkspace,
    workTask,
    type SelectWorkspace,
} from "../select/test-fixtures.ts";
import { askHosts } from "./iteration-hosts.ts";
import { capacityOf, LOCAL } from "./launch-fixtures.ts";
import { updatePointer } from "./pointers.ts";
import { dispatchStep } from "./step.ts";
import { answeringHosts, dispatched, hostIn, hostOut } from "./test-fixtures.ts";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const RUNNER = "/opt/autonomous/src/run.ts"; // as the inventory of the fixtures has it

const printed = (stdout: string): HostRunResult => ({ kind: "succeeded", stdout, stderr: "" });

const REFUSED = printed(JSON.stringify(failedAnswer("status", "an attempt record is not JSON")));
const BROKEN: HostRunResult = {
    kind: "failed",
    code: 1,
    stdout: "",
    stderr: `error: Cannot find module ${RUNNER}`,
};

// `select` and then `dispatch` on a `personal` machine, with `studio` answering `told`.
async function iteration(told: HostRunResult, inventory: HostState = hostIn("studio")) {
    const settings = { ...config(), hosts: [{ label: "studio" }] };
    const hosts = await askHosts(
        {
            contract: answeringHosts(() => told).contract,
            runner: null,
            inventory: [inventory],
            marketplace: async () => Promise.resolve({ ok: true, value: "datf" }),
            version: "3.9.0",
        },
        { config: settings, defaulted: [] },
        { grills: undefined, parallel: undefined, interval: undefined },
        workspace.state,
    );
    const labels = ["personal", "AFK", "implement"];
    const base = selectContext({
        workspace,
        calls: [],
        config: settings,
        readers: [
            fakeReader(
                "linear",
                [workTask("linear", "DOT-9", labels, { project: REPOSITORY })],
                [],
            ),
        ],
        results: [await capacityOf()],
        args: { loop: true, apply: true },
    });
    const ctx: RunContext = hosts === undefined ? base : { ...base, hosts };
    const selected = await selectStep.run(ctx);
    const sent = await dispatchStep.run({ ...ctx, results: [...ctx.results, selected] });
    return { exclusion: selected.data.excluded[0], sent: sent.data };
}

// What the task's exclusion says when its attempts are on `studio`.
async function excluding(told: HostRunResult, inventory?: HostState): Promise<string> {
    const { launch } = await dispatched(workspace.state);
    await updatePointer(workspace.state, launch, { state: "completed", open: false });
    const { exclusion } = await iteration(told, inventory);
    expect(exclusion).toMatchObject({ reason: "host-out", stuck: false });
    return exclusion?.detail ?? "";
}

// What the dispatch step says of `studio` for a task that stays on this machine.
async function passingOver(told: HostRunResult, inventory?: HostState): Promise<string> {
    const { sent } = await iteration(told, inventory);
    expect(sent.host).toEqual(LOCAL);
    expect(sent.others).toHaveLength(1);
    return sent.others[0]?.why ?? "";
}

describe.each([
    ["the exclusion of a task of that host", excluding],
    ["the dispatch step", passingOver],
])("%s", (_where, saying) => {
    it.each([
        ["answered that it failed", REFUSED, "an attempt record is not JSON"],
        ["answered nothing the loop can use", printed("not an answer"), "its answer"],
        ["has a runner that failed", BROKEN, "the runner failed with exit code 1"],
    ])("says why a host that %s cannot be read", async (_what, told, cause) => {
        const text = await saying(told);
        expect(text).toContain("studio");
        expect(text).toContain("cannot be read");
        expect(text).toContain(cause);
        expect(text).not.toContain("unreachable");
        expect(text).not.toContain(RUNNER);
        expect(text).not.toContain("person@example.com");
    });

    it("says the same of a host that was out for its quota", async () => {
        const text = await saying(REFUSED, hostOut("studio", "no quota"));
        expect(text).toContain("cannot be read");
        expect(text).toContain("an attempt record is not JSON");
        expect(text).not.toContain("unreachable");
    });

    it.each<[string, HostRunResult]>([
        ["has no connection", { kind: "unreachable", reason: "studio: no Rex server" }],
        ["did not answer in time", { kind: "timed-out", reason: "studio: status timed out" }],
    ])("calls a host that %s unreachable", async (_what, told) => {
        const text = await saying(told);
        expect(text).toContain("studio is out: unreachable");
        expect(text).not.toContain("cannot be read");
    });
});
