// The headings start one level below the Context section's own, which the prompt renders at the third.

import type { AuthoredComment } from "../label-triage/trackers/cli-json.ts";
import { quoteLines, quoteOnOneLine } from "../markdown.ts";
import type { ContextLink, RelatedTask, TaskContext } from "./types.ts";

const EMPTY = "The task has no comments, relations, project, attachments or linked pull requests.";

const relatedLine = (
    { id, title, state, url }: RelatedTask,
    { areTitlesQuoted }: TaskContext,
): string => {
    const shown = areTitlesQuoted ? quoteOnOneLine(title) : title;
    return `${id}: ${shown} (${state})${url === null ? "" : `, ${url}`}`;
};

function bullets(lines: string[]): string {
    return lines.map((line) => `- ${line}`).join("\n");
}

function section(heading: string, body: string): string {
    return `#### ${heading}\n\n${body}`;
}

const RELATIONS = [
    ["Children", "children"],
    ["Blocked by", "blockedBy"],
    ["Blocks", "blocks"],
    ["Related", "related"],
    ["Duplicates", "duplicates"],
] as const;

const relations = (context: TaskContext): string[] =>
    RELATIONS.filter(([, key]) => context[key].length > 0).map(([heading, key]) =>
        section(heading, bullets(context[key].map((task) => relatedLine(task, context)))),
    );

function links(heading: string, list: ContextLink[]): string[] {
    const lines = list.map(({ title, url }) => `[${title}](${url})`);
    return list.length === 0 ? [] : [section(heading, bullets(lines))];
}

function comment({ author, body }: AuthoredComment, index: number): string {
    const by = author === null ? "author unknown" : `by ${author.replaceAll(/\s+/g, " ").trim()}`;
    return `##### Comment ${index + 1}, ${by}\n\n${quoteLines(body)}`;
}

function comments(list: AuthoredComment[]): string[] {
    return list.length === 0 ? [] : [section("Comments", list.map(comment).join("\n\n"))];
}

const parent = (context: TaskContext): string[] => {
    const { parent: value } = context;
    if (value === null) return [];
    const description =
        value.description === null
            ? ""
            : `\n\n##### Parent description\n\n${quoteLines(value.description)}`;
    return [section("Parent", `${relatedLine(value, context)}${description}`)];
};

export function renderContext(context: TaskContext, emptyWithNotes = EMPTY): string {
    const content = [
        ...comments(context.comments),
        ...parent(context),
        ...relations(context),
        ...(context.project === null ? [] : [section("Project", context.project)]),
        ...links("Attachments", context.attachments),
        ...links("Pull requests", context.pullRequests),
    ];
    const notes = context.notes.length === 0 ? [] : [section("Not read", bullets(context.notes))];
    const empty = context.notes.length === 0 ? EMPTY : emptyWithNotes;
    return [...(content.length === 0 ? [empty] : content), ...notes].join("\n\n");
}
