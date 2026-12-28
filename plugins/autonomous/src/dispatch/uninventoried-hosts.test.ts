import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostState } from "../hosts/inventory.ts";
import { status, waiting } from "../hosts/request-fixtures.ts";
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
import { answeringHosts, dispatched, hostIn, hostOut, noneOf } from "./test-fixtures.ts";

const NOT_YET = "not in the inventory yet";
const NOT_LISTED = "no longer listed";

let workspace: SelectWorkspace;

beforeEach(() => {
    workspace = selectWorkspace();
    holdPrerequisites();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await workspace.remove();
});

const task = (scope: "personal" | "work") =>
    workTask("linear", "DOT-9", [scope, "AFK", "implement"], { project: REPOSITORY });

interface Known {
    inventory: HostState[] | null; // the last one of this process
    listed?: string[]; // in the configuration now
}

// `select` and then `dispatch` on a `personal` machine, with the hosts as the iteration asked them.
async function iteration(
    scope: "personal" | "work",
    { inventory, listed = ["studio", "laptop"] }: Known,
) {
    const settings = {
        ...config(),
        hosts: listed.map((label) => ({ label })),
    };
    const fake = answeringHosts((_label, launches) =>
        status({
            launches: noneOf(launches),
            tasks: [waiting({ kind: "clear" }, { stage: "implement" })],
        }),
    );
    const hosts = await askHosts(
        {
            contract: fake.contract,
            runner: null,
            inventory,
            marketplace: async () => Promise.resolve({ ok: true, value: "datf" }),
            version: "3.9.0",
        },
        { config: settings, defaulted: [] },
        { grills: undefined, parallel: undefined, interval: undefined },
        workspace.state,
    );
    const base = selectContext({
        workspace,
        calls: [],
        config: settings,
        readers: [fakeReader("linear", [task(scope)], [])],
        results: [await capacityOf()],
        args: { loop: true, apply: true },
    });
    const ctx: RunContext = hosts === undefined ? base : { ...base, hosts };
    const selected = await selectStep.run(ctx);
    const sent = await dispatchStep.run({ ...ctx, results: [...ctx.results, selected] });
    return {
        exclusion: selected.data.excluded.find(({ id }) => id === "DOT-9"),
        able: selected.data.hostEligibility?.able ?? [],
        sent: sent.data,
        text: dispatchStep.render(sent),
        asked: fake.requests.map(({ label }) => label),
    };
}

// Why the step passed over each host of that name.
const whyNot = ({ sent }: Awaited<ReturnType<typeof iteration>>, label: string) =>
    sent.others.flatMap(({ host, why }) =>
        host.kind === "host" && host.label === label ? [why] : [],
    );

// An attempt of the task ended there, so the host is the task's.
async function heldBy(host: string): Promise<void> {
    const { launch } = await dispatched(workspace.state, { host });
    await updatePointer(workspace.state, launch, { state: "completed", open: false });
}

describe("a host listed since the last inventory", () => {
    it("is named by the dispatch step with why it was not chosen", async () => {
        const found = await iteration("personal", { inventory: [hostIn("studio")] });
        expect(found.sent.host).toEqual(LOCAL);
        expect(whyNot(found, "laptop")).toEqual([expect.stringContaining(NOT_YET)]);
        expect(found.text).toMatch(new RegExp(`laptop.*${NOT_YET}`));
    });

    it("is among the reasons of a task that no host can take", async () => {
        const inventory = [hostOut("studio", "not logged in")];
        const { exclusion } = await iteration("work", { inventory });
        expect(exclusion?.reason).toBe("no-host");
        expect(exclusion?.detail).toContain("studio is out: not logged in");
        expect(exclusion?.detail).toMatch(new RegExp(`laptop.*${NOT_YET}`));
    });

    it("is not told as unlisted when it is the task's host", async () => {
        await heldBy("laptop");
        const { exclusion } = await iteration("personal", { inventory: [hostIn("studio")] });
        expect(exclusion).toMatchObject({ reason: "host-out", stuck: false });
        expect(exclusion?.detail).toMatch(new RegExp(`laptop.*${NOT_YET}`));
        expect(exclusion?.detail).not.toContain(NOT_LISTED);
    });

    it("can take no task and is not asked", async () => {
        const { able, asked } = await iteration("personal", { inventory: [hostIn("studio")] });
        expect(able).toEqual([LOCAL, { kind: "host", label: "studio" }]);
        expect(asked).toEqual(["studio"]);
    });

    it("is asked once, for the attempt it holds", async () => {
        const other = { source: "linear", id: "DOT-8", title: "Another" } as const;
        await dispatched(workspace.state, { host: "laptop", task: other, attempt: null });
        const { able, asked } = await iteration("personal", { inventory: [hostIn("studio")] });
        expect(asked).toEqual(["studio", "laptop"]);
        expect(able).not.toContainEqual({ kind: "host", label: "laptop" });
    });
});

describe("hosts listed before any inventory", () => {
    it("are named by the dispatch step, and the task stays on this machine", async () => {
        const found = await iteration("personal", { inventory: null });
        expect(found.sent.host).toEqual(LOCAL);
        expect(whyNot(found, "studio")).toEqual([expect.stringContaining(NOT_YET)]);
        expect(whyNot(found, "laptop")).toEqual([expect.stringContaining(NOT_YET)]);
        expect(found.asked).toEqual([]);
    });

    it("are not told as unlisted when one is the task's host", async () => {
        await heldBy("laptop");
        const { exclusion } = await iteration("personal", { inventory: null });
        expect(exclusion).toMatchObject({ reason: "host-out", stuck: false });
        expect(exclusion?.detail).toMatch(new RegExp(`laptop.*${NOT_YET}`));
        expect(exclusion?.detail).not.toContain(NOT_LISTED);
    });
});

describe("the hosts block and the inventory", () => {
    it("a task's host taken off the block is no longer listed", async () => {
        await heldBy("laptop");
        const inventory = [hostIn("studio"), hostIn("laptop")];
        const { exclusion } = await iteration("personal", { inventory, listed: ["studio"] });
        expect(exclusion).toMatchObject({
            reason: "host-out",
            detail: "laptop is out: no longer listed",
        });
    });

    it("match a label whatever its case", async () => {
        const { sent, able, text } = await iteration("personal", {
            inventory: [hostIn("studio")],
            listed: ["STUDIO"],
        });
        expect(able).toHaveLength(2);
        expect(sent.others).toHaveLength(1);
        expect(text).not.toContain(NOT_YET);
    });
});
