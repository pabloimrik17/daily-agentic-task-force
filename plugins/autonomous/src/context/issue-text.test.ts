import { describe, expect, it } from "vitest";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import { TRUSTED_TEXT } from "../trust.ts";
import {
    BOT,
    EARLY,
    edited,
    issueAnswer,
    issueNode,
    LATE,
    MAINTAINER,
    opened,
    OWNER,
    renamed,
    STRANGER,
    type IssueNode,
} from "./issue-text-fixtures.ts";
import { readIssueText, textTrustReaders, type IssueText } from "./issue-text.ts";
import { execFailing, execPrinting } from "./test-fixtures.ts";

const ID = "demo/one#10";
const COMMAND = `gh api graphql (issue ${ID})`;
const TASK = { id: ID, title: issueNode().title, description: issueNode().body };

const readAnswer = async (answer: unknown): Promise<TrackerResult<IssueText>> =>
    readIssueText(execPrinting(answer), ID);

const errorOf = async (answer: unknown): Promise<string> => {
    const result = await readAnswer(answer);
    return result.ok ? "" : result.error;
};

const without = (node: IssueNode, field: string): Partial<IssueNode> =>
    Object.fromEntries(Object.entries(node).filter(([name]) => name !== field));

describe("readIssueText", () => {
    it("asks for the text and its writers in one call, with the issue in variables", async () => {
        const exec = execPrinting(issueAnswer(issueNode()));
        expect(await readIssueText(exec, ID)).toMatchObject({
            ok: true,
            value: {
                url: "https://github.com/demo/one/issues/10",
                title: "Synthetic issue",
                body: "First line.\r\n\r\nSecond line.",
            },
        });
        expect(exec).toHaveBeenCalledTimes(1);
        const args = exec.mock.calls[0]?.[0] ?? [];
        expect(args.slice(0, 3)).toEqual(["api", "graphql", "-f"]);
        expect(args[3]).toMatch(/^query=query /);
        expect(args[3]).not.toContain("demo");
        expect(args.slice(4)).toEqual(["-f", "owner=demo", "-f", "name=one", "-F", "number=10"]);
    });

    it.each<[string, Partial<IssueNode>, [author: boolean, description: boolean, title: boolean]]>([
        ["trusted author", opened, [true, true, true]],
        ["stranger, unedited", {}, [false, false, false]],
        ["stranger, edited by someone else", edited(MAINTAINER), [false, true, true]],
        ["stranger, edited again by the stranger", edited(STRANGER, LATE), [false, false, false]],
        ["edited last by a bot", { ...opened, ...edited(BOT) }, [true, false, true]],
        ["edited, with a null editor", { ...opened, ...edited(null) }, [true, false, true]],
        ["deleted author", { author: null }, [false, false, false]],
        ["renamed by the trusted author", { ...opened, ...renamed(OWNER) }, [true, true, true]],
        ["renamed by the stranger", renamed(STRANGER), [false, false, false]],
        ["renamed by someone else", renamed(MAINTAINER), [false, false, true]],
        ["renamed by a bot", { ...opened, ...renamed(BOT) }, [true, true, false]],
        ["renamed by no one named", { ...opened, ...renamed(null) }, [true, true, false]],
        [
            "renamed by the stranger after someone else's edit",
            { ...edited(MAINTAINER), ...renamed(STRANGER) },
            [false, true, false],
        ],
        [
            "the owner's, renamed by a bot and edited by the owner afterwards",
            { ...opened, ...renamed(BOT, EARLY), ...edited(OWNER, LATE) },
            [true, true, true],
        ],
    ])("%s", async (_name, fields, [author, description, title]) => {
        expect(await readAnswer(issueAnswer(issueNode(fields)))).toMatchObject({
            ok: true,
            value: {
                trust: {
                    authorTrusted: author,
                    description: { trusted: description },
                    title: { trusted: title },
                },
            },
        });
    });

    // Every field is of a trusted issue, so that only the missing one can fail the read.
    const whole = issueNode({
        ...opened,
        ...edited(OWNER, LATE),
        ...renamed(OWNER, EARLY),
    });

    it.each([
        "url",
        "title",
        "body",
        "author",
        "authorAssociation",
        "lastEditedAt",
        "editor",
        "timelineItems",
    ])("a missing %s is an error naming the command and the field", async (field) => {
        const error = await errorOf(issueAnswer(without(whole, field)));
        expect(error).toContain(`${COMMAND}: output does not match the expected shape`);
        expect(error).toContain(field);
    });

    it.each<[string, Partial<IssueNode>]>([
        ["a missing editor of an unedited issue", without(issueNode(opened), "editor")],
        ["an editor without a date", issueNode({ ...opened, editor: OWNER })],
        ["an unparsable edit date", issueNode({ ...opened, ...edited(OWNER, "yesterday") })],
        ["an unparsable rename date", issueNode({ ...opened, ...renamed(OWNER, "yesterday") })],
        ["an author without a login", issueNode({ ...opened, author: { __typename: "User" } })],
        ["an author without a type", issueNode({ ...opened, author: { login: "demo-owner" } })],
        ["an editor without a type", issueNode({ ...opened, ...edited({ login: "demo-owner" }) })],
        [
            "a rename without its actor",
            issueNode({ timelineItems: { nodes: [{ createdAt: LATE }] } }),
        ],
        ["a rename without its date", issueNode({ timelineItems: { nodes: [{ actor: OWNER }] } })],
        ["an empty rename", issueNode({ ...opened, timelineItems: { nodes: [{}] } })],
        ["a null rename", issueNode({ ...opened, timelineItems: { nodes: [null] } })],
        ["null renames", issueNode({ ...opened, timelineItems: { nodes: null } })],
        ["missing renames", issueNode({ ...opened, timelineItems: {} })],
    ])("%s is an error naming the command", async (_name, issue) => {
        expect(await errorOf(issueAnswer(issue))).toContain(
            `${COMMAND}: output does not match the expected shape`,
        );
    });

    it.each<[string, unknown]>([
        ["a null issue", issueAnswer(null)],
        ["a null repository", { data: { repository: null } }],
        ["no data", {}],
        [
            "errors beside whole data",
            { ...issueAnswer(whole), errors: [{ type: "FORBIDDEN", message: "Not accessible" }] },
        ],
        [
            "errors of another shape",
            { ...issueAnswer(whole), errors: { message: "Not accessible" } },
        ],
    ])("%s is an error naming the command, though gh exits 0", async (_name, answer) => {
        expect(await errorOf(answer)).toContain(COMMAND);
    });

    it("a failed call is an error naming the command", async () => {
        expect(await readIssueText(execFailing("gh failed: HTTP 502"), ID)).toEqual({
            ok: false,
            error: `${COMMAND}: gh failed: HTTP 502`,
        });
    });
});

describe("textTrustReaders", () => {
    it("GitHub: gives the verdict when the text is the task's", async () => {
        const exec = execPrinting(issueAnswer(issueNode(opened)));
        expect(await textTrustReaders(exec).github.read(TASK)).toEqual({
            ok: true,
            value: TRUSTED_TEXT,
        });
    });

    it("GitHub: a task with no description is the issue with an empty body", async () => {
        const exec = execPrinting(issueAnswer(issueNode({ ...opened, body: "" })));
        expect(
            await textTrustReaders(exec).github.read({ ...TASK, description: null }),
        ).toMatchObject({ ok: true });
    });

    it.each([
        ["title", { title: "Another title" }],
        ["description", { body: "First line." }],
    ])("GitHub: a %s that changed since the listing is an error", async (_name, fields) => {
        const exec = execPrinting(issueAnswer(issueNode({ ...opened, ...fields })));
        expect(await textTrustReaders(exec).github.read(TASK)).toEqual({
            ok: false,
            error: `${COMMAND}: the text changed while it was read; the next run reads it again`,
        });
    });

    it("GitHub: a failed read is never an answer", async () => {
        const exec = execFailing("gh failed: HTTP 502");
        expect(await textTrustReaders(exec).github.read(TASK)).toEqual({
            ok: false,
            error: `${COMMAND}: gh failed: HTTP 502`,
        });
    });

    it.each(["linear", "beads"] as const)("%s: trusted, with no call", async (source) => {
        const exec = execFailing("no call was expected");
        expect(await textTrustReaders(exec)[source].read(TASK)).toEqual({
            ok: true,
            value: TRUSTED_TEXT,
        });
        expect(exec).not.toHaveBeenCalled();
    });
});
