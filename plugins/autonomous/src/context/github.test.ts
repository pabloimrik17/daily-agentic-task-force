import { describe, expect, it, vi, type Mock } from "vitest";
import type { Exec } from "../exec.ts";
import parentFixture from "./fixtures/github-issue-parent.json";
import subtask from "./fixtures/github-issue-subtask.json";
import { githubContext } from "./github.ts";
import {
    BOT,
    edited,
    issueAnswer,
    issueNode,
    MAINTAINER,
    opened,
    renamed,
    type IssueNode,
} from "./issue-text-fixtures.ts";
import { execFailing, execPrinting, githubTask, valueOf } from "./test-fixtures.ts";
import type { TaskContext } from "./types.ts";

// The first call reads the issue; the second, when it has a parent, reads that parent's text and
// who wrote it.
const execIssueThenParent = (issue: unknown, parent: IssueNode): Mock<Exec> =>
    vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(issue) })
        .mockResolvedValue({ ok: true, stdout: JSON.stringify(issueAnswer(parent)) });

const BODY = "Synthetic parent description.";
const TRUSTED_PARENT = issueNode({ ...opened, body: BODY });

describe("githubContext", () => {
    it("GitHub task: holds its sub-issues and comments in order, no blockers, and the note that dependencies were not read", async () => {
        const exec = execPrinting(parentFixture);
        const result = await githubContext(exec).read(githubTask);
        expect(valueOf(result)).toMatchObject({
            createdAt: "2026-01-01T09:30:15Z",
            comments: [
                {
                    author: "demo-user",
                    body: "First synthetic comment.",
                    createdAt: "2026-01-01T00:00:00Z",
                },
                {
                    author: "demo-user",
                    body: "Second synthetic comment.",
                    createdAt: "2026-01-02T00:00:00Z",
                },
            ],
            children: [
                {
                    id: "demo/one#10",
                    title: "Synthetic sub-issue A",
                    state: "OPEN",
                    url: "https://github.com/demo/one/issues/10",
                },
                { id: "demo/one#11", state: "CLOSED" },
            ],
            blockedBy: [],
            blocks: [],
            pullRequests: [],
            notes: ["github: dependencies were not read"],
        });
        expect(exec).toHaveBeenCalledWith([
            "issue",
            "view",
            "10",
            "--repo",
            "demo/one",
            "--json",
            "createdAt,comments,subIssues,parent,closedByPullRequestsReferences",
        ]);
    });

    it("GitHub task: holds the linked pull requests and the parent with its description", async () => {
        const exec = execIssueThenParent(subtask, TRUSTED_PARENT);
        const result = await githubContext(exec).read(githubTask);
        expect(valueOf(result)).toMatchObject({
            parent: {
                id: "demo/one#9",
                title: "Synthetic parent",
                state: "OPEN",
                url: "https://github.com/demo/one/issues/9",
                description: "Synthetic parent description.",
            },
            pullRequests: [
                { title: "demo/one#14845", url: "https://github.com/demo/one/pull/14845" },
            ],
            notes: ["github: dependencies were not read"],
        });
        expect(exec).toHaveBeenCalledTimes(2);
        expect(exec.mock.calls[1]?.[0].slice(0, 2)).toEqual(["api", "graphql"]);
        expect(exec.mock.calls[1]?.[0]).toEqual(
            expect.arrayContaining(["owner=demo", "name=one", "number=9"]),
        );
    });

    it("Task with no relations: holds none and only the dependencies note", async () => {
        const quiet = { ...parentFixture, comments: [], subIssues: { nodes: [], totalCount: 0 } };
        const result = await githubContext(execPrinting(quiet)).read(githubTask);
        expect(valueOf(result)).toMatchObject({
            comments: [],
            parent: null,
            children: [],
            pullRequests: [],
            notes: ["github: dependencies were not read"],
        });
    });

    it("Tracker read fails: names the command", async () => {
        const result = await githubContext(execFailing("gh failed: boom")).read(githubTask);
        expect(result).toEqual({
            ok: false,
            error: "gh issue view 10 --repo demo/one --json createdAt,comments,subIssues,parent,closedByPullRequestsReferences: gh failed: boom",
        });
    });

    it("Parent read fails: names the parent command", async () => {
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(subtask) })
            .mockResolvedValue({ ok: false, error: "gh failed: boom" });
        const result = await githubContext(exec).read(githubTask);
        expect(result).toEqual({
            ok: false,
            error: "gh api graphql (issue demo/one#9): gh failed: boom",
        });
    });

    it("a missing field yields an empty list and a note", async () => {
        const { closedByPullRequestsReferences: _prs, ...printed } = subtask;
        const result = await githubContext(execIssueThenParent(printed, TRUSTED_PARENT)).read(
            githubTask,
        );
        expect(valueOf(result).pullRequests).toEqual([]);
        expect(valueOf(result).notes).toContain("github: linked pull requests were not read");
    });

    it("names a cross-repository sub-issue by the repository in its url", async () => {
        const printed = {
            ...parentFixture,
            subIssues: {
                nodes: [
                    {
                        id: "I_x",
                        number: 3,
                        state: "OPEN",
                        title: "Elsewhere",
                        url: "https://github.com/demo/two/issues/3",
                    },
                ],
                totalCount: 1,
            },
        };
        const result = await githubContext(execPrinting(printed)).read(githubTask);
        expect(result.ok && result.value.children.map(({ id }) => id)).toEqual(["demo/two#3"]);
    });
});

describe("githubContext: the parent's description", () => {
    const NOT_READ = "github: dependencies were not read";
    const LEFT_OUT = "SENTINEL";
    const GRILLED = `## Definition\r\n\r\nThe goal.\r\n\r\n---\r\n\r\n## Original description\r\n\r\n${LEFT_OUT}`;

    const readWith = async (fields: Partial<IssueNode>): Promise<TaskContext> =>
        valueOf(
            await githubContext(execIssueThenParent(subtask, issueNode(fields))).read(githubTask),
        );

    it.each<[string, Partial<IssueNode>, string]>([
        [
            "a stranger's",
            { body: LEFT_OUT },
            "its author wrote it last and is not the repository's owner, a member or a collaborator",
        ],
        [
            "one a bot edited last",
            { ...opened, ...edited(BOT), body: LEFT_OUT },
            "a bot edited it last",
        ],
        [
            "a grilled one a bot edited last",
            { ...edited(BOT), body: GRILLED },
            "a bot edited it last",
        ],
    ])("%s: left out, with the reason in one note", async (_name, fields, reason) => {
        const read = await readWith(fields);

        expect(read.parent).toMatchObject({
            id: "demo/one#9",
            title: "Synthetic parent",
            state: "OPEN",
            description: null,
        });
        expect(read.notes).toEqual([
            NOT_READ,
            `github: the description of the parent demo/one#9 was left out, not trusted: ${reason}`,
        ]);
        expect(JSON.stringify(read)).not.toContain(LEFT_OUT);
    });

    it("a stranger's, grilled: keeps the definition, and a note says the original was left out", async () => {
        const read = await readWith({ ...edited(MAINTAINER), body: GRILLED });

        expect(read.parent?.description).toBe("## Definition\r\n\r\nThe goal.");
        expect(read.notes).toEqual([
            NOT_READ,
            "github: the original description of the parent demo/one#9 was left out: the issue's author is not a person whom GitHub names as the repository's owner, a member or a collaborator",
        ]);
        expect(JSON.stringify(read)).not.toContain(LEFT_OUT);
    });

    it.each<[string, Partial<IssueNode>]>([
        ["a trusted author's, grilled", { ...opened, body: GRILLED }],
        ["a stranger's that someone else edited", { ...edited(MAINTAINER), body: BODY }],
        [
            "a trusted author's under a title a bot changed",
            { ...opened, ...renamed(BOT), body: BODY },
        ],
    ])("%s: whole, with no note", async (_name, fields) => {
        const read = await readWith(fields);

        expect(read.parent?.description).toBe(fields.body);
        expect(read.notes).toEqual([NOT_READ]);
    });

    it("an empty one is none, with no note", async () => {
        const read = await readWith({ body: "" });

        expect(read.parent?.description).toBeNull();
        expect(read.notes).toEqual([NOT_READ]);
    });

    it("the titles are to be quoted, with or without a parent", async () => {
        expect(await readWith(opened)).toMatchObject({ areTitlesQuoted: true });
        expect(
            valueOf(await githubContext(execPrinting(parentFixture)).read(githubTask)),
        ).toMatchObject({ parent: null, areTitlesQuoted: true });
    });
});
