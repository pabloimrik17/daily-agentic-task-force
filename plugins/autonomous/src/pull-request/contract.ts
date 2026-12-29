// What the adapter of every forge does, whatever its CLI prints. A case states what the forge holds;
// the harness of an adapter answers its CLI's commands from that, and from the writes made since.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { ForgeFailure } from "./failures.ts";
import type { CorePullRequests, PullRequestLifecycle } from "./port.ts";

export interface HeldPullRequest {
    number: number;
    title: string;
    description: string;
    state: PullRequestLifecycle;
    draft: boolean;
    branch: string;
    fork: boolean; // its branch is in a fork
    base: string;
    head: string;
    comments: string[]; // oldest first
}

/** What the forge holds of one repository; a write of the adapter has to change it. */
export interface HeldRepository {
    defaultBranch: string;
    pullRequests: HeldPullRequest[]; // newest first
}

// How every command of a case goes wrong: it fails for a reason that is the repository's own, it
// prints no JSON, or it prints JSON without the list or the field that was asked for.
export type Breakage = "failed command" | "unreadable JSON" | "missing data";

export interface ContractHarness {
    adapter: (
        repository: HeldRepository,
        broken?: Breakage,
    ) => { port: CorePullRequests; failures: () => ForgeFailure[] };
    url: (number: number) => string;
}

const BRANCH = "feature/x-1";
const NUMBER = 7;

const pullRequest = (given: Partial<HeldPullRequest> = {}): HeldPullRequest => ({
    number: NUMBER,
    title: "feat: add widgets",
    description: "The cover.",
    state: "OPEN",
    draft: false,
    branch: BRANCH,
    fork: false,
    base: "main",
    head: "ae801318e07587f58ed3ab73392d79a4a80281b5",
    comments: [],
    ...given,
});

// 100 pull requests, the branch's own being the 60th: past the 30 that `gh` lists by default, and on
// the second page of the Bitbucket harness, which holds 50 a page.
const NEWEST_NUMBER = 200;
const BURIED_NUMBER = 141;
const BURIED = Array.from({ length: 100 }, (_, index) => {
    const number = NEWEST_NUMBER - index;
    return pullRequest({ number, fork: number !== BURIED_NUMBER });
});

type Read = [name: string, read: (port: CorePullRequests) => Promise<{ ok: boolean }>];

const READS: Read[] = [
    ["defaultBranch", async (port): Promise<{ ok: boolean }> => port.defaultBranch()],
    ["find", async (port): Promise<{ ok: boolean }> => port.find(BRANCH)],
    ["findAny", async (port): Promise<{ ok: boolean }> => port.findAny(BRANCH)],
    ["summary", async (port): Promise<{ ok: boolean }> => port.summary(NUMBER)],
    ["comments", async (port): Promise<{ ok: boolean }> => port.comments(NUMBER)],
];

export const describeContract = (forge: string, { adapter, url }: ContractHarness): void => {
    const directory = mkdtempSync(path.join(tmpdir(), "autonomous-contract-"));
    afterAll(() => {
        rmSync(directory, { recursive: true, force: true });
    });
    const bodyFile = path.join(directory, "body.md");
    writeFileSync(bodyFile, "The new text.");

    const holding = (
        pullRequests: HeldPullRequest[],
        broken?: Breakage,
    ): ReturnType<ContractHarness["adapter"]> & { repository: HeldRepository } => {
        const repository: HeldRepository = { defaultBranch: "trunk", pullRequests };
        return { repository, ...adapter(repository, broken) };
    };
    const shown = ({
        number,
        title,
    }: HeldPullRequest): { number: number; title: string; url: string } => ({
        number,
        title,
        url: url(number),
    });

    describe(`the adapter of ${forge}`, () => {
        describe("the lookups of a branch", () => {
            it.each<[string, HeldPullRequest[]]>([
                ["nothing", []],
                ["a pull request from a fork", [pullRequest({ fork: true })]],
                ["a similar branch name", [pullRequest({ branch: "feature/x-10" })]],
            ])("answer none, and no failure, with %s", async (_case, held) => {
                const { port, failures } = holding(held);
                expect(await port.find(BRANCH)).toEqual({ ok: true, value: null });
                expect(await port.findAny(BRANCH)).toEqual({ ok: true, value: null });
                expect(failures()).toEqual([]);
            });

            it.each([
                ["open", false],
                ["draft", true],
            ])("both find an %s pull request", async (_case, draft) => {
                const held = pullRequest({ draft });
                const { port } = holding([held]);
                expect(await port.find(BRANCH)).toEqual({ ok: true, value: shown(held) });
                expect(await port.findAny(BRANCH)).toEqual({
                    ok: true,
                    value: { ...shown(held), state: "OPEN" },
                });
            });

            it.each(["MERGED", "CLOSED"] as const)(
                "find a %s pull request in any state, and no open one",
                async (state) => {
                    const held = pullRequest({ state });
                    const { port, failures } = holding([held]);
                    expect(await port.find(BRANCH)).toEqual({ ok: true, value: null });
                    expect(await port.findAny(BRANCH)).toEqual({
                        ok: true,
                        value: { ...shown(held), state },
                    });
                    expect(failures()).toEqual([]);
                },
            );

            it("answer the newest one in any state", async () => {
                const newest = pullRequest({ number: 9, state: "MERGED" });
                const { port } = holding([newest, pullRequest({ number: 7, state: "CLOSED" })]);
                expect(await port.findAny(BRANCH)).toEqual({
                    ok: true,
                    value: { ...shown(newest), state: "MERGED" },
                });
            });

            it("find a pull request behind those of many forks", async () => {
                const { port } = holding(BURIED);
                expect(await port.find(BRANCH)).toMatchObject({
                    ok: true,
                    value: { number: BURIED_NUMBER },
                });
                expect(await port.findAny(BRANCH)).toMatchObject({
                    ok: true,
                    value: { number: BURIED_NUMBER },
                });
            });
        });

        it("reads the default branch", async () => {
            expect(await holding([]).port.defaultBranch()).toEqual({ ok: true, value: "trunk" });
        });

        it.each([
            ["OPEN", true],
            ["OPEN", false],
            ["MERGED", false],
            ["CLOSED", false],
        ] as const)("reads the summary of a pull request: %s, draft %s", async (state, draft) => {
            const { base, head, number } = pullRequest();
            const { port } = holding([pullRequest({ state, draft })]);
            expect(await port.summary(number)).toEqual({
                ok: true,
                value: { state, draft, base, head },
            });
        });

        it("reads the comments, oldest first", async () => {
            const { port } = holding([pullRequest({ comments: ["first", "second\nline"] })]);
            expect(await port.comments(NUMBER)).toEqual({
                ok: true,
                value: ["first", "second\nline"],
            });
        });

        it("reads no comment, and no failure, when there is none", async () => {
            const { port, failures } = holding([pullRequest()]);
            expect(await port.comments(NUMBER)).toEqual({ ok: true, value: [] });
            expect(failures()).toEqual([]);
        });

        it("opens a draft against the base, which the lookup finds", async () => {
            const { port, repository } = holding([]);
            const opened = await port.open({
                base: "trunk",
                branch: BRANCH,
                title: "feat: new",
                bodyFile,
            });
            const [held] = repository.pullRequests;
            expect(held).toMatchObject({
                title: "feat: new",
                description: "The new text.",
                draft: true,
                branch: BRANCH,
                base: "trunk",
            });
            const value = { number: held?.number, title: "feat: new", url: url(held?.number ?? 0) };
            expect(opened).toEqual({ ok: true, value });
            expect(await port.find(BRANCH)).toEqual({ ok: true, value });
        });

        it("edits the description, and the title only when one is given", async () => {
            const { port, repository } = holding([pullRequest()]);
            expect(await port.edit(NUMBER, { bodyFile })).toEqual({ ok: true, value: undefined });
            expect(repository.pullRequests[0]).toMatchObject({
                title: "feat: add widgets",
                description: "The new text.",
            });
            expect(await port.edit(NUMBER, { title: "fix: other", bodyFile })).toMatchObject({
                ok: true,
            });
            expect(repository.pullRequests[0]).toMatchObject({ title: "fix: other" });
        });

        it("marks a draft ready", async () => {
            const { port } = holding([pullRequest({ draft: true })]);
            expect(await port.ready(NUMBER)).toEqual({ ok: true, value: undefined });
            expect(await port.summary(NUMBER)).toMatchObject({ ok: true, value: { draft: false } });
        });

        it("adds a comment after those there are", async () => {
            const { port } = holding([pullRequest({ comments: ["first"] })]);
            expect(await port.comment(NUMBER, bodyFile)).toEqual({ ok: true, value: undefined });
            expect(await port.comments(NUMBER)).toEqual({
                ok: true,
                value: ["first", "The new text."],
            });
        });

        describe.each<Breakage>(["failed command", "unreadable JSON", "missing data"])(
            "with a %s",
            (broken) => {
                it.each(READS)("%s is a failed read of the repository", async (_name, read) => {
                    const { port, failures } = holding([pullRequest()], broken);
                    expect(await read(port)).toEqual({
                        ok: false,
                        error: expect.stringMatching(/\S/) as string,
                    });
                    expect(failures()).toEqual([expect.objectContaining({ cause: "repository" })]);
                });
            },
        );

        it("fails every write whose command fails, and records none as a failed read", async () => {
            const { port, failures } = holding([pullRequest()], "failed command");
            const writes = await Promise.all([
                port.open({ base: "trunk", branch: BRANCH, title: "feat: new", bodyFile }),
                port.edit(NUMBER, { bodyFile }),
                port.ready(NUMBER),
                port.comment(NUMBER, bodyFile),
            ]);
            expect(writes.map(({ ok }) => ok)).toEqual([false, false, false, false]);
            expect(failures()).toEqual([]);
        });
    });
};
