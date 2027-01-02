import { describe, expect, it } from "vitest";

import type { Scope } from "../config.ts";
import type { StepOutcome } from "../runner.ts";
import { workTask } from "../select/test-fixtures.ts";
import type { WorkTask } from "../select/types.ts";
import { eligibleHosts, iterationScopes, refusalText } from "./eligible.ts";

type Entry = Parameters<typeof eligibleHosts>[3][number];
type Held = Parameters<typeof eligibleHosts>[2];
type Out = Extract<Entry["inventory"], { state: "out" }>["reason"];

interface Change {
    scope?: Scope;
    quota?: StepOutcome;
    repositories?: string[];
    out?: Out;
    status?: Entry["status"];
    waits?: Entry["waits"];
    beads?: string;
}

const LOCAL = { kind: "local" } as const;
const STUDIO = { kind: "host", label: "studio" } as const;
const LAPTOP = { kind: "host", label: "laptop" } as const;

function answer({ scope = "personal", quota = "advance", repositories = ["app"] }: Change) {
    return {
        scope: { ok: true as const, scope },
        quota: { outcome: quota, reason: "" },
        repositories: { ok: true as const, names: repositories },
    };
}

function entry(host: Entry["host"], change: Change): Entry {
    const { out, status, waits = [], beads: noBeads = null } = change;
    return {
        host,
        inventory: out === undefined ? { state: "in" } : { state: "out", reason: out },
        status: status === undefined ? answer(change) : status,
        waits,
        beads: noBeads,
    };
}

const local = (change: Change = {}) => entry(LOCAL, { repositories: ["workspace/app"], ...change });
const studio = (change: Change = {}) => entry(STUDIO, change);
const laptop = (change: Change = {}) => entry(LAPTOP, change);

const linear = (labels: string[] = ["personal", "implement"]) =>
    workTask("linear", "DOT-9", labels, { project: "app" });
const beads = workTask("beads", "X-12", ["personal", "implement", "app"]);

const wait = (id: string, stage: "proposal" | "implement") => ({
    task: { source: "linear" as const, id },
    stage,
    reason: "no proposal",
});

const differing = (stage: "proposal" | "implement"): Entry["waits"][number] => ({
    task: { source: "beads", id: "X-12" },
    stage,
    reason: "beads:X-12 is not an open task",
    differs: true,
});

interface Case {
    name: string;
    task?: WorkTask;
    held?: Held;
    hosts: Entry[];
    able: string[];
    refused: string[];
}

const name = (host: Entry["host"]) => (host.kind === "local" ? "local" : host.label);

function told({ host, out, reason, detail }: ReturnType<typeof eligibleHosts>["refused"][number]) {
    const tail = detail === null ? "" : ` (${detail})`;
    return `${name(host)}: ${out ? "out, " : ""}${reason}${tail}`;
}

const NO_SIGNAL = "no repository under the workspace root matches linear signals [app]";

const CASES: Case[] = [
    {
        name: "Personal task on a work host",
        hosts: [local({ quota: "wait" }), studio({ scope: "work" })],
        able: ["studio"],
        refused: ["local: out, no quota"],
    },
    {
        name: "Work task on a personal loop machine",
        task: linear(["work", "implement"]),
        hosts: [local(), studio({ scope: "work" })],
        able: ["studio"],
        refused: ["local: scope (personal)"],
    },
    {
        name: "Repository only on the other host",
        hosts: [local({ repositories: [] }), studio()],
        able: ["studio"],
        refused: [`local: repository (${NO_SIGNAL})`],
    },
    {
        name: "Beads task",
        task: beads,
        hosts: [local(), studio()],
        able: ["local", "studio"],
        refused: [],
    },
    {
        name: "Beads not in step on the host",
        task: beads,
        hosts: [local(), studio({ beads: "the pull failed" })],
        able: ["local"],
        refused: ["studio: Beads (the pull failed)"],
    },
    {
        name: "Other sources: a Linear task goes to a host whose Beads is not in step",
        hosts: [studio({ beads: "the pull failed" })],
        able: ["studio"],
        refused: [],
    },
    {
        name: "this machine is never refused for Beads",
        task: beads,
        hosts: [local({ beads: "the pull failed" })],
        able: ["local"],
        refused: [],
    },
    {
        name: "a Beads task is checked for its repository, its scope and its host first",
        task: beads,
        hosts: [
            studio({ beads: "the pull failed", repositories: [] }),
            laptop({ beads: "the pull failed" }),
        ],
        held: STUDIO,
        able: [],
        refused: [
            "studio: repository (no repository under the workspace root matches beads signals [app])",
            "laptop: not the task's host (studio)",
        ],
    },
    {
        name: "a host that reads the Beads task differently is refused for Beads, at that stage",
        task: beads,
        hosts: [
            studio({ waits: [differing("implement")] }),
            laptop({ waits: [differing("proposal")] }),
        ],
        able: ["laptop"],
        refused: ["studio: Beads (beads:X-12 is not an open task)"],
    },
    {
        name: "Both can take a task with no host, in the order given",
        hosts: [local(), studio(), laptop()],
        able: ["local", "studio", "laptop"],
        refused: [],
    },
    {
        name: "Host unreachable",
        held: STUDIO,
        hosts: [local(), studio({ status: null })],
        able: [],
        refused: ["local: not the task's host (studio)", "studio: out, unreachable"],
    },
    {
        name: "Host back",
        held: STUDIO,
        hosts: [local(), studio()],
        able: ["studio"],
        refused: ["local: not the task's host (studio)"],
    },
    {
        name: "a task whose host is the loop's machine stays there",
        held: LOCAL,
        hosts: [local(), studio()],
        able: ["local"],
        refused: ["studio: not the task's host (this machine)"],
    },
    {
        name: "a task's host is matched ignoring case",
        held: { kind: "host", label: "Studio" },
        hosts: [studio()],
        able: ["studio"],
        refused: [],
    },
    {
        name: "No work host",
        task: linear(["work", "implement"]),
        hosts: [local(), studio({ out: "not logged in", status: null })],
        able: [],
        refused: ["local: scope (personal)", "studio: out, not logged in"],
    },
    {
        name: "a host out after a failed launch is out, whatever it answers",
        hosts: [studio({ out: "launch failed" })],
        able: [],
        refused: ["studio: out, launch failed"],
    },
    {
        name: "Quota back between inventories",
        hosts: [studio({ out: "no quota" })],
        able: ["studio"],
        refused: [],
    },
    {
        name: "a host left out for its quota stays out while its answer does not advance",
        hosts: [studio({ out: "no quota", quota: "not-evaluable" })],
        able: [],
        refused: ["studio: out, no quota"],
    },
    {
        name: "Quota spent between inventories",
        hosts: [studio({ quota: "wait" })],
        able: [],
        refused: ["studio: out, no quota"],
    },
    {
        name: "Host taken off the list with an open attempt",
        held: STUDIO,
        hosts: [local()],
        able: [],
        refused: ["local: not the task's host (studio)", "studio: out, no longer listed"],
    },
    {
        name: "a host that reads no scope takes nothing",
        hosts: [studio({ status: { ...answer({}), scope: { ok: false, reason: "no chezmoi" } } })],
        able: [],
        refused: ["studio: out, scope unreadable (no chezmoi)"],
    },
    {
        name: "a host whose workspace root cannot be read has no repository",
        hosts: [
            studio({ status: { ...answer({}), repositories: { ok: false, reason: "no root" } } }),
        ],
        able: [],
        refused: ["studio: repository (no root)"],
    },
    {
        name: "a host without the repository says so before its scope",
        task: linear(["work", "implement"]),
        hosts: [local({ repositories: [] })],
        able: [],
        refused: [`local: repository (${NO_SIGNAL})`],
    },
    {
        name: "several matching repositories are not one",
        hosts: [studio({ repositories: ["app", "App"] })],
        able: [],
        refused: ["studio: repository (several repositories match: app (app), App (app))"],
    },
    {
        name: "Prerequisite missing on one host",
        hosts: [local(), studio({ waits: [wait("DOT-9", "implement")] })],
        able: ["local"],
        refused: ["studio: prerequisites (no proposal)"],
    },
    {
        name: "Prerequisite missing on the task's host",
        held: STUDIO,
        hosts: [local(), studio({ waits: [wait("DOT-9", "implement")] })],
        able: [],
        refused: ["local: not the task's host (studio)", "studio: prerequisites (no proposal)"],
    },
    {
        name: "a wait for another task or stage does not count",
        hosts: [studio({ waits: [wait("DOT-1", "implement"), wait("DOT-9", "proposal")] })],
        able: ["studio"],
        refused: [],
    },
    {
        name: "a host that is out says so before anything about the task",
        task: beads,
        held: STUDIO,
        hosts: [studio({ status: null, repositories: [] })],
        able: [],
        refused: ["studio: out, unreachable"],
    },
];

describe("eligibleHosts", () => {
    it.each(CASES)("$name", ({ task = linear(), held = null, hosts, able, refused }) => {
        const found = eligibleHosts(task, "implement", held, hosts);

        expect(found.able.map(name)).toEqual(able);
        expect(found.refused.map(told)).toEqual(refused);
    });
});

describe("The cause of a host that is out", () => {
    const failed = (reason: Out, detail: string) => ({
        ...studio(),
        inventory: { state: "out" as const, reason, detail },
    });
    const spent = { ...answer({}), quota: { outcome: "wait" as const, reason: "weekly spent" } };

    it.each<[string, Entry, string]>([
        [
            "a launch that failed",
            failed("launch failed", "the worktree could not be created"),
            "studio is out: launch failed: the worktree could not be created",
        ],
        [
            "a cause that names the host already",
            failed("launch failed", "studio: no answer within 10 minutes"),
            "studio is out: launch failed: no answer within 10 minutes",
        ],
        ["no cause", failed("not logged in", ""), "studio is out: not logged in"],
        [
            "the quota it answered now, not the inventory's",
            { ...failed("no quota", "session spent"), status: spent },
            "studio is out: no quota: weekly spent",
        ],
    ])("%s", (_name, host, text) => {
        const { refused } = eligibleHosts(linear(), "implement", null, [host]);
        expect(refused.map(refusalText)).toEqual([text]);
    });
});

describe("iterationScopes", () => {
    it.each<[string, Scope, Entry[], Scope[]]>([
        [
            "Personal loop machine with a work host",
            "personal",
            [studio({ scope: "work" })],
            ["personal", "work"],
        ],
        ["a work loop machine takes its own scope first", "work", [studio()], ["work", "personal"]],
        ["no work host leaves a personal machine its own", "personal", [studio()], ["personal"]],
        [
            "a work host that is out adds nothing",
            "personal",
            [studio({ scope: "work", out: "not logged in" })],
            ["personal"],
        ],
        [
            "a work host that did not answer adds nothing",
            "personal",
            [studio({ status: null })],
            ["personal"],
        ],
        [
            "a work host whose quota is spent in this iteration is still in",
            "personal",
            [studio({ scope: "work", quota: "wait" })],
            ["personal", "work"],
        ],
    ])("%s", (_name, machine, hosts, scopes) => {
        expect(iterationScopes(machine, [local({ scope: machine }), ...hosts])).toEqual(scopes);
    });
});
