// A backtick fence opens only when the rest of its line holds no backtick: ```code``` is a code span.
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/u;
const FENCE_END = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
const COMMENT = /^ {0,3}<!--/u;
const OTHER_HTML = /^ {0,3}<(?!!--)[a-z/?!]/iu;
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/u;

function closerFor(line: string): string | null {
    const isComment = COMMENT.test(line) && !line.includes("-->");
    return FENCE.exec(line)?.[1] ?? (isComment ? "-->" : null);
}

function doesClose(line: string, closer: string): boolean {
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
    let isAfterItem = false;
    for (const line of markdown.split(/\r\n?|\n/u)) {
        if (closer !== null) {
            closer = doesClose(line, closer) ? null : closer;
            continue;
        }
        closer = closerFor(line);
        // An indented one may belong to the list item, and end with it.
        const isMaybeInItem = closer !== null && isAfterItem && line.startsWith(" ");
        if (isMaybeInItem || OTHER_HTML.test(line)) {
            return null;
        }
        isAfterItem ||= LIST_ITEM.test(line);
    }
    return closer;
}
