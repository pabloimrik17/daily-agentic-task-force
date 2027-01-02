// Real Beads databases for a test: made under one temporary directory, with a local directory as the
// remote they share.

import { execFileSync } from "node:child_process";
import {
    accessSync,
    appendFileSync,
    constants,
    cpSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const isExecutable = (file: string): boolean => {
    try {
        accessSync(file, constants.X_OK);
        return true;
    } catch {
        return false;
    }
};

// Found without running it: `bd` started in this repository would open the person's own database.
export const installedBd = (process.env.PATH ?? "")
    .split(path.delimiter)
    .map((directory) => path.join(directory, "bd"))
    .find((file) => isExecutable(file));

// Stands in for `bd` on the PATH. Code under test that names a directory with `-C` keeps its own
// working directory, so this one moves there first and runs nothing outside the temporary root. The
// environment is made anew: in a git hook GIT_DIR names this repository, and `bd init` commits.
const guard = (installed: string, root: string): string => `#!/bin/sh
if [ "$1" = -C ]; then cd "$2" || exit 97; shift 2; fi
case "$(pwd -P)" in
    "${root}"/*) ;;
    *) echo "bd refused outside ${root}: $(pwd -P)" >&2; exit 97 ;;
esac
echo "$(basename "$(pwd -P)") $*" >> "${root}/events"
set -- "${installed}" "$@"
set -- BEADS_DIR= BEADS_FSCK_TIMEOUT="$BEADS_FSCK_TIMEOUT" BD_NON_INTERACTIVE=1 "$@"
exec env -i PATH="$PATH" HOME="${root}/home" "$@"
`;

// A home of its own has no opt-out, and bd sends usage metrics without one.
const NO_METRICS = "metrics:\n    disabled: true\n    endpoint: http://127.0.0.1:9\n";

const COMMITTER = "[user]\n    name = Test\n    email = test@example.com\n";

const INIT = ["init", "--prefix", "x", "--skip-agents", "--skip-hooks", "--non-interactive", "-q"];

export interface RealBeads {
    searchPath: string; // the PATH that has the guarded `bd` first
    directoryOf: (name: string) => string;
    init: (name: string) => void;
    copy: (from: string, to: string) => void; // takes a fraction of the time of another init
    share: (name: string, remote: string) => void; // gives it a new remote and pushes to it
    clone: (name: string, remote: string) => void;
    run: (name: string, ...args: string[]) => string;
    labels: (name: string) => Record<string, string[]>; // of each open task, sorted
    note: (event: string) => void;
    events: () => string[]; // each `bd` call as "<database> <arguments>", and what was noted, in order
    remove: () => void;
}

export const realBeads = (installed: string): RealBeads => {
    // macOS gives a temporary directory through a link, and bd answers with where it leads.
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "real-beads-")));
    const bin = path.join(root, "bin");
    const events = path.join(root, "events");
    const settings = path.join(root, "home", ".config", "bd");
    mkdirSync(bin);
    mkdirSync(settings, { recursive: true });
    writeFileSync(events, "");
    writeFileSync(path.join(settings, "config.yaml"), NO_METRICS);
    writeFileSync(path.join(root, "home", ".gitconfig"), COMMITTER);
    writeFileSync(path.join(bin, "bd"), guard(installed, root), { mode: 0o755 });

    const directoryOf = (name: string): string => path.join(root, name);
    const remoteOf = (name: string): string => `file://${path.join(root, "remotes", name)}`;
    const run = (name: string, ...args: string[]): string =>
        execFileSync(path.join(bin, "bd"), args, {
            cwd: directoryOf(name),
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
        });
    const checkPlace = (name: string): void => {
        const where = JSON.parse(run(name, "where", "--json")) as { database_path: string };
        if (!where.database_path.startsWith(`${directoryOf(name)}${path.sep}`)) {
            throw new Error(`the database of ${name} is not its own: ${where.database_path}`);
        }
    };

    return {
        searchPath: [bin, process.env.PATH].join(path.delimiter),
        directoryOf,
        init: (name): void => {
            mkdirSync(directoryOf(name));
            run(name, ...INIT);
            checkPlace(name);
        },
        copy: (from, to): void => {
            cpSync(directoryOf(from), directoryOf(to), { recursive: true });
            checkPlace(to);
        },
        share: (name, remote): void => {
            mkdirSync(path.join(root, "remotes", remote), { recursive: true });
            run(name, "dolt", "remote", "add", "origin", remoteOf(remote));
            run(name, "dolt", "push", "--no-adopt");
        },
        clone: (name, remote): void => {
            mkdirSync(directoryOf(name));
            run(name, ...INIT, "--remote", remoteOf(remote));
            checkPlace(name);
        },
        run,
        labels: (name): Record<string, string[]> => {
            const listed = JSON.parse(run(name, "list", "--json", "--limit", "0")) as {
                id: string;
                labels?: string[];
            }[];
            return Object.fromEntries(listed.map(({ id, labels = [] }) => [id, labels.toSorted()]));
        },
        note: (event): void => {
            appendFileSync(events, `${event}\n`);
        },
        events: () => readFileSync(events, "utf8").split("\n").filter(Boolean),
        remove: (): void => {
            rmSync(root, { recursive: true, force: true });
        },
    };
};
