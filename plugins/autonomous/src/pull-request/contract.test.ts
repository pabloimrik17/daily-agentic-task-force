import { readFileSync } from "node:fs";

import type { Exec, ExecResult } from "../exec.ts";
import {
    describeContract,
    type Breakage,
    type ContractHarness,
    type HeldPullRequest,
    type HeldRepository,
} from "./contract.ts";
import { fakeForgeExecs, fakeTwg, refusedByTwg } from "./test-fixtures.ts";
import { createForges } from "./forges.ts";

const gitHubUrl = (number: number): string => `https://github.com/acme/widgets/pull/${number}`;

const BROKEN: Record<Breakage, ExecResult> = {
    "failed command": {
        ok: false,
        error: "gh failed: HTTP 404: Not Found",
        failure: { kind: "exit", code: 1, stdout: "", stderr: "HTTP 404: Not Found" },
    },
    "unreadable JSON": { ok: true, stdout: "<html>" },
    "missing data": { ok: true, stdout: "{}" },
};

const flag = (args: string[], name: string): string | undefined => {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args[at + 1];
};

// Every field that the adapter asks for; it reads the ones it named in `--json`.
const inJson = (held: HeldPullRequest): object => ({
    number: held.number,
    url: gitHubUrl(held.number),
    title: held.title,
    state: held.state,
    isDraft: held.draft,
    isCrossRepository: held.fork,
    baseRefName: held.base,
    headRefOid: held.head,
    comments: held.comments.map((body) => ({ body })),
});

const STATES: Record<string, readonly string[]> = {
    open: ["OPEN"],
    all: ["OPEN", "MERGED", "CLOSED"],
};

const numbered = (held: HeldRepository, args: string[]): HeldPullRequest => {
    const found = held.pullRequests.find(({ number }) => String(number) === args[2]);
    if (found === undefined) throw new Error(`no pull request in: gh ${args.join(" ")}`);
    return found;
};

// `gh pr …` on `held`, by its subcommand; what it returns is printed.
const PR_COMMANDS: Record<string, (held: HeldRepository, args: string[]) => unknown> = {
    // As `gh` does it: the exact name of the branch, in forks too, up to the limit.
    list: (held, args) =>
        held.pullRequests
            .filter(({ branch }) => branch === flag(args, "--head"))
            .filter(({ state }) => STATES[flag(args, "--state") ?? ""]?.includes(state))
            .slice(0, Number(flag(args, "--limit") ?? 30))
            .map((found) => inJson(found)),
    view: (held, args) => inJson(numbered(held, args)),
    create(held, args) {
        held.pullRequests.unshift({
            number: 300,
            title: flag(args, "--title") ?? "",
            description: readFileSync(flag(args, "--body-file") ?? "", "utf8"),
            state: "OPEN",
            draft: args.includes("--draft"),
            branch: flag(args, "--head") ?? "",
            fork: false,
            base: flag(args, "--base") ?? "",
            head: "0ddba11",
            comments: [],
        });
        return gitHubUrl(300);
    },
    edit(held, args) {
        const edited = numbered(held, args);
        edited.title = flag(args, "--title") ?? edited.title;
        edited.description = readFileSync(flag(args, "--body-file") ?? "", "utf8");
    },
    ready(held, args) {
        numbered(held, args).draft = false;
    },
    comment(held, args) {
        const body = readFileSync(flag(args, "--body-file") ?? "", "utf8");
        numbered(held, args).comments.push(body);
    },
};

const gh =
    (held: HeldRepository, broken?: Breakage): Exec =>
    async (args) => {
        const [topic, command = ""] = args;
        if (topic === "--version") {
            return Promise.resolve({ ok: true, stdout: "gh version 2.99.0 (2026-12-01)\n" });
        }
        if (broken !== undefined) {
            return Promise.resolve(BROKEN[broken]);
        }
        const answer =
            topic === "repo"
                ? { defaultBranchRef: { name: held.defaultBranch } }
                : PR_COMMANDS[command]?.(held, args);
        const stdout = typeof answer === "string" ? `${answer}\n` : (JSON.stringify(answer) ?? "");
        return Promise.resolve({ ok: true, stdout });
    };

const gitHub: ContractHarness = {
    url: gitHubUrl,
    adapter(repository, broken) {
        const forges = createForges(
            fakeForgeExecs({
                origins: { "/work/widgets": "git@github.com:acme/widgets.git" },
                gh: () => gh(repository, broken),
            }),
        );
        return { port: forges.pullRequests("/work/widgets"), failures: forges.failures };
    },
};

describeContract("GitHub", gitHub);

const BROKEN_TWG: Record<Breakage, ExecResult> = {
    "failed command": refusedByTwg("HTTP 404: Not Found"),
    "unreadable JSON": { ok: true, stdout: "<html>" },
    "missing data": { ok: true, stdout: '{"ok":true,"data":{}}' },
};

const bitbucket: ContractHarness = {
    url: (number) => `https://bitbucket.org/acme/widgets/pull-requests/${number}`,
    adapter(repository, broken) {
        const working = fakeTwg({ "acme/widgets": repository }, { pageLimit: 50 }).twg();
        const twg: Exec = async (args) =>
            broken === undefined || args[0] === "--version"
                ? working(args)
                : Promise.resolve(BROKEN_TWG[broken]);
        const forges = createForges(
            fakeForgeExecs({
                origins: { "/work/widgets": "git@bitbucket.org:acme/widgets.git" },
                twg: () => twg,
            }),
        );
        return { port: forges.pullRequests("/work/widgets"), failures: forges.failures };
    },
};

describeContract("Bitbucket", bitbucket);
