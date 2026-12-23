// A backtick fence opens only when the rest of its line holds no backtick: ```code``` is a code span.
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/u;
const FENCE_END = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
const COMMENT = /^ {0,3}<!--/u;
const OTHER_HTML = /^ {0,3}<(?!!--)[a-z/?!]/iu;
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/u;

// The line that closes what `line` opens, or null when it leaves nothing open.
function closerFor(line: string): string | null {
    const comment = COMMENT.test(line) && !line.includes("-->");
    return FENCE.exec(line)?.[1] ?? (comment ? "-->" : null);
}

function closes(line: string, closer: string): boolean {
    return closer === "-->"
        ? line.includes(closer)
        : FENCE_END.exec(line)?.[1]?.startsWith(closer) === true;
}

/**
 * The line that closes the code fence or HTML comment `markdown` ends inside, by CommonMark's
 * rules, or null when none is open. Also null where telling needs a full parser, because a closing
 * fence with nothing to close opens a new one.
 */
export function closingLine(markdown: string): string | null {
    let closer: string | null = null;
    let afterItem = false;
    for (const line of markdown.split(/\r\n?|\n/u)) {
        if (closer !== null) {
            closer = closes(line, closer) ? null : closer;
            continue;
        }
        closer = closerFor(line);
        // An indented one may belong to the list item, and end with it.
        const maybeInItem = closer !== null && afterItem && line.startsWith(" ");
        if (maybeInItem || OTHER_HTML.test(line)) {
            return null;
        }
        afterItem ||= LIST_ITEM.test(line);
    }
    return closer;
}
