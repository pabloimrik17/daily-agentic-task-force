// The text of a GitHub issue and who wrote it, in one read: two could pair an old writer with a new
// text. Only an explicit null says that something did not happen or is not known; a field that is
// missing is an error, so that it is never taken for "no one edited it".

import type { Exec } from "../exec.ts";
import { runJson } from "../label-triage/trackers/cli-json.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import { splitId } from "../select/readers/github.ts";
import {
    judgeWriters,
    TRUSTED_TEXT,
    type Actor,
    type IssueWriters,
    type TextTrust,
} from "../trust.ts";
import { array, object, ParseError, string, type Json } from "../validate.ts";
import type { TextTrustReader, TextTrustReaders } from "./types.ts";

const QUERY = `query IssueText($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      url
      title
      body
      author { __typename login }
      authorAssociation
      lastEditedAt
      editor { __typename login }
      timelineItems(last: 1, itemTypes: [RENAMED_TITLE_EVENT]) {
        nodes { ... on RenamedTitleEvent { createdAt actor { __typename login } } }
      }
    }
  }
}`;

export interface IssueText {
    url: string;
    title: string;
    body: string;
    trust: TextTrust;
}

const commandOf = (id: string): string => `gh api graphql (issue ${id})`;

const actor = (parent: Json, key: string, path: string): Actor | null => {
    if (parent[key] === null) return null;
    const actorPath = `${path}.${key}`;
    const entry = object(parent[key], actorPath);
    return {
        login: string(entry, "login", actorPath),
        type: string(entry, "__typename", actorPath),
    };
};

const instant = (parent: Json, key: string, path: string): string => {
    const value = string(parent, key, path);
    if (Number.isNaN(Date.parse(value))) {
        throw new ParseError(`${path}.${key} must be a date`);
    }
    return value;
};

const lastRename = (issue: Json, path: string): IssueWriters["lastRename"] => {
    const listPath = `${path}.timelineItems`;
    const nodes = array(object(issue.timelineItems, listPath).nodes, `${listPath}.nodes`);
    if (nodes.length === 0) return null;
    const nodePath = `${listPath}.nodes[${nodes.length - 1}]`;
    const rename = object(nodes.at(-1), nodePath);
    return {
        createdAt: instant(rename, "createdAt", nodePath),
        actor: actor(rename, "actor", nodePath),
    };
};

const writers = (issue: Json, path: string): IssueWriters => {
    const read: IssueWriters = {
        author: actor(issue, "author", path),
        association:
            issue.authorAssociation === null ? null : string(issue, "authorAssociation", path),
        lastEditedAt: issue.lastEditedAt === null ? null : instant(issue, "lastEditedAt", path),
        editor: actor(issue, "editor", path),
        lastRename: lastRename(issue, path),
    };
    if (read.lastEditedAt === null && read.editor !== null) {
        throw new ParseError(`${path} names an editor and no lastEditedAt`);
    }
    return read;
};

// gh exits non-zero when a response holds `errors`; they are read here too, so that partial data is
// never taken for the whole.
const rejectErrors = (root: Json): void => {
    const { errors } = root;
    if (errors === undefined || (Array.isArray(errors) && errors.length === 0)) return;
    throw new ParseError(`$.errors holds ${JSON.stringify(errors)}`);
};

const parseIssueText = (value: unknown): IssueText => {
    const root = object(value, "$");
    rejectErrors(root);
    const repository = object(object(root.data, "$.data").repository, "$.data.repository");
    const path = "$.data.repository.issue";
    const issue = object(repository.issue, path);
    return {
        url: string(issue, "url", path),
        title: string(issue, "title", path),
        body: string(issue, "body", path),
        trust: judgeWriters(writers(issue, path)),
    };
};

export const readIssueText = async (exec: Exec, id: string): Promise<TrackerResult<IssueText>> => {
    const { repository, number: issue } = splitId(id);
    const slash = repository.indexOf("/");
    return runJson(
        exec,
        commandOf(id),
        [
            "api",
            "graphql",
            "-f",
            `query=${QUERY}`,
            "-f",
            `owner=${repository.slice(0, slash)}`,
            "-f",
            `name=${repository.slice(slash + 1)}`,
            "-F",
            `number=${issue}`,
        ],
        parseIssueText,
    );
};

type JudgedTask = Parameters<TextTrustReader["read"]>[0];

const readTextTrust = async (exec: Exec, task: JudgedTask): Promise<TrackerResult<TextTrust>> => {
    const result = await readIssueText(exec, task.id);
    if (!result.ok) return result;
    const { title, body, trust } = result.value;
    return title === task.title && body === (task.description ?? "")
        ? { ok: true, value: trust }
        : {
              ok: false,
              error: `${commandOf(task.id)}: the text changed while it was read; the next run reads it again`,
          };
};

// Linear and Beads text counts as trusted, whoever wrote it, so no call is made for it.
const TRUSTED_ANSWER: Promise<TrackerResult<TextTrust>> = Promise.resolve({
    ok: true,
    value: TRUSTED_TEXT,
});

const trusted: TextTrustReader = { read: async () => TRUSTED_ANSWER };

export const textTrustReaders = (exec: Exec): TextTrustReaders => ({
    beads: trusted,
    linear: trusted,
    github: { read: async (task) => readTextTrust(exec, task) },
});
