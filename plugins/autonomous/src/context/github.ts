// The parent in `gh issue view --json` has no body, so a second call reads it.
// Only trusted authors' comments are kept (src/trust.ts); the rest are counted.

import type { Exec } from "../exec.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import {
    authoredComments,
    runJson,
    type AuthoredComment,
} from "../label-triage/trackers/cli-json.ts";
import { isTrustedAuthor } from "../trust.ts";
import { array, number, object, string, type Json } from "../validate.ts";
import { ISSUE_URL, splitId } from "../select/readers/github.ts";
import { emptyContext, isAbsent, nullableString } from "./shared.ts";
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

// A review bot is trusted on a pull request, not on an issue.
const isTrusted = (value: unknown, index: number): boolean => {
    const path = `$.comments[${index}]`;
    const entry = object(value, path);
    const author = login(entry, path);
    // gh prints a comment with no author as an empty login, not as a null author.
    if (author === null || author === "") return false;
    const association = nullableString(entry, "authorAssociation", path);
    return isTrustedAuthor({ login: author, association }, () => false);
};

function comments(root: Json): { kept: AuthoredComment[]; left: number } {
    const all = array(root.comments, "$.comments");
    const trusted = all.filter((entry, index) => isTrusted(entry, index));
    const keys = { body: "body", createdAt: "createdAt" };
    const kept = authoredComments(trusted, "$.comments(trusted only)", keys, login);
    return { kept, left: all.length - trusted.length };
}

const leftOutNote = (count: number): string =>
    count === 1
        ? "github: 1 comment by an author who is not the repository's owner, a member or a collaborator was left out"
        : `github: ${count} comments by authors who are not the repository's owner, members or collaborators were left out`;

function parseContext(repository: string, issue: string): (value: unknown) => TaskContext {
    return (value) => {
        const root = object(value, "$");
        const notes = ["github: dependencies were not read"];
        const { kept, left } = comments(root);
        if (left > 0) notes.push(leftOutNote(left));
        const url = `https://github.com/${repository}/issues/${issue}`;
        return {
            ...emptyContext(),
            createdAt: string(root, "createdAt", "$"),
            comments: kept,
            leftOut: left > 0 ? { comments: left, url } : null,
            parent: parent(root, repository),
            children: children(root, repository, notes),
            pullRequests: pullRequests(root, notes),
            notes,
        };
    };
}

async function withParentBody(
    exec: Exec,
    context: TaskContext,
): Promise<TrackerResult<TaskContext>> {
    if (context.parent === null) return { ok: true, value: context };
    const { repository, number: issue } = splitId(context.parent.id);
    const result = await runJson(
        exec,
        `gh issue view ${issue} --repo ${repository} --json body`,
        ["issue", "view", issue, "--repo", repository, "--json", "body"],
        (value) => string(object(value, "$"), "body", "$"),
    );
    if (!result.ok) return result;
    return {
        ok: true,
        value: { ...context, parent: { ...context.parent, description: result.value } },
    };
}

export function githubContext(exec: Exec): ContextReader {
    return {
        source: "github",
        async read(task) {
            const { repository, number: issue } = splitId(task.id);
            const result = await runJson(
                exec,
                `gh issue view ${issue} --repo ${repository} --json ${FIELDS}`,
                ["issue", "view", issue, "--repo", repository, "--json", FIELDS],
                parseContext(repository, issue),
            );
            return result.ok ? withParentBody(exec, result.value) : result;
        },
    };
}
