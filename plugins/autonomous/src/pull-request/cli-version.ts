// The version of a forge's CLI, read from what it prints and compared with the oldest supported one.

/** The version `pattern` finds in `stdout`, or null; its three groups are the numbers. */
export function versionIn(stdout: string, pattern: RegExp): string | null {
    const match = pattern.exec(stdout);
    return match === null ? null : match.slice(1).join(".");
}

const parts = (version: string) => version.split(".").map(Number);

export function isOlder(version: string, minimum: string): boolean {
    const [found, needed] = [parts(version), parts(minimum)];
    const differing = found.findIndex((part, index) => part !== needed[index]);
    return differing !== -1 && (found[differing] ?? 0) < (needed[differing] ?? 0);
}
