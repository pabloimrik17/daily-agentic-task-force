// A value quoted as one shell word, for a string that is spliced into a shell command line.
export function shellQuote(value: string): string {
    return `'${value.replaceAll("'", "'\\''")}'`;
}

// The same for a line that a person reads: quoted only when a character needs it.
export function shellWord(value: string): string {
    return /^[\w.:/=@-]+$/.test(value) ? value : shellQuote(value);
}
