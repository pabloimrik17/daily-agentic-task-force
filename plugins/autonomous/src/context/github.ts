// The parent in `gh issue view --json` has no body, so a second call reads it, with who wrote it.

import type { Exec } from "../exec.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import {
    authoredComments,
    runJson,
    type AuthoredComment,
} from "../label-triage/trackers/cli-json.ts";
import { array, number, object, string, type Json } from "../validate.ts";
import { withoutOriginal } from "../persist/splice.ts";
import { ISSUE_URL, splitId } from "../select/readers/github.ts";
import { AUTHOR_NOT_TRUSTED } from "../trust.ts";
import { readIssueText, type IssueText } from "./issue-text.ts";
import { emptyContext, isAbsent } from "./shared.ts";
import type { ContextLink, ContextReader, RelatedTask, TaskContext } from "./types.ts";

const FIELDS = "createdAt,comments,subIssues,parent,closedByPullRequestsReferences";

function relatedTask(value: unknown, path: string, repository: string): RelatedTask {
    const entry = object(value, path);
    const url = string(entry, "url", path);
    return {
        id: `${ISSUE_URL.exec(url)?.[1] ?? repository}#${number(entry, "number", path)}`,
        title: string(entry, "title", path),
        state: string(entry, "state", path),
        url,
    };
}

function children(root: Json, repository: string, notes: string[]): RelatedTask[] {
    if (isAbsent(root.subIssues)) {
        notes.push("github: sub-issues were not read");
        return [];
    }
    const nodes = array(object(root.subIssues, "$.subIssues").nodes, "$.subIssues.nodes");
    return nodes.map((item, index) => relatedTask(item, `$.subIssues.nodes[${index}]`, repository));
}

function parent(root: Json, repository: string): TaskContext["parent"] {
    return isAbsent(root.parent)
        ? null
        : { ...relatedTask(root.parent, "$.parent", repository), description: null };
}

// gh prints a closing pull request with its number, repository and url but no title.
function pullRequests(root: Json, notes: string[]): ContextLink[] {
    if (isAbsent(root.closedByPullRequestsReferences)) {
        notes.push("github: linked pull requests were not read");
        return [];
    }
    const items = array(root.closedByPullRequestsReferences, "$.closedByPullRequestsReferences");
    return items.map((item, index) => {
        const path = `$.closedByPullRequestsReferences[${index}]`;
        const entry = object(item, path);
        const repository = object(entry.repository, `${path}.repository`);
        const owner = string(object(repository.owner, `${path}.repository.owner`), "login", path);
        const name = string(repository, "name", `${path}.repository`);
        return {
            title: `${owner}/${name}#${number(entry, "number", path)}`,
            url: string(entry, "url", path),
        };
    });
}

// A deleted account leaves a comment with a null author.
function login(comment: Json, path: string): string | null {
    return isAbsent(comment.author)
        ? null
        : string(object(comment.author, `${path}.author`), "login", `${path}.author`);
}

function comments(root: Json): AuthoredComment[] {
    const keys = { body: "body", createdAt: "createdAt" };
    return authoredComments(array(root.comments, "$.comments"), "$.comments", keys, login);
}

function parseContext(repository: string): (value: unknown) => TaskContext {
    return (value) => {
        const root = object(value, "$");
        const notes = ["github: dependencies were not read"];
        return {
            ...emptyContext(),
            createdAt: string(root, "createdAt", "$"),
            comments: comments(root),
            parent: parent(root, repository),
            children: children(root, repository, notes),
            pullRequests: pullRequests(root, notes),
            notes,
            areTitlesQuoted: true,
        };
    };
}

interface ParentText {
    description: string | null;
    notes: string[];
}

// What is left out reaches neither the description nor the notes.
const parentText = (id: string, { body, trust }: IssueText): ParentText => {
    if (body.trim() === "") return { description: null, notes: [] };
    if (!trust.description.trusted) {
        const { reason } = trust.description;
        return {
            description: null,
            notes: [
                `github: the description of the parent ${id} was left out, not trusted: ${reason}`,
            ],
        };
    }
    const { text, isCut } = withoutOriginal(body);
    return !isCut || trust.authorTrusted
        ? { description: body, notes: [] }
        : {
              description: text,
              notes: [
                  `github: the original description of the parent ${id} was left out: ${AUTHOR_NOT_TRUSTED}`,
              ],
          };
};

const withParentText = async (
    exec: Exec,
    context: TaskContext,
): Promise<TrackerResult<TaskContext>> => {
    const { parent: issue } = context;
    if (issue === null) return { ok: true, value: context };
    const read = await readIssueText(exec, issue.id);
    if (!read.ok) return read;
    const { description, notes } = parentText(issue.id, read.value);
    return {
        ok: true,
        value: {
            ...context,
            parent: { ...issue, description },
            notes: [...context.notes, ...notes],
        },
    };
};

export function githubContext(exec: Exec): ContextReader {
    return {
        source: "github",
        async read(task) {
            const { repository, number: issue } = splitId(task.id);
            const result = await runJson(
                exec,
                `gh issue view ${issue} --repo ${repository} --json ${FIELDS}`,
                ["issue", "view", issue, "--repo", repository, "--json", FIELDS],
                parseContext(repository),
            );
            return result.ok ? withParentText(exec, result.value) : result;
        },
    };
}
