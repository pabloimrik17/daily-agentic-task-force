// The hidden markers of the runner in a comment of Bitbucket, which may show an HTML comment instead
// of hiding it (design D6 of choose-forge-per-repository). There, a marker is a link reference
// definition, which no Markdown shows. Only a line that holds one marker and nothing else changes.
//
// A definition cannot follow a line of text at once, so writing puts an empty line on each side of
// it, always, also where there is one already. That is what lets reading take exactly those away.

const MARKER = /^( {0,3})<!-- (autonomous:(?:(?!-->).)*) -->(\s*)$/u;
const DEFINITION = /^( {0,3})\[\/\/\]: # \((autonomous:[^()\\]*)\)(\s*)$/u;

// What would end the definition's title early or change it, and the sign of the encoding itself.
const ENCODED: Record<string, string> = { "%": "%25", "(": "%28", ")": "%29", "\\": "%5C" };
const DECODED = Object.fromEntries(Object.entries(ENCODED).map(([plain, code]) => [code, plain]));

const encode = (text: string): string =>
    text.replaceAll(/[%()\\]/g, (plain) => ENCODED[plain] ?? plain);
const decode = (text: string): string =>
    text.replaceAll(/%(?:25|28|29|5C)/g, (code) => DECODED[code] ?? code);

export const toBitbucket = (text: string): string =>
    text
        .split("\n")
        .flatMap((line) => {
            const match = MARKER.exec(line);
            if (match === null) {
                return line;
            }
            const [, before = "", marker = "", after = ""] = match;
            const empty = line.endsWith("\r") ? "\r" : "";
            return [empty, `${before}[//]: # (${encode(marker)})${after}`, empty];
        })
        .join("\n");

const isEmpty = (line: string | undefined): boolean => line === "" || line === "\r";

/** The text that `toBitbucket` was given, also when Bitbucket trimmed the ends of the comment. */
export const fromBitbucket = (raw: string): string => {
    const lines = raw.split("\n");
    const kept: string[] = [];
    let start = 0; // the first line that no marker has taken yet
    for (const [index, line] of lines.entries()) {
        const match = DEFINITION.exec(line);
        if (match === null) {
            continue;
        }
        const [, before = "", marker = "", after = ""] = match;
        const above = lines.slice(start, index);
        kept.push(
            ...(isEmpty(above.at(-1)) ? above.slice(0, -1) : above),
            `${before}<!-- ${decode(marker)} -->${after}`,
        );
        start = index + 1 + (isEmpty(lines[index + 1]) ? 1 : 0);
    }
    return [...kept, ...lines.slice(start)].join("\n");
};
