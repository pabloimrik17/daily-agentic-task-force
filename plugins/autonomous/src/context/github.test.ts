import { describe, expect, it, vi } from "vitest";
import type { Exec } from "../exec.ts";
import parentFixture from "./fixtures/github-issue-parent.json";
import subtask from "./fixtures/github-issue-subtask.json";
import parentBody from "./fixtures/github-issue-parent-body.json";
import { githubContext } from "./github.ts";
import { execFailing, execPrinting, githubTask, valueOf } from "./test-fixtures.ts";

// The first call reads the issue; the second, when it has a parent, reads that parent's body.
function execIssueThenBody(issue: unknown, body: unknown) {
    return vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(issue) })
        .mockResolvedValue({ ok: true, stdout: JSON.stringify(body) });
}

const written = (
    login: string,
    association?: string,
    createdAt = "2026-01-01T00:00:00Z",
): object => ({
    author: { login },
    authorAssociation: association,
    body: `Body of ${login}.`,
    createdAt,
});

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

    it.each(["OWNER", "MEMBER", "COLLABORATOR"])("keeps a comment by a %s", async (association) => {
        const printed = { ...parentFixture, comments: [written("kept", association)] };
        const value = valueOf(await githubContext(execPrinting(printed)).read(githubTask));
        expect(value.comments.map(({ body }) => body)).toEqual(["Body of kept."]);
        expect(value.leftOut).toBeNull();
        expect(value.notes).toEqual(["github: dependencies were not read"]);
    });

    it.each([
        ["a CONTRIBUTOR", written("zed", "CONTRIBUTOR")],
        ["a FIRST_TIME_CONTRIBUTOR", written("zed", "FIRST_TIME_CONTRIBUTOR")],
        ["a NONE", written("zed", "NONE")],
        ["no author, even as OWNER", { ...written("zed", "OWNER"), author: null }],
        ["an empty login, even as OWNER", { ...written("zed", "OWNER"), author: { login: "" } }],
        ["no association", written("zed")],
        ["a review bot, as gh prints its login", written("coderabbitai", "NONE")],
    ])("leaves out a comment with %s, and counts it", async (_name, dropped) => {
        const printed = { ...parentFixture, comments: [written("kept", "OWNER"), dropped] };
        const result = await githubContext(execPrinting(printed)).read(githubTask);
        expect(valueOf(result).comments.map(({ author }) => author)).toEqual(["kept"]);
        expect(valueOf(result).leftOut).toEqual({
            comments: 1,
            url: "https://github.com/demo/one/issues/10",
        });
        expect(valueOf(result).notes).toEqual([
            "github: dependencies were not read",
            "github: 1 comment by an author who is not the repository's owner, a member or a collaborator was left out",
        ]);
        expect(JSON.stringify(result)).not.toContain("zed");
    });

    it("counts several comments left out in the plural and keeps the rest oldest first", async () => {
        const printed = {
            ...parentFixture,
            comments: [
                written("third", "COLLABORATOR", "2026-01-03T00:00:00Z"),
                written("zed", "NONE"),
                written("first", "OWNER", "2026-01-01T00:00:00Z"),
                written("yan", "CONTRIBUTOR"),
                written("second", "MEMBER", "2026-01-02T00:00:00Z"),
            ],
        };
        const result = await githubContext(execPrinting(printed)).read(githubTask);
        expect(valueOf(result).comments.map(({ author }) => author)).toEqual([
            "first",
            "second",
            "third",
        ]);
        expect(valueOf(result).leftOut?.comments).toBe(2);
        expect(valueOf(result).notes).toContain(
            "github: 2 comments by authors who are not the repository's owner, members or collaborators were left out",
        );
        expect(JSON.stringify(result)).not.toMatch(/zed|yan/);
    });

    it("does not name a left-out comment's place for a malformed comment behind it", async () => {
        const comments = [written("zed", "NONE"), { ...written("kept", "OWNER"), body: undefined }];
        const printed = { ...parentFixture, comments };
        const result = await githubContext(execPrinting(printed)).read(githubTask);
        expect(result).toHaveProperty("error", expect.stringMatching(/\bbody\b/));
        expect(result).toHaveProperty("error", expect.not.stringContaining("$.comments[0]"));
    });

    it("GitHub task: holds the linked pull requests and the parent with its description", async () => {
        const exec = execIssueThenBody(subtask, parentBody);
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
        expect(exec).toHaveBeenLastCalledWith([
            "issue",
            "view",
            "9",
            "--repo",
            "demo/one",
            "--json",
            "body",
        ]);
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
            error: "gh issue view 9 --repo demo/one --json body: gh failed: boom",
        });
    });

    it("a missing field yields an empty list and a note", async () => {
        const { closedByPullRequestsReferences: _prs, ...printed } = subtask;
        const result = await githubContext(execIssueThenBody(printed, parentBody)).read(githubTask);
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
