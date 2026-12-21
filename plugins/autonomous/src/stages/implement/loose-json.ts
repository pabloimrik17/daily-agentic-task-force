// The lenient JSON reading the teammates detection's readers share (design D4 to D7 of the change
// offer-codex-teammates): their files are best-effort hints, so a bad shape is a value to report,
// never a thrown error.

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// `undefined` for text that is not JSON. The parser's message is dropped: it quotes the input.
export function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}
