export function comparableName(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[/_-]+/g, " ")
        .replace(/[^a-z0-9 ]+/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

// A directory name in sentence case (`someNewRepo` -> "Some new repo"): the name of the group a
// session manager creates when no existing one matches (spec stage-sessions, "Session placement").
export function humanise(name: string): string {
    const words = name
        .replace(/[_.-]+/g, " ")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    return words ? words[0]!.toUpperCase() + words.slice(1) : "Repository";
}
