import { findOutsideFences } from "../markdown.ts";
import { definitionOf } from "../persist/splice.ts";
import type { TaskLink, WorkTask } from "../select/types.ts";

const MAX_FALLBACK = 500;
const SECTIONS = ["### Problem", "### Solution"];

function link({ id, url }: TaskLink): string {
    return url === null || url === "" ? `\`${id}\`` : `[${id}](${url})`;
}

function section(definition: string, heading: string): string | null {
    const lines = definition.split("\n");
    const start = findOutsideFences(lines, (line) => line.trimEnd() === heading);
    if (start === -1) return null;
    const rest = lines.slice(start + 1);
    const end = findOutsideFences(rest, (line) => /^#{2,3} /.test(line));
    return [heading, ...(end === -1 ? rest : rest.slice(0, end))].join("\n").trim();
}

// The first paragraph, cut so the result with its ellipsis is at most MAX_FALLBACK characters.
function firstParagraph(description: string): string {
    const paragraph = (description.trim().split(/\n\s*\n/, 1)[0] ?? "").trim();
    return paragraph.length <= MAX_FALLBACK
        ? paragraph
        : `${paragraph.slice(0, MAX_FALLBACK - 1).trimEnd()}…`;
}

function body(description: string | null): string[] {
    if (description === null || description.trim() === "") return [];
    const definition = definitionOf(description);
    return definition === null
        ? [firstParagraph(description)]
        : SECTIONS.flatMap((heading) => section(definition, heading) ?? []);
}

export function cover(task: WorkTask, parent: TaskLink | null): string {
    const links = [`Task: ${link({ id: task.id, url: task.url ?? null })}`];
    if (parent !== null) links.push(`Parent: ${link(parent)}`);
    return [links.join("\n"), ...body(task.description)].join("\n\n");
}
