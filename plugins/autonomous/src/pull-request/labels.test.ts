import { afterEach, describe, expect, it, vi } from "vitest";

import type { Exec } from "../exec.ts";
import { COLOURS, LABELS, type ContractLabel } from "../label-contract/contract.ts";
import type { Result } from "../result.ts";
import { gitHubPullRequests } from "./github.ts";
import { updateBranchLabels, updateLabels, wantedLabels } from "./labels.ts";
import type { PullRequest, PullRequests } from "./port.ts";

const BRANCH = "feature/x";
const FOUND: PullRequest = { number: 7, url: "https://github.com/o/r/pull/7", title: "T" };
const HUMAN = { HITL: ["human"] };
const NOTHING = { labels: [], warnings: [] };

const wanted = (labels: readonly string[], isBug = false): ContractLabel[] =>
    wantedLabels({ labels, bug: isBug }, undefined);

afterEach(() => {
    vi.useRealTimers();
});

type LabelMethod =
    | "find"
    | "pullRequestLabels"
    | "repositoryLabels"
    | "createLabel"
    | "changeLabels";

interface Script {
    carries?: string[]; // the pull request's labels
    repository?: string[];
    found?: PullRequest | null;
    failures?: Partial<Record<LabelMethod, string>>;
    // Replaces the answer of a method: one that throws, or never settles.
    instead?: Partial<Record<LabelMethod, () => Promise<never>>>;
}

interface FakeRepository {
    port: Pick<PullRequests, LabelMethod>;
    calls: string[];
    carries: () => string[];
    repository: Set<string>;
}

// A repository with one pull request, which keeps what the commands change.
const fakeRepository = (script: Script = {}): FakeRepository => {
    const calls: string[] = [];
    const carries = new Set(script.carries);
    const repository = new Set(script.repository ?? LABELS);
    const act = async <T>(
        method: LabelMethod,
        args: unknown[],
        work: () => T,
    ): Promise<Result<T>> => {
        calls.push([method, ...args.map((arg) => JSON.stringify(arg))].join(" "));
        const error = script.failures?.[method];
        return (
            script.instead?.[method]?.() ??
            Promise.resolve(
                error === undefined ? { ok: true, value: work() } : { ok: false, error },
            )
        );
    };
    const port: Pick<PullRequests, LabelMethod> = {
        find: async (branch) =>
            act("find", [branch], () => (script.found === undefined ? FOUND : script.found)),
        pullRequestLabels: async (number) => act("pullRequestLabels", [number], () => [...carries]),
        repositoryLabels: async () => act("repositoryLabels", [], () => [...repository]),
        createLabel: async (name, colour) =>
            act("createLabel", [name, colour], () => {
                repository.add(name);
            }),
        changeLabels: async (number, change) =>
            act("changeLabels", [number, change], () => {
                for (const name of change.add) {
                    carries.add(name);
                }
                for (const name of change.remove) {
                    carries.delete(name);
                }
            }),
    };
    return { port, calls, carries: () => [...carries].toSorted(), repository };
};

// Settles as `answer` does, too late for one of two such commands to fit in the limit.
const slowly = async <T>(answer: Promise<T>): Promise<T> => {
    await new Promise((resolve) => {
        setTimeout(resolve, 40_000);
    });
    return answer;
};

const thrown = (): never => {
    throw new Error("boom");
};

const never = async (): Promise<never> => new Promise<never>(() => undefined);

describe("labels: what a pull request should show", () => {
    it("Exactly one of a group: that label", () => {
        expect(wanted(["AFK", "implement"])).toEqual(["AFK", "implement", "by-autonomous"]);
    });

    it("Several of a group: none of it, and an alias does not settle them", () => {
        const task = { labels: ["AFK", "HITL", "human", "proposal", "implement"], bug: false };
        expect(wantedLabels(task, HUMAN)).toEqual(["by-autonomous"]);
    });

    it("No stage: none, and an alias of a stage does not count", () => {
        const task = { labels: ["AFK", "Grill Me"], bug: false };
        expect(wantedLabels(task, { "grill-me": ["Grill Me"] })).toEqual(["AFK", "by-autonomous"]);
    });

    it("Alias of a tracker: the contract label, never the alias, in grill-me too", () => {
        const task = { labels: ["human", "grill-me"], bug: false };
        expect(wantedLabels(task, HUMAN)).toEqual(["HITL", "grill-me", "by-autonomous"]);
    });

    it("No autonomy, and aliases of both: none", () => {
        const task = { labels: ["human", "auto", "proposal"], bug: false };
        expect(wantedLabels(task, { ...HUMAN, AFK: ["auto"] })).toEqual([
            "proposal",
            "by-autonomous",
        ]);
    });

    it("an autonomy label wins over an alias of the other", () => {
        const task = { labels: ["AFK", "human", "verify"], bug: false };
        expect(wantedLabels(task, HUMAN)).toEqual(["AFK", "verify", "by-autonomous"]);
    });

    it("Autonomy not decided: the stage and by-autonomous, no autonomy", () => {
        const task = { labels: ["personal", "grill-me"], bug: false };
        expect(wantedLabels(task, HUMAN)).toEqual(["grill-me", "by-autonomous"]);
    });

    it("a bug task shows bug, whatever its labels say", () => {
        expect(wanted(["AFK", "verify"], true)).toEqual(["AFK", "verify", "by-autonomous", "bug"]);
        expect(wanted(["AFK", "verify", "bug"])).toEqual(["AFK", "verify", "by-autonomous"]);
    });

    it("the task after a merge shows no stage", () => {
        expect(wanted(["personal", "AFK", "by-autonomous"], true)).toEqual([
            "AFK",
            "by-autonomous",
            "bug",
        ]);
    });

    it("no other contract label is wanted", () => {
        expect(wanted(["work", "personal", "taken", "triage-me", "no-loop"])).toEqual([
            "by-autonomous",
        ]);
    });
});

describe("labels: The pull request labels", () => {
    it("Task that is not a bug: its three labels, and none of personal, taken and bug", async () => {
        const { port, carries } = fakeRepository();
        const labels = wanted(["personal", "AFK", "implement", "taken", "by-autonomous"]);
        expect(await updateLabels(port, 7, labels)).toEqual({
            labels: ["AFK", "implement", "by-autonomous"],
            warnings: [],
        });
        expect(carries()).toEqual(["AFK", "by-autonomous", "implement"]);
    });

    it("Changed by hand on the pull request: the task's labels come back", async () => {
        const { port, calls, carries } = fakeRepository({ carries: ["HITL", "by-autonomous"] });
        const { labels } = await updateLabels(port, 7, wanted(["AFK", "implement"]));
        expect(labels).toEqual(["AFK", "implement", "by-autonomous"]);
        expect(carries()).toEqual(["AFK", "by-autonomous", "implement"]);
        expect(calls.at(-1)).toBe('changeLabels 7 {"add":["AFK","implement"],"remove":["HITL"]}');
    });

    it("Labels of others: they stay, and are not among the labels returned", async () => {
        const { port, carries } = fakeRepository({ carries: ["dependencies", "work", "verify"] });
        const { labels } = await updateLabels(port, 7, wanted(["AFK", "implement"]));
        expect(labels).toEqual(["AFK", "implement", "by-autonomous"]);
        expect(carries()).toEqual(["AFK", "by-autonomous", "dependencies", "implement", "work"]);
    });

    it("Already in line: only the first read runs", async () => {
        const { port, calls } = fakeRepository({ carries: ["by-autonomous", "verify", "AFK"] });
        expect(await updateLabels(port, 7, wanted(["AFK", "verify"]))).toEqual({
            labels: ["AFK", "verify", "by-autonomous"],
            warnings: [],
        });
        expect(calls).toEqual(["pullRequestLabels 7"]);
    });

    it("the repository's labels are not listed when there is only something to remove", async () => {
        const { port, calls } = fakeRepository({
            carries: ["AFK", "by-autonomous", "ready-to-merge"],
        });
        const { labels } = await updateLabels(port, 7, wanted(["AFK"]));
        expect(labels).toEqual(["AFK", "by-autonomous"]);
        expect(calls).toEqual([
            "pullRequestLabels 7",
            'changeLabels 7 {"add":[],"remove":["ready-to-merge"]}',
        ]);
    });
});

describe("labels: Bug follows the task on the pull request", () => {
    it("Task becomes a bug task: bug is added", async () => {
        const { port, carries } = fakeRepository({ carries: ["AFK", "verify", "by-autonomous"] });
        await updateLabels(port, 7, wanted(["AFK", "verify"], true));
        expect(carries()).toEqual(["AFK", "bug", "by-autonomous", "verify"]);
    });

    it("Task stops being a bug task: bug is removed", async () => {
        const { port, carries } = fakeRepository({
            carries: ["AFK", "verify", "by-autonomous", "bug"],
        });
        await updateLabels(port, 7, wanted(["AFK", "verify"]));
        expect(carries()).toEqual(["AFK", "by-autonomous", "verify"]);
    });
});

describe("labels: Labels are created on demand", () => {
    it("Missing label: it alone is created, with the contract's colour, and then added", async () => {
        const { port, calls, carries } = fakeRepository({
            carries: ["AFK", "implement", "by-autonomous"],
            repository: ["AFK", "implement", "by-autonomous"],
        });
        const { labels, warnings } = await updateLabels(port, 7, wanted(["AFK", "verify"]));
        expect(calls).toEqual([
            "pullRequestLabels 7",
            "repositoryLabels",
            'createLabel "verify" "#d6409f"',
            'changeLabels 7 {"add":["verify"],"remove":["implement"]}',
        ]);
        expect(labels).toEqual(["AFK", "verify", "by-autonomous"]);
        expect(warnings).toEqual([]);
        expect(carries()).toEqual(["AFK", "by-autonomous", "verify"]);
    });

    it("Repository outside the configuration: a repository with no label gets those it needs", async () => {
        const { port, repository, carries } = fakeRepository({ repository: [] });
        const labels = wanted(["personal", "HITL", "proposal"], true);
        expect(await updateLabels(port, 7, labels)).toEqual({ labels, warnings: [] });
        expect([...repository]).toEqual(labels);
        expect(carries()).toEqual(labels.toSorted());
    });

    it("Another colour: a label the repository has is added and never created", async () => {
        const { port, calls } = fakeRepository({
            carries: ["AFK", "verify", "by-autonomous"],
            repository: ["bug"],
        });
        await updateLabels(port, 7, wanted(["AFK", "verify"], true));
        expect(calls).toEqual([
            "pullRequestLabels 7",
            "repositoryLabels",
            'changeLabels 7 {"add":["bug"],"remove":[]}',
        ]);
    });

    it("Another letter case: the repository's spelling is added, and the next update changes nothing", async () => {
        const { port, calls, carries } = fakeRepository({
            carries: ["verify", "by-autonomous"],
            repository: ["afk", "verify", "by-autonomous"],
        });
        const labels = wanted(["AFK", "verify"]);
        expect(await updateLabels(port, 7, labels)).toEqual({ labels, warnings: [] });
        expect(carries()).toEqual(["afk", "by-autonomous", "verify"]);
        expect(calls.some((call) => call.startsWith("createLabel"))).toBe(false);
        calls.length = 0;
        expect(await updateLabels(port, 7, labels)).toEqual({ labels, warnings: [] });
        expect(calls).toEqual(["pullRequestLabels 7"]);
    });

    it("a label in another letter case is removed by the pull request's own spelling", async () => {
        const { port, carries } = fakeRepository({
            carries: ["AFK", "Proposal", "verify", "by-autonomous"],
        });
        const { labels } = await updateLabels(port, 7, wanted(["AFK", "verify"]));
        expect(labels).toEqual(["AFK", "verify", "by-autonomous"]);
        expect(carries()).toEqual(["AFK", "by-autonomous", "verify"]);
    });
});

describe("labels: One label that fails does not hold back the others", () => {
    it("Label that cannot be created: the old stage goes, the others stay, and a warning names it", async () => {
        const { port, carries } = fakeRepository({
            carries: ["AFK", "implement", "by-autonomous"],
            repository: ["AFK", "implement", "by-autonomous", "bug"],
            failures: { createLabel: "gh label create verify: HTTP 403" },
        });
        expect(await updateLabels(port, 7, wanted(["AFK", "verify"], true))).toEqual({
            labels: ["AFK", "by-autonomous", "bug"],
            warnings: [
                "warning: pull request labels: creating verify for #7: gh label create verify: HTTP 403",
            ],
        });
        expect(carries()).toEqual(["AFK", "bug", "by-autonomous"]);
    });

    it("the repository's labels cannot be listed: what no longer holds is removed all the same", async () => {
        const { port, calls, carries } = fakeRepository({
            carries: ["AFK", "implement", "by-autonomous"],
            failures: { repositoryLabels: "gh label list: HTTP 502" },
        });
        expect(await updateLabels(port, 7, wanted(["AFK", "verify"]))).toEqual({
            labels: ["AFK", "by-autonomous"],
            warnings: [
                "warning: pull request labels: listing the repository's labels for #7: gh label list: HTTP 502",
            ],
        });
        expect(carries()).toEqual(["AFK", "by-autonomous"]);
        expect(calls.some((call) => call.startsWith("createLabel"))).toBe(false);
    });

    it("nothing is changed when the only addition failed and nothing is to be removed", async () => {
        const { port, calls } = fakeRepository({
            carries: ["AFK", "by-autonomous"],
            repository: [],
            failures: { createLabel: "HTTP 403" },
        });
        const { labels } = await updateLabels(port, 7, wanted(["AFK", "verify"]));
        expect(labels).toEqual(["AFK", "by-autonomous"]);
        expect(calls.at(-1)).toBe(`createLabel "verify" "${COLOURS.verify}"`);
    });

    it("a create that throws holds back only its label", async () => {
        const { port, carries } = fakeRepository({
            carries: ["AFK", "implement", "by-autonomous"],
            repository: [],
            instead: { createLabel: thrown },
        });
        const { warnings } = await updateLabels(port, 7, wanted(["AFK", "verify"]));
        expect(warnings).toEqual(["warning: pull request labels: creating verify for #7: boom"]);
        expect(carries()).toEqual(["AFK", "by-autonomous"]);
    });
});

describe("labels: A label failure is only a warning", () => {
    it("the labels cannot be read: no label is returned and nothing is written", async () => {
        const { port, calls } = fakeRepository({
            carries: ["AFK"],
            failures: { pullRequestLabels: "gh pr view 7: HTTP 502" },
        });
        expect(await updateLabels(port, 7, wanted(["AFK", "verify"]))).toEqual({
            labels: [],
            warnings: [
                "warning: pull request labels: reading the labels of #7: gh pr view 7: HTTP 502",
            ],
        });
        expect(calls).toEqual(["pullRequestLabels 7"]);
    });

    it("the change fails whole: the labels are read again, and are those it had", async () => {
        const { port, calls } = fakeRepository({
            carries: ["AFK", "Implement", "dependencies"],
            failures: { changeLabels: "gh pr edit 7: HTTP 502" },
        });
        expect(await updateLabels(port, 7, wanted(["AFK", "verify"]))).toEqual({
            labels: ["AFK", "implement"],
            warnings: [
                "warning: pull request labels: changing the labels of #7: gh pr edit 7: HTTP 502",
            ],
        });
        expect(calls.at(-1)).toBe("pullRequestLabels 7");
    });

    it("the change is half made: the labels are those the pull request ends with", async () => {
        const { port, carries } = fakeRepository({
            carries: ["AFK", "implement", "by-autonomous"],
        });
        const { changeLabels } = port;
        const half: typeof port = {
            ...port,
            changeLabels: async (number, { add }) => {
                await changeLabels(number, { add, remove: [] });
                return { ok: false, error: "gh pr edit 7: HTTP 502" };
            },
        };
        expect(await updateLabels(half, 7, wanted(["AFK", "verify"]))).toEqual({
            labels: ["AFK", "implement", "verify", "by-autonomous"],
            warnings: [
                "warning: pull request labels: changing the labels of #7: gh pr edit 7: HTTP 502",
            ],
        });
        expect(carries()).toEqual(["AFK", "by-autonomous", "implement", "verify"]);
    });

    it("the change and the read after it fail: no label is returned, with both warnings", async () => {
        const { port, calls } = fakeRepository({
            carries: ["AFK", "implement"],
            failures: { changeLabels: "gh pr edit 7: HTTP 502" },
        });
        const { pullRequestLabels } = port;
        const failing: typeof port = {
            ...port,
            pullRequestLabels: async (number) => {
                const read = await pullRequestLabels(number);
                return calls.length === 1 ? read : { ok: false, error: "gh pr view 7: HTTP 502" };
            },
        };
        expect(await updateLabels(failing, 7, wanted(["AFK", "verify"]))).toEqual({
            labels: [],
            warnings: [
                "warning: pull request labels: changing the labels of #7: gh pr edit 7: HTTP 502",
                "warning: pull request labels: reading the labels of #7 after the failed change: gh pr view 7: HTTP 502",
            ],
        });
    });

    it("a failed lookup is one warning and no label command", async () => {
        const { port, calls } = fakeRepository({ failures: { find: "gh pr list: HTTP 502" } });
        expect(await updateBranchLabels(port, BRANCH, wanted(["AFK"]))).toEqual({
            labels: [],
            warnings: [
                "warning: pull request labels: finding the pull request of feature/x: gh pr list: HTTP 502",
            ],
        });
        expect(calls).toEqual([`find "${BRANCH}"`]);
    });

    it("a thrown error is one warning and no rejection", async () => {
        const lookup = fakeRepository({ instead: { find: thrown } });
        expect(await updateBranchLabels(lookup.port, BRANCH, wanted(["AFK"]))).toEqual({
            labels: [],
            warnings: ["warning: pull request labels: finding the pull request of feature/x: boom"],
        });
        const read = fakeRepository({ instead: { pullRequestLabels: thrown } });
        expect(await updateLabels(read.port, 7, wanted(["AFK"]))).toEqual({
            labels: [],
            warnings: ["warning: pull request labels: reading the labels of #7: boom"],
        });
    });
});

describe("labels: the limit of one update", () => {
    it("an operation that never ends is one warning, and leaves no timer", async () => {
        vi.useFakeTimers();
        const { port } = fakeRepository({ instead: { pullRequestLabels: never } });
        const update = updateLabels(port, 7, wanted(["AFK"]));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(await update).toEqual({
            labels: [],
            warnings: [
                "warning: pull request labels: reading the labels of #7: the update timed out after 60 s",
            ],
        });
        expect(vi.getTimerCount()).toBe(0);
    });

    it("the limit can be given, and an update within it leaves no timer", async () => {
        vi.useFakeTimers();
        const stuck = fakeRepository({ instead: { find: never } });
        const update = updateBranchLabels(stuck.port, BRANCH, wanted(["AFK"]), 2000);
        await vi.advanceTimersByTimeAsync(2000);
        const { warnings } = await update;
        expect(warnings).toEqual([
            "warning: pull request labels: finding the pull request of feature/x: the update timed out after 2 s",
        ]);
        await updateBranchLabels(fakeRepository().port, BRANCH, wanted(["AFK"]));
        expect(vi.getTimerCount()).toBe(0);
    });

    it("the lookup and the update share one limit, and no command starts after it", async () => {
        vi.useFakeTimers();
        const { port, calls } = fakeRepository();
        const { find, pullRequestLabels } = port;
        const slow: typeof port = {
            ...port,
            find: async (branch) => slowly(find(branch)),
            pullRequestLabels: async (number) => slowly(pullRequestLabels(number)),
        };
        const update = updateBranchLabels(slow, BRANCH, wanted(["AFK"]));
        await vi.advanceTimersByTimeAsync(60_000);
        const given = await update;
        expect(given).toEqual({
            labels: [],
            warnings: [
                "warning: pull request labels: reading the labels of #7: the update timed out after 60 s",
            ],
        });
        await vi.runAllTimersAsync();
        expect(calls).toEqual([`find "${BRANCH}"`, "pullRequestLabels 7"]);
        expect(given.warnings).toHaveLength(1);
    });

    it("a warning from before the limit is kept beside that of the limit", async () => {
        vi.useFakeTimers();
        const { port } = fakeRepository({
            repository: ["AFK"],
            failures: { createLabel: "HTTP 403" },
            instead: { changeLabels: never },
        });
        const update = updateLabels(port, 7, ["AFK", "bug"]);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(await update).toEqual({
            labels: [],
            warnings: [
                "warning: pull request labels: creating bug for #7: HTTP 403",
                "warning: pull request labels: changing the labels of #7: the update timed out after 60 s",
            ],
        });
    });
});

describe("labels: Task without an open pull request", () => {
    it("no open pull request: no label command and no warning", async () => {
        const { port, calls } = fakeRepository({ found: null });
        expect(await updateBranchLabels(port, BRANCH, wanted(["AFK", "proposal"]))).toEqual(
            NOTHING,
        );
        expect(calls).toEqual([`find "${BRANCH}"`]);
    });

    it("the open pull request of the branch is brought in line", async () => {
        const { port, calls, carries } = fakeRepository();
        const labels = wanted(["AFK", "proposal"]);
        expect(await updateBranchLabels(port, BRANCH, labels)).toEqual({ labels, warnings: [] });
        expect(calls.slice(0, 2)).toEqual([`find "${BRANCH}"`, "pullRequestLabels 7"]);
        expect(carries()).toEqual(["AFK", "by-autonomous", "proposal"]);
    });
});

describe("labels: Pull requests on a forge without labels", () => {
    // What gh 2.106.1 says in a clone whose only remote is bitbucket.org.
    const REFUSAL =
        "gh failed: none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`";

    it("Bitbucket: gh refuses the lookup, no label command runs and the warning says why", async () => {
        const exec = vi.fn<Exec>().mockResolvedValue({ ok: false, error: REFUSAL });
        const port = gitHubPullRequests({ gh: exec, git: exec, hooked: exec }, "/work/tree");
        expect(await updateBranchLabels(port, BRANCH, wanted(["AFK", "verify"]))).toEqual({
            labels: [],
            warnings: [
                `warning: pull request labels: finding the pull request of feature/x: gh pr list --head feature/x: ${REFUSAL}`,
            ],
        });
        expect(exec.mock.calls.map(([args]) => args.slice(0, 2))).toEqual([["pr", "list"]]);
    });
});
