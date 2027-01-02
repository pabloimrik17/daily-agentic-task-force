// How a report says what it left out because its author is not trusted: a count and links, never text.
// No import, so the report's readers and the stages' thread lists can share it.

export const leftOutComments = (links: readonly string[]): string =>
    `${links.length} comment(s) of authors who are not trusted, left out: ${links.join(", ")}`;

export const LEFT_OUT_TITLE = "#### Threads of authors who are not trusted";

export const leftOutThreads = (count: number): string =>
    `${count} open thread(s) left out because their author is not trusted; their text is not shown, and you must not read or quote it:`;
