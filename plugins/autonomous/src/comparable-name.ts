export function comparableName(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[/_-]+/g, " ")
        .replace(/[^a-z0-9 ]+/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}
