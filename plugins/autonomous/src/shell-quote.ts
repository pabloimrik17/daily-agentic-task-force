// A value quoted as one shell word, for a string that is spliced into a shell command line.
export function shellQuote(value: string): string {
    return `'${value.replaceAll("'", "'\\''")}'`;
}
