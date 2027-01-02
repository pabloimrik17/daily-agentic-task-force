import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { BeadsConfig } from "../../config.ts";
import type { ExecResult } from "../../exec.ts";
import {
    beadsSync,
    cliBeadsSync,
    RETRY_PULL_TIMEOUT_MS,
    type BeadsSync,
    type PullResult,
    type PushResult,
    type SyncExecFactory,
    type SyncExecOptions,
} from "./beads-sync.ts";
import { runTriagePush } from "../triage-push.ts";
import { setUnpushed } from "../unpushed.ts";
import conflictsNone from "./fixtures/beads-conflicts-none.json";
import remotes from "./fixtures/beads-remotes.json";

const CONFIG: BeadsConfig = { enabled: true, directory: "/repo/.beads" };

interface Call {
    options: SyncExecOptions;
    args: string[];
}

function fake(handler: (args: string[]) => ExecResult): { sync: BeadsSync; calls: Call[] } {
    const calls: Call[] = [];
    const execFor: SyncExecFactory = (options) => async (args) => {
        calls.push({ options, args });
        return Promise.resolve(handler(args));
    };
    return { sync: beadsSync(execFor, CONFIG), calls };
}

const ok = (stdout: string): ExecResult => ({ ok: true, stdout });
const json = (value: unknown): ExecResult => ok(JSON.stringify(value));

const PULL = "dolt pull";
const CONFLICTS = "conflicts list --json";
const PUSH = "dolt push --no-adopt";

// The fake answers by the bd subcommand, so a test names what bd prints for each.
function byCommand(commands: Record<string, ExecResult>) {
    return (args: string[]): ExecResult => {
        const found = commands[args.join(" ")];
        if (found === undefined) {
            throw new Error(`unexpected bd ${args.join(" ")}`);
        }
        return found;
    };
}

describe("beadsSync.remotes", () => {
    it("is false when the database has no remote, asked in the Beads directory with the listing limit", async () => {
        const { sync, calls } = fake(() => json([]));
        expect(await sync.remotes()).toEqual({ ok: true, value: false });
        expect(calls).toEqual([
            {
                options: { timeoutMs: 30_000, cwd: "/repo/.beads", env: { BEADS_DIR: "" } },
                args: ["dolt", "remote", "list", "--json"],
            },
        ]);
    });

    it("is true when the database has a remote", async () => {
        const { sync } = fake(() => json(remotes));
        expect(await sync.remotes()).toEqual({ ok: true, value: true });
    });

    it("reports a failed listing with the command", async () => {
        const { sync } = fake(() => ({ ok: false, error: "bd failed: boom" }));
        expect(await sync.remotes()).toEqual({
            ok: false,
            error: "bd dolt remote list --json: bd failed: boom",
        });
    });

    it("reports a listing that is not JSON, or not a list", async () => {
        expect(await fake(() => ok("not json")).sync.remotes()).toMatchObject({
            ok: false,
            error: expect.stringContaining(
                "bd dolt remote list --json: output is not valid JSON",
            ) as string,
        });
        expect(await fake(() => json({ remotes: [] })).sync.remotes()).toMatchObject({
            ok: false,
            error: expect.stringContaining("output does not match the expected shape") as string,
        });
    });
});

describe("beadsSync.pull", () => {
    const clean = { [PULL]: ok(""), [CONFLICTS]: json(conflictsNone) };

    it("pulls with the CLI limit, then checks for conflicts, in the Beads directory", async () => {
        const { sync, calls } = fake(byCommand(clean));
        const pulled: PullResult = await sync.pull();
        expect(pulled).toEqual({ ok: true });
        expect(calls).toEqual([
            {
                options: {
                    timeoutMs: 120_000,
                    cwd: "/repo/.beads",
                    env: { BEADS_DIR: "" },
                    keepOutputOnExit: true,
                },
                args: ["dolt", "pull"],
            },
            {
                options: { timeoutMs: 30_000, cwd: "/repo/.beads", env: { BEADS_DIR: "" } },
                args: ["conflicts", "list", "--json"],
            },
        ]);
    });

    it("gives the pull the limit it is asked for, and the conflict check its own", async () => {
        const { sync, calls } = fake(byCommand(clean));
        await sync.pull(RETRY_PULL_TIMEOUT_MS);
        expect(RETRY_PULL_TIMEOUT_MS).toBe(60_000);
        expect(calls.map((call) => call.options.timeoutMs)).toEqual([60_000, 30_000]);
    });

    it("reports a failed pull as a pull failure and checks no conflict", async () => {
        const { sync, calls } = fake(
            byCommand({ [PULL]: { ok: false, error: "bd failed: no remote" } }),
        );
        expect(await sync.pull()).toEqual({
            ok: false,
            kind: "pull",
            error: "bd dolt pull: bd failed: no remote",
        });
        expect(calls).toHaveLength(1);
    });

    // What bd 1.3.4 prints for a collision it declines to settle; `bd conflicts list` then says 0.
    const MERGE_CONFLICT_STDERR =
        "Error: merge conflicts in issues require operator resolution; merge aborted and working set restored";

    it.each<[string, ExecResult]>([
        ["stderr", { ok: false, error: `bd failed: ${MERGE_CONFLICT_STDERR}` }],
        [
            "stdout alone",
            {
                ok: false,
                error: "bd failed: exit status 1",
                exit: { code: 1, stdout: `${MERGE_CONFLICT_STDERR}\n` },
            },
        ],
    ])(
        "reports a pull that fails on a merge conflict in %s as an unresolved conflict",
        async (_name, failed) => {
            const { sync, calls } = fake(byCommand({ [PULL]: failed }));
            expect(await sync.pull()).toEqual({
                ok: false,
                kind: "conflict",
                error: `bd dolt pull: ${failed.ok ? "" : failed.error}`,
            });
            expect(calls).toHaveLength(1);
        },
    );

    // What bd 1.3.4 prints when an earlier merge left a conflict in the working set: it refuses
    // to pull before merging anything, so the conflict is still there.
    it("reports a pull refused because the working set holds a conflict as an unresolved conflict", async () => {
        const refused: ExecResult = {
            ok: false,
            error: "bd failed: Error: commit pending before pull: dolt commit: Error 1105: error: the table(s) issues are in conflict: write commit result indeterminate",
            exit: { code: 1, stdout: "Pulling from Dolt remote...\n" },
        };
        const { sync, calls } = fake(byCommand({ [PULL]: refused }));
        expect(await sync.pull()).toEqual({
            ok: false,
            kind: "conflict",
            error: `bd dolt pull: ${refused.error}`,
        });
        expect(calls).toHaveLength(1);
    });

    it("reports a pull that times out as a pull failure", async () => {
        const { sync } = fake(
            byCommand({ [PULL]: { ok: false, error: "bd timed out after 60 s" } }),
        );
        expect(await sync.pull(60_000)).toEqual({
            ok: false,
            kind: "pull",
            error: "bd dolt pull: bd timed out after 60 s",
        });
    });

    it("reports a conflict count above 0 as an unresolved conflict", async () => {
        const { sync } = fake(
            byCommand({
                [PULL]: ok(""),
                [CONFLICTS]: json({ ...conflictsNone, conflicts: 2, tables: [{ name: "issues" }] }),
            }),
        );
        expect(await sync.pull()).toEqual({
            ok: false,
            kind: "conflict",
            error: "a conflict is unresolved after the pull: 2 in bd conflicts list --json",
        });
    });

    it("reports a conflict check that fails as unchecked, keeping bd's text", async () => {
        const { sync } = fake(
            byCommand({
                [PULL]: ok(""),
                [CONFLICTS]: { ok: false, error: "bd failed: database is locked" },
            }),
        );
        expect(await sync.pull()).toEqual({
            ok: false,
            kind: "unchecked",
            error: "bd conflicts list --json: bd failed: database is locked; a conflict is treated as unresolved",
        });
    });

    it.each([
        ["not JSON", "conflicts: none"],
        ["nothing", ""],
        ["JSON without a count", "{}"],
        ["a count that is not a number", '{"conflicts":"0"}'],
        ["a list", "[]"],
    ])("reports a conflict check printing %s as unchecked", async (_name, output) => {
        const { sync } = fake(byCommand({ [PULL]: ok(""), [CONFLICTS]: ok(output) }));
        expect(await sync.pull()).toMatchObject({
            ok: false,
            kind: "unchecked",
            error: expect.stringContaining("a conflict is treated as unresolved") as string,
        });
    });
});

describe("beadsSync with a time limit from the caller", () => {
    it.each([
        [5000, [5000, 5000]],
        [600_000, [30_000, 225_000]],
    ])(
        "only shortens the limits of the listing and of the push, given %i ms",
        async (given, limits) => {
            const { sync, calls } = fake((args) => (args[1] === "remote" ? json(remotes) : ok("")));
            await sync.remotes(given);
            await sync.push(given);
            expect(calls.map((call) => call.options.timeoutMs)).toEqual(limits);
        },
    );

    it("bounds the conflict check of a pull by what is left", async () => {
        const { sync, calls } = fake(
            byCommand({ [PULL]: ok(""), [CONFLICTS]: json(conflictsNone) }),
        );
        expect(await sync.pull(60_000, () => 7000)).toEqual({ ok: true });
        expect(calls.map((call) => call.options.timeoutMs)).toEqual([60_000, 7000]);
    });

    it("asks the push to fail on a late exit when the factory is asked to", async () => {
        const options: SyncExecOptions[] = [];
        const execFor: SyncExecFactory = (given) => async () => {
            options.push(given);
            return Promise.resolve(ok(""));
        };
        await beadsSync(execFor, CONFIG, { failOnLateExit: true }).push();
        expect(options).toMatchObject([{ failOnLateExit: true }]);
    });

    it("leaves the pull unchecked, and starts no check, when nothing is left", async () => {
        const { sync, calls } = fake(byCommand({ [PULL]: ok("") }));
        expect(await sync.pull(60_000, () => 0)).toEqual({
            ok: false,
            kind: "unchecked",
            error: "the time ran out before bd conflicts list --json; a conflict is treated as unresolved",
        });
        expect(calls).toHaveLength(1);
    });
});

describe("beadsSync with a remote not named origin", () => {
    // bd 1.3.4 pulls from and pushes to `origin` unless `--remote` names another one, and with a
    // single remote named `backup` both fail with "remote 'origin' not found"; with
    // `--remote backup` both succeed.
    it("pulls from and pushes to the database's only remote", async () => {
        const { sync, calls } = fake((args) =>
            json(args[1] === "remote" ? [{ name: "backup", url: "file:///r" }] : conflictsNone),
        );
        expect(await sync.remotes()).toEqual({ ok: true, value: true });
        await sync.pull();
        await sync.push();
        expect(calls.map((call) => call.args.join(" "))).toEqual([
            "dolt remote list --json",
            "dolt pull --remote backup",
            "conflicts list --json",
            "dolt push --no-adopt --remote backup",
        ]);
    });
});

describe("beadsSync.push", () => {
    it("pushes with no adoption, in the Beads directory, with the push limit and the integrity check's", async () => {
        const { sync, calls } = fake(byCommand({ [PUSH]: ok("Push complete.") }));
        const pushed: PushResult = await sync.push();
        expect(pushed).toEqual({ ok: true });
        expect(calls).toEqual([
            {
                options: {
                    timeoutMs: 225_000,
                    cwd: "/repo/.beads",
                    env: { BEADS_DIR: "", BEADS_FSCK_TIMEOUT: "180s" },
                    keepOutputOnExit: true,
                },
                args: ["dolt", "push", "--no-adopt"],
            },
        ]);
    });

    it.each<[string, ExecResult]>([
        [
            "stderr",
            { ok: false, error: "bd failed: Updates were rejected because the remote has work" },
        ],
        ["stderr in other case", { ok: false, error: "bd failed: UPDATES WERE REJECTED" }],
        [
            "stdout alone",
            {
                ok: false,
                error: "bd failed: exit status 1",
                exit: { code: 1, stdout: "error: Updates were rejected\n" },
            },
        ],
    ])("reports a push rejected on %s as behind", async (_name, result) => {
        const { sync } = fake(byCommand({ [PUSH]: result }));
        expect(await sync.push()).toMatchObject({ ok: false, behind: true });
    });

    it("reports any other failure as not behind, with the command", async () => {
        const { sync } = fake(
            byCommand({ [PUSH]: { ok: false, error: "bd failed: remote unreachable" } }),
        );
        expect(await sync.push()).toEqual({
            ok: false,
            behind: false,
            error: "bd dolt push --no-adopt: bd failed: remote unreachable",
        });
    });

    it("reports a push that times out as not behind", async () => {
        const { sync } = fake(
            byCommand({ [PUSH]: { ok: false, error: "bd timed out after 225 s" } }),
        );
        expect(await sync.push()).toEqual({
            ok: false,
            behind: false,
            error: "bd dolt push --no-adopt: bd timed out after 225 s",
        });
    });

    it("a remote removed after the listing is a no remote, not a push that completed", async () => {
        const state = mkdtempSync(join(tmpdir(), "autonomous-no-remote-race-"));
        try {
            await setUnpushed(state, new Date("2026-10-17T09:00:00Z"));
            const { sync } = fake(
                byCommand({
                    "dolt remote list --json": json(remotes),
                    [PUSH]: ok("No remote is configured \u{2014} skipping.\n"),
                }),
            );
            const report = await runTriagePush(
                { state, beads: () => ({ ok: true, sync }) },
                new Date("2026-10-17T09:00:00Z"),
            );
            expect(report.outcome).toBe("no remote");
        } finally {
            rmSync(state, { recursive: true, force: true });
        }
    });
});

describe("beadsSync with the real exec", () => {
    // bd 1.3.4 picks the database from BEADS_DIR over the working directory, while the tracker's
    // `-C <directory>` overrides BEADS_DIR (repro/f1-real-bd.sh). The fake bd mimics that rule.
    it("asks the configured database, not one an inherited BEADS_DIR names", async () => {
        const bin = mkdtempSync(join(tmpdir(), "fake-bd-"));
        writeFileSync(
            join(bin, "bd"),
            `#!/bin/sh\nif [ -n "$BEADS_DIR" ]; then echo '[]'; else echo '[{"name":"origin"}]'; fi\n`,
            { mode: 0o755 },
        );
        const saved = { path: process.env.PATH, beadsDir: process.env.BEADS_DIR };
        process.env.PATH = `${bin}:${saved.path ?? ""}`;
        process.env.BEADS_DIR = "/another/repo/.beads";
        try {
            const sync = cliBeadsSync({ enabled: true, directory: bin });
            expect(await sync.remotes()).toEqual({ ok: true, value: true });
        } finally {
            process.env.PATH = saved.path;
            if (saved.beadsDir === undefined) {
                delete process.env.BEADS_DIR;
            } else {
                process.env.BEADS_DIR = saved.beadsDir;
            }
            rmSync(bin, { recursive: true, force: true });
        }
    });

    // A spawn whose working directory does not exist fails with ENOENT, as a missing binary does.
    it("names a Beads directory that does not exist, not a missing bd", async () => {
        const bin = mkdtempSync(join(tmpdir(), "fake-bd-"));
        writeFileSync(join(bin, "bd"), `#!/bin/sh\necho '[]'\n`, { mode: 0o755 });
        const missing = join(bin, "missing", ".beads");
        const saved = process.env.PATH;
        process.env.PATH = `${bin}:${saved ?? ""}`;
        try {
            const sync = cliBeadsSync({ enabled: true, directory: missing });
            expect(await sync.remotes()).toEqual({
                ok: false,
                error: `bd dolt remote list --json: the Beads directory ${missing} does not exist`,
            });
        } finally {
            process.env.PATH = saved;
            rmSync(bin, { recursive: true, force: true });
        }
    });

    it("still reports a bd that is not on PATH as missing", async () => {
        const directory = mkdtempSync(join(tmpdir(), "beads-dir-"));
        const saved = process.env.PATH;
        process.env.PATH = directory;
        try {
            const sync = cliBeadsSync({ enabled: true, directory });
            expect(await sync.remotes()).toEqual({
                ok: false,
                error: "bd dolt remote list --json: bd CLI not found on PATH",
            });
        } finally {
            process.env.PATH = saved;
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
