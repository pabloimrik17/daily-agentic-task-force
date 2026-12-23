// What CommonMark still holds open at the end of a text, and the line that closes it.

interface Open {
    closer: string;
    endsOn: (line: string) => boolean;
}

// A backtick fence opens only when the rest of its line holds no backtick: ```code``` is a code span.
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/u;
const FENCE_END = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
const COMMENT = /^ {0,3}<!--/u;
// The tags whose block runs to an end tag, across blank lines: a fence marker in one is only text.
const RAW_TAG = /^ {0,3}<(pre|script|style|textarea)(?=[\s>]|$)/iu;
const RAW_TAG_END = /<\/(?:pre|script|style|textarea)>/iu;
// Up to the column where the item's content starts.
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: {1,4}(?=[^ ])| |$)/u;

function htmlBlock(line: string): Open | null {
    if (COMMENT.test(line)) {
        return { closer: "-->", endsOn: (next) => next.includes("-->") };
    }
    const tag = RAW_TAG.exec(line)?.[1];
    return tag === undefined
        ? null
        : { closer: `</${tag}>`, endsOn: (next) => RAW_TAG_END.test(next) };
}

// What is still open after `line`: an HTML block can end on the line that opens it, a fence cannot.
function openedBy(line: string): Open | null {
    const fence = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
        const endsOn = (next: string) => FENCE_END.exec(next)?.[1]?.startsWith(fence) === true;
        return { closer: fence, endsOn };
    }
    const block = htmlBlock(line);
    return block?.endsOn(line) === true ? null : block;
}

/** The line that closes the code fence or HTML block `markdown` ends inside, or null when none is open. */
export function closingLine(markdown: string): string | null {
    let open: Open | null = null;
    let itemColumn = 0; // where the content of the list item being read starts; 0 outside a list
    for (const line of markdown.split(/\r\n?|\n/u)) {
        if (open !== null) {
            open = open.endsOn(line) ? null : open;
            continue;
        }
        const indent = line.search(/\S/u);
        // What a list item holds ends with the item, so it is never open at the end.
        if (indent === -1 || (itemColumn > 0 && indent >= itemColumn)) {
            continue;
        }
        itemColumn = LIST_ITEM.exec(line)?.[0].length ?? 0;
        open = openedBy(line);
    }
    return open?.closer ?? null;
}
