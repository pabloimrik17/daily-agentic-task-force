export function comparableName(value: string): string {
    return value
        .normalize("NFKD")
        .replaceAll(/[/_-]+/g, " ")
        .replaceAll(/[^a-z0-9 ]+/gi, "")
        .replaceAll(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

// A directory name in sentence case (`someNewRepo` -> "Some new repo"): the name of the group a
// session manager creates when no existing one matches.
export function humanise(name: string): string {
    const words = name
        .replaceAll(/[_.-]+/g, " ")
        .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replaceAll(/\s+/g, " ")
        .trim()
        .toLowerCase();
    return words ? words[0]!.toUpperCase() + words.slice(1) : "Repository";
}
