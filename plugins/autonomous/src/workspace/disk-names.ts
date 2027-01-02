// How the disk spells a path. Git takes two names for one when they differ in the case of ASCII letters,
// while a disk may also take `é` for `É`, `ß` for `ss` or one way to write an accent for another. So the
// disk is asked which of its entries a name is.

import { lstat, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

// Two paths are one when `onDisk` and then `folded` make them the same.
export interface Names {
    onDisk: (path: string) => Promise<string[]>;
    folded: (path: string) => string;
}

// Git's own, without a look at the disk.
export const GIT_NAMES: Names = {
    onDisk: (path) => Promise.resolve([path]),
    folded: (path) => path.toLowerCase(),
};

// For a path that the disk spelled: Git may write its accents another way
// (`core.precomposeunicode`), and the index may have its letters in another case.
const folded = (path: string) => path.normalize("NFC").toLowerCase();

const lettersOf = (name: string) => folded(name).toUpperCase(); // `ß` becomes `SS`, as on the disk

interface Entries {
    names: ReadonlySet<string>;
    byLetters: ReadonlyMap<string, string[]>;
}

async function entriesOf(directory: string): Promise<Entries> {
    const names = await readdir(directory).catch(() => []);
    const byLetters = new Map<string, string[]>();
    for (const name of names) {
        const letters = lettersOf(name);
        byLetters.set(letters, [...(byLetters.get(letters) ?? []), name]);
    }
    return { names: new Set(names), byLetters };
}

// Null also for what cannot be read.
async function identityOf(path: string): Promise<string | null> {
    const found = await lstat(path, { bigint: true }).catch(() => null);
    return found === null ? null : `${found.dev}:${found.ino}`;
}

// The entry of `directory` that is `name` for the disk. Hard links are one file under several names: the
// one that reads like `name` is meant or, when none does, any of them may be.
async function namesFor(
    directory: string,
    name: string,
    { names, byLetters }: Entries,
): Promise<string[]> {
    if (names.has(name)) {
        return [name];
    }
    const wanted = await identityOf(join(directory, name));
    const same = async (candidates: string[]) => {
        const identities = await Promise.all(
            candidates.map((entry) => identityOf(join(directory, entry))),
        );
        return candidates.filter((_, index) => wanted !== null && identities[index] === wanted);
    };
    const alike = await same(byLetters.get(lettersOf(name)) ?? []);
    const found = alike.length > 0 ? alike : await same([...names]);
    return found.length > 0 ? found : [name];
}

function remembered<T>(read: (key: string) => Promise<T>): (key: string) => Promise<T> {
    const answers = new Map<string, Promise<T>>();
    return (key) => {
        const answer = answers.get(key) ?? read(key);
        answers.set(key, answer);
        return answer;
    };
}

// Gives a path under `root` as the disk spells it; several only for hard links that nothing tells apart.
// What is not there, or is in a directory that cannot be listed, keeps its spelling. The answer is a name
// to compare or to give to Git, not a path to open: an accent takes more bytes decomposed, so the path
// that was asked can be reached where this one is too long for the system.
export function namesUnder(root: string): Names {
    const entries = remembered((directory) => entriesOf(join(root, directory)));
    const onDisk = remembered(async (path: string): Promise<string[]> => {
        if (path === ".") {
            return [path];
        }
        const parent = dirname(path);
        const [directory = parent] = await onDisk(parent); // a directory has one name
        const names = await namesFor(join(root, parent), basename(path), await entries(parent));
        return names.map((name) => join(directory, name));
    });
    return { onDisk, folded };
}
