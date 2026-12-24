import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import type { CopyResult, HostRunResult } from "./contract.ts";
import { PRELUDE, rexHostContract } from "./rex.ts";

// Session, block and not-found shapes recorded from Rex on 2026-12-19, ids and host names
// replaced. The texts of a failed `rex cp` and of `wait --for` giving up were not observed:
// those fixtures are assumed.
const LABEL = "host-a";
const GLOBAL = ["--autostart=false", "--color", "never", "-S", LABEL];
const MACHINE = "loop-box";
const SESSION_LABEL = "⌂ autonomous · desde loop-box";
const SESSION = "session:01a2f1c0-77aa-7a44-b7be-491d6c209cfc";
const SECOND_SESSION = "session:01a2f1c0-88bb-7a44-b7be-491d6c209cfc";
const BLOCK = "block:01a2f1c1-1a2b-77cc-a0b4-d98242775d10";
const RM_BLOCK = "block:01a2f1c1-9f8e-77cc-a0b4-d98242775d10";
const ID = "0b9c3e3a-6f1d-4c2e-9a57-2d8e4f1b7c60";
const DIR = `.cache/autonomous-hosts/${ID}`;
const PROBE = ["claude", "plugin", "list", "--json"];

// What Rex prints when it cannot reach a host: several lines, exit 4.
const UNREACHABLE: ExecResult = {
    ok: false,
    error: [
        "rex failed: Error: connecting to Rex server: probing https://host-a: connecting to API control: failed to WebSocket dial: dial tcp: lookup host-a: no such host",
        "probing https://host-a:7297: connecting to API control: failed to WebSocket dial: dial tcp: lookup host-a: no such host",
    ].join("\n"),
};

// What Rex prints for a known host whose network is gone (Tailscale off), exit 4.
const HOST_AWAY: ExecResult = {
    ok: false,
    error: [
        `rex failed: Error: host "${LABEL}" could not be reached:`,
        '  https://host-a.invalid: https://host-a.invalid: connecting to API control: failed to WebSocket dial: failed to send handshake request: Get "https://host-a.invalid/api/control": dial tcp: lookup host-a.invalid: no such host',
    ].join("\n"),
};

// A target already closed when `wait` started.
const WAIT_NOT_FOUND: ExecResult = {
    ok: false,
    error: `rex failed: Error: block or window target "${BLOCK}" not found`,
};

const CLOSE_NOT_FOUND: ExecResult = {
    ok: false,
    error: `rex failed: Error: stream response "control-3" failed: block not found: ${BLOCK} (status=404 code=not_found)`,
};

// What `wait` answers for a block that closes while it is attached. Rex itself prints the id cut
// to an ellipsis and its last six characters.
function waitClosed(block: string): ExecResult {
    return { ok: false, error: `rex failed: Error: block …${block.slice(-6)} closed` };
}

// The text of a kill of a session already gone was not observed: assumed.
const KILL_NOT_FOUND: ExecResult = {
    ok: false,
    error: `rex failed: Error: session not found: ${SESSION} (status=404 code=not_found)`,
};

const KILL_FAILED: ExecResult = { ok: false, error: "rex failed: Error: 500 internal" };

const OK: ExecResult = { ok: true, stdout: "" };

interface Files {
    out?: string;
    err?: string;
    code?: string;
}

interface Host {
    files?: Files; // what the command left in its directory
    create?: ExecResult; // a `session.create` reply that replaces the server's own
    kill?: ExecResult;
    wait?: (block: string) => ExecResult;
    copy?: ExecResult | (() => ExecResult); // a `rex cp` reply that replaces the server's own
    block?: (index: number) => ExecResult | undefined; // a `session.new_block` reply, by the block's order
    close?: (block: string) => ExecResult;
}

function json(value: unknown): ExecResult {
    return { ok: true, stdout: JSON.stringify(value) };
}

function words(args: string[]): string[] {
    return args
        .slice(GLOBAL.length)
        .filter((word, index, all) => word !== "-s" && all[index - 1] !== "-s");
}

function payload(args: string[]): unknown {
    return JSON.parse(args.at(-1)!);
}

function clock() {
    let time = 0;
    return {
        now: () => time,
        advance: (ms: number) => {
            time += ms;
        },
    };
}

// A Rex server on `host-a` that hands out a new session on each `session.create` and whose blocks
// close as soon as their shell exits: `wait` reports them not found. `rex cp` copies all the
// files or none.
function server(host: Host = {}) {
    const calls: string[][] = [];
    const timeouts: number[] = [];
    const sessions = [SESSION, SECOND_SESSION];
    const blocks = [BLOCK, RM_BLOCK];
    let created = 0;
    let next = 0;
    async function copy(args: string[]): Promise<ExecResult> {
        if (host.copy !== undefined) {
            return typeof host.copy === "function" ? host.copy() : host.copy;
        }
        const files = host.files ?? {};
        if (files.code === undefined) {
            return { ok: false, error: `rex failed: Error: :${DIR}/code: no such file` };
        }
        const local = args.at(-1)!;
        await mkdir(local, { recursive: true });
        for (const name of ["out", "err", "code"] as const) {
            const content = files[name];
            if (content !== undefined) {
                await writeFile(join(local, name), content);
            }
        }
        return OK;
    }
    const methods: Record<string, (args: string[]) => ExecResult> = {
        "session.create": () => {
            const id = sessions[created] ?? "session:unexpected";
            created += 1;
            return host.create ?? json({ session_id: id });
        },
        "session.new_block": () => {
            const index = next;
            next += 1;
            return host.block?.(index) ?? json({ block_id: blocks[index % blocks.length]! });
        },
        "block.close": (args) => {
            const { block_id: block } = payload(args) as { block_id: string };
            return host.close?.(block) ?? OK;
        },
    };
    function wait(args: string[]): ExecResult {
        return host.wait === undefined ? WAIT_NOT_FOUND : host.wait(args.at(-3)!);
    }
    function api(args: string[]): ExecResult {
        const reply = methods[words(args)[2] ?? ""];
        return reply === undefined ? OK : reply(args);
    }
    const commands: Record<string, (args: string[]) => ExecResult | Promise<ExecResult>> = {
        cp: copy,
        wait,
        api,
        kill: () => host.kill ?? OK,
    };
    async function answer(args: string[]): Promise<ExecResult> {
        const command = commands[words(args)[0] ?? ""];
        return command === undefined ? OK : command(args);
    }
    const exec = (timeoutMs: number): Exec => {
        return (args) => {
            calls.push(args);
            timeouts.push(timeoutMs);
            return answer(args);
        };
    };
    return { exec, calls, timeouts };
}

function contract(host: ReturnType<typeof server>, time = clock()) {
    return rexHostContract(host.exec, time, () => ID, MACHINE);
}

function reasonOf(result: HostRunResult | CopyResult): string {
    return "reason" in result ? result.reason : "";
}

function method(args: string[]): string {
    return words(args).slice(0, 3).join(" ");
}

function scripts(calls: string[][]): string[] {
    return calls
        .filter((args) => method(args) === "api call session.new_block")
        .map((args) => (payload(args) as { options: { command: string[] } }).options.command)
        .map((command) => {
            expect(command.slice(0, 2)).toEqual(["sh", "-c"]);
            return command[2]!;
        });
}

function created(calls: string[][]): string[] {
    return calls
        .filter((args) => method(args) === "api call session.create")
        .map((args) => (payload(args) as { label: string }).label);
}

function killed(calls: string[][]): string[] {
    return calls.filter((args) => words(args)[0] === "kill").map((args) => args.at(-1)!);
}

function closed(calls: string[][]): string[] {
    return calls
        .filter((args) => method(args) === "api call block.close")
        .map((args) => (payload(args) as { block_id: string }).block_id);
}

describe("rexHostContract", () => {
    describe("The host contract", () => {
        it("runs a command on the host through Rex and returns its exit code and output", async () => {
            const host = server({ files: { out: '{"plugins":[]}\n', err: "", code: "0\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({ kind: "succeeded", stdout: '{"plugins":[]}\n', stderr: "" });
            for (const args of host.calls) {
                expect(args.slice(0, GLOBAL.length)).toEqual(GLOBAL);
            }
            expect(scripts(host.calls)[0]).toBe(
                `${PRELUDE} d="$HOME/${DIR}"; mkdir -p "$d"; 'claude' 'plugin' 'list' '--json' >"$d/out" 2>"$d/err"; echo $? >"$d/code"`,
            );
        });

        it("lists no session and leaves the host's others alone: it only creates and kills its own", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const used = host.calls.map((args) => method(args));
            for (const word of [
                "ls",
                "new",
                "session.list",
                "session.new_window",
                "session.close",
            ]) {
                expect(used.some((call) => call.split(" ").includes(word))).toBe(false);
            }
            expect(created(host.calls)).toHaveLength(1);
            expect(killed(host.calls)).toEqual([SESSION]);
        });
    });

    describe("No visible block on a host", () => {
        it("places no block in a window and creates no block outside the session's API", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            for (const args of host.calls) {
                const used = words(args);
                expect(used[0]).not.toBe("run");
                expect(used[0]).not.toBe("split");
                expect(used.slice(0, 2)).not.toEqual(["window", "new"]);
                expect(used).not.toContain("session.move_block");
                expect(used).not.toContain("session.list");
            }
            for (const args of host.calls.filter(
                (call) => method(call) === "api call session.new_block",
            )) {
                expect(Object.keys(payload(args) as object).sort()).toEqual(["flavor", "options"]);
            }
        });

        it("creates its own session with no window, labelled with the loop's machine", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const create = host.calls.find((args) => method(args) === "api call session.create");
            expect(payload(create!)).toEqual({ label: SESSION_LABEL, initial_windows: [] });
            expect(host.calls.indexOf(create!)).toBe(0);
        });

        it("names the machine by the short form of its hostname when none is given", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await rexHostContract(host.exec, clock(), () => ID).run(LABEL, PROBE, 60_000);

            const [label] = created(host.calls);
            expect(label).toMatch(/^⌂ autonomous · desde [^.\s]+$/);
        });

        it("passes the session to the command's block, to wait and to the removal block", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const blocks = host.calls.filter(
                (args) => method(args) === "api call session.new_block",
            );
            expect(blocks).toHaveLength(2);
            for (const args of blocks) {
                expect(args.slice(GLOBAL.length, GLOBAL.length + 4)).toEqual([
                    "api",
                    "call",
                    "-s",
                    SESSION,
                ]);
            }
            const waits = host.calls.filter((args) => words(args)[0] === "wait");
            expect(waits).toHaveLength(2);
            expect(waits[0]!.slice(GLOBAL.length)).toEqual([
                "wait",
                "-s",
                SESSION,
                BLOCK,
                "--for",
                "60s",
            ]);
            expect(waits[1]!.slice(GLOBAL.length, GLOBAL.length + 3)).toEqual([
                "wait",
                "-s",
                SESSION,
            ]);
        });

        it("kills the session at the end, after the removal, and closes no block", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            expect(host.calls.at(-1)!.slice(GLOBAL.length)).toEqual(["kill", SESSION]);
            expect(killed(host.calls)).toEqual([SESSION]);
            expect(closed(host.calls)).toEqual([]);
        });

        it("kills the session when the command failed", async () => {
            const host = server({ files: { out: "", err: "no\n", code: "1\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("failed");
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("kills the session when the copy fails", async () => {
            const host = server({
                copy: { ok: false, error: "rex failed: Error: :a: no such file" },
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("creates a session for each run and kills each one", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });
            const hosts = contract(host);

            await hosts.run(LABEL, PROBE, 60_000);
            await hosts.run(LABEL, PROBE, 60_000);

            expect(created(host.calls)).toEqual([SESSION_LABEL, SESSION_LABEL]);
            expect(killed(host.calls)).toEqual([SESSION, SECOND_SESSION]);
            const second = host.calls.filter(
                (args) => method(args) === "api call session.new_block",
            );
            expect(second.at(-1)!.slice(GLOBAL.length + 2, GLOBAL.length + 4)).toEqual([
                "-s",
                SECOND_SESSION,
            ]);
        });

        it("starts every command's script with the prelude, once", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const [command] = scripts(host.calls);
            expect(command!.startsWith(PRELUDE)).toBe(true);
            expect(command!.split(PRELUDE)).toHaveLength(2);
        });

        it("finds `claude` in ~/.local/bin and `bun` in ~/.bun/bin first, with a bare PATH", async () => {
            const home = await mkdtemp(join(tmpdir(), "rex-prelude-"));
            try {
                for (const [dir, name, mark] of [
                    [".local/bin", "claude", "claude-local"],
                    [".local/bin", "bun", "bun-local"],
                    [".bun/bin", "bun", "bun-own"],
                ] as const) {
                    await mkdir(join(home, dir), { recursive: true });
                    await writeFile(join(home, dir, name), `#!/bin/sh\necho ${mark}\n`);
                    await chmod(join(home, dir, name), 0o755);
                }
                const host = server({ files: { out: "", err: "", code: "0\n" } });
                await contract(host).run(LABEL, ["claude"], 60_000);

                await promisify(execFile)("/bin/sh", ["-c", scripts(host.calls)[0]!], {
                    env: { HOME: home, PATH: "/usr/bin:/bin" },
                });

                expect(await readFile(join(home, DIR, "out"), "utf8")).toBe("claude-local\n");
                const bun = await promisify(execFile)("/bin/sh", ["-c", `${PRELUDE} bun`], {
                    env: { HOME: home, PATH: "/usr/bin:/bin" },
                });
                expect(bun.stdout).toBe("bun-own\n");
            } finally {
                await rm(home, { recursive: true, force: true });
            }
        });

        it("quotes every word of the command as one shell word", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, ["echo", "it's", "a b"], 60_000);

            expect(scripts(host.calls)[0]).toContain(`'echo' 'it'\\''s' 'a b' >"$d/out"`);
        });
    });

    describe("The answer of a command", () => {
        it("copies the three files back from the work directory under the host's home, in the call's session", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const copy = host.calls.find((args) => words(args)[0] === "cp")!;
            expect(copy.slice(GLOBAL.length, -1)).toEqual([
                "cp",
                "-s",
                SESSION,
                `:${DIR}/out`,
                `:${DIR}/err`,
                `:${DIR}/code`,
            ]);
            expect(copy.at(-1)!.endsWith("/")).toBe(true);
        });

        it("returns a JSON line longer than the terminal's width whole", async () => {
            const line = JSON.stringify({ plugins: [{ name: "x".repeat(3_000) }] });
            const host = server({ files: { out: `${line}\n`, err: "", code: "0\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({ kind: "succeeded", stdout: `${line}\n`, stderr: "" });
        });

        it("returns the exit code from its file when the block closed before the wait", async () => {
            const host = server({
                files: { out: "done\n", err: "", code: "7\n" },
                wait: () => WAIT_NOT_FOUND,
            });

            const result = await contract(host).run(LABEL, ["sh", "-c", "exit 7"], 60_000);

            expect(result).toEqual({ kind: "failed", code: 7, stdout: "done\n", stderr: "" });
        });

        it("returns exit code 1 and the message a failed command printed to standard error", async () => {
            const host = server({ files: { out: "", err: "no login\n", code: "1\n" } });

            const result = await contract(host).run(LABEL, ["claude", "auth", "status"], 60_000);

            expect(result).toEqual({ kind: "failed", code: 1, stdout: "", stderr: "no login\n" });
        });

        it("fails when the block ended without an exit code file, and says so", async () => {
            const host = server({ files: { out: "" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("host-a: run claude: the exit code file is missing");
        });

        it("fails when the exit code file came back without the output file", async () => {
            const host = server({ files: { err: "", code: "0\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: run claude: rex cp did not copy back out",
            });
        });

        it("fails when the exit code file holds no exit code", async () => {
            const host = server({ files: { out: "", err: "", code: "\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("not an exit code");
        });

        it("removes the files with a second detached block, which it waits for", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            expect(scripts(host.calls)[1]).toBe(`d="$HOME/${DIR}"; rm -rf "$d"`);
            const waits = host.calls.filter((args) => words(args)[0] === "wait");
            expect(waits.map((args) => args.at(-3))).toEqual([BLOCK, RM_BLOCK]);
        });

        it("creates the command's block interactive, and the cleanup's block not", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const interactive = host.calls
                .filter((args) => method(args) === "api call session.new_block")
                .map((args) => (payload(args) as { options: object }).options)
                .map((options) => "interactive" in options && options.interactive);
            expect(interactive).toEqual([true, false]);
        });

        it.each([
            ["0\n", { kind: "succeeded", stdout: "ok\n", stderr: "" }],
            ["7\n", { kind: "failed", code: 7, stdout: "ok\n", stderr: "" }],
        ])(
            "keeps the answer when the cleanup's wait says closed, exit %j",
            async (code, answer) => {
                const host = server({
                    files: { out: "ok\n", err: "", code },
                    wait: (block) => (block === BLOCK ? WAIT_NOT_FOUND : waitClosed(block)),
                });

                const result = await contract(host).run(LABEL, PROBE, 60_000);

                expect(result).toEqual(answer);
            },
        );

        it("replaces the answer when the cleanup's wait fails for another reason", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                wait: (block) =>
                    block === BLOCK
                        ? WAIT_NOT_FOUND
                        : { ok: false, error: "rex failed: Error: connection closed" },
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: run claude: rex wait: connection closed",
            });
        });

        it("fails when the command's block closed before its answer was copied", async () => {
            const host = server({
                wait: waitClosed,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("the exit code file is missing");
            expect(reasonOf(result)).toContain(`rex wait: block …${BLOCK.slice(-6)} closed`);
        });

        it("counts a session already gone as removed", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                kill: KILL_NOT_FOUND,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({ kind: "succeeded", stdout: "ok\n", stderr: "" });
            expect(closed(host.calls)).toEqual([]);
        });

        it("closes the blocks when the session cannot be killed, and reports the kill, even with an answer", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                kill: KILL_FAILED,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toBe("host-a: run claude: rex kill: 500 internal");
            expect(closed(host.calls)).toEqual([BLOCK, RM_BLOCK]);
        });

        it("reports the kill failure whatever the blocks' close answers", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                kill: KILL_FAILED,
                close: () => CLOSE_NOT_FOUND,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(reasonOf(result)).toContain("rex kill");
        });

        it("keeps a time limit over a kill failure", async () => {
            const time = clock();
            const host = server({
                kill: KILL_FAILED,
                wait: () => {
                    time.advance(60_000);
                    return { ok: false, error: "rex failed: Error: timed out" };
                },
            });

            const result = await contract(host, time).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("timed-out");
            expect(closed(host.calls)).toEqual([BLOCK, RM_BLOCK]);
        });

        it("reports a host that becomes unreachable during the wait as unreachable, without copying", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                wait: (block) => (block === BLOCK ? UNREACHABLE : WAIT_NOT_FOUND),
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
            expect(reasonOf(result)).toMatch(
                /^host-a could not be reached: connecting to Rex server: /,
            );
            expect(host.calls.some((args) => words(args)[0] === "cp")).toBe(false);
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("reports a host that becomes unreachable during the copy back as unreachable", async () => {
            const host = server({ copy: UNREACHABLE });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
            expect(reasonOf(result)).toMatch(
                /^host-a could not be reached: connecting to Rex server: /,
            );
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("reports a copy back that does not end within the limit as timed out", async () => {
            const time = clock();
            const host = server({
                copy: () => {
                    time.advance(60_000);
                    return { ok: false, error: "rex timed out after 60 s" };
                },
            });

            const result = await contract(host, time).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "timed-out",
                reason: "host-a: run claude did not end within its limit of 60 s",
            });
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("reports a removal block that cannot be created, even with an answer", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                block: (index) =>
                    index === 1
                        ? { ok: false, error: "rex failed: Error: 500 internal" }
                        : undefined,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: run claude: rex api call session.new_block: 500 internal",
            });
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("reports a host that cannot be reached to create the removal block as unreachable", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                block: (index) => (index === 1 ? UNREACHABLE : undefined),
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
        });

        it("reports a host that cannot be reached to wait for the removal as unreachable, even with an answer", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                wait: (block) => (block === RM_BLOCK ? UNREACHABLE : WAIT_NOT_FOUND),
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("reports a removal wait that fails for another reason, even with an answer", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                wait: (block) =>
                    block === RM_BLOCK
                        ? { ok: false, error: "rex failed: Error: 500 internal" }
                        : WAIT_NOT_FOUND,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: run claude: rex wait: 500 internal",
            });
        });

        it("counts a removal block already gone at its wait as removed", async () => {
            const host = server({ files: { out: "ok\n", err: "", code: "0\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({ kind: "succeeded", stdout: "ok\n", stderr: "" });
        });
    });

    describe("Time limits", () => {
        it("fails a command that has not ended at its limit, naming the host and the limit, and kills the session", async () => {
            const time = clock();
            const host = server({
                wait: () => {
                    time.advance(60_000);
                    return { ok: false, error: "rex failed: Error: timed out" };
                },
            });

            const result = await contract(host, time).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "timed-out",
                reason: "host-a: run claude did not end within its limit of 60 s",
            });
            expect(host.calls.some((args) => words(args)[0] === "cp")).toBe(false);
            expect(killed(host.calls)).toEqual([SESSION]);
            expect(closed(host.calls)).toEqual([]);
        });

        it("bounds each call by the time the operation has left", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            expect(host.timeouts[0]).toBe(60_000);
            const wait = host.calls.findIndex((args) => words(args)[0] === "wait");
            expect(host.timeouts[wait]).toBeGreaterThan(60_000);
        });

        it("gives each later call only the time left, and the wait the time left to wait for", async () => {
            const time = clock();
            const host = server({ files: { out: "", err: "", code: "0\n" } });
            const exec = (timeoutMs: number): Exec => {
                const inner = host.exec(timeoutMs);
                return (args) => {
                    time.advance(5_000);
                    return inner(args);
                };
            };

            await rexHostContract(exec, time, () => ID, MACHINE).run(LABEL, PROBE, 60_000);

            const wait = host.calls.findIndex((args) => words(args)[0] === "wait");
            expect(wait).toBeGreaterThan(1);
            for (let index = 0; index < wait; index += 1) {
                expect(host.timeouts[index]).toBe(60_000 - 5_000 * index);
            }
            const spent = 5_000 * wait;
            expect(host.timeouts[wait]).toBe(60_000 - spent + 5_000);
            expect(host.calls[wait]!.slice(-2)).toEqual(["--for", `${(60_000 - spent) / 1000}s`]);
        });

        it("fails a copy that does not end within its limit", async () => {
            const time = clock();
            const host = server();
            const exec = (timeoutMs: number): Exec => {
                const inner = host.exec(timeoutMs);
                return async (args) => {
                    time.advance(timeoutMs);
                    await inner(args);
                    return { ok: false, error: "rex timed out after 30 s" };
                };
            };

            const result = await rexHostContract(exec, time, () => ID).copyFrom(
                LABEL,
                ".claude/plugins/marketplace.json",
                "scratch/marketplace.json",
                30_000,
            );

            expect(result).toEqual({
                kind: "timed-out",
                reason: "host-a: copy .claude/plugins/marketplace.json from the host did not end within its limit of 30 s",
            });
        });
    });

    describe("An unreachable host", () => {
        it("fails with the host could not be reached and Rex's message as one plain line", async () => {
            const host = server({ create: UNREACHABLE });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
            const reason = reasonOf(result);
            expect(reason).toMatch(/^host-a could not be reached: connecting to Rex server: /);
            expect(reason).not.toContain("\n");
            expect(reason).toContain("lookup host-a: no such host probing https://host-a:7297");
            expect(host.calls).toHaveLength(1);
        });

        it("says that the command never started only when it was not sent", async () => {
            const time = clock();
            const late = server({
                get create() {
                    time.advance(60_000);
                    return undefined;
                },
            });
            const cases = [
                [server({ create: UNREACHABLE }), clock()],
                [late, time],
                [server({ block: () => UNREACHABLE }), clock()],
                [server({ wait: () => UNREACHABLE }), clock()],
            ] as const;
            const told = await Promise.all(
                cases.map(async ([host, at]) => {
                    const result = await contract(host, at).run(LABEL, PROBE, 60_000);
                    return "started" in result ? result.started : undefined;
                }),
            );
            expect(told).toEqual([false, false, undefined, undefined]);
        });

        it("reports a known host whose network is gone as unreachable", async () => {
            const host = server({ create: HOST_AWAY });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
            const reason = reasonOf(result);
            expect(reason).toMatch(
                /^host-a could not be reached: host "host-a" could not be reached: /,
            );
            expect(reason).not.toContain("\n");
            expect(host.calls).toHaveLength(1);
        });

        it("keeps a Rex call that reached the host and then failed as an error", async () => {
            const host = server({
                create: {
                    ok: false,
                    error: 'rex failed: Error: stream response "control-3" failed: 500 internal',
                },
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
        });

        it("fails with Rex's reason when the session cannot be created, and kills nothing", async () => {
            const host = server({
                create: { ok: false, error: "rex failed: Error: 500 internal" },
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: run claude: rex api call session.create: 500 internal",
                started: false,
            });
            expect(host.calls).toHaveLength(1);
        });

        it("reports a copy to an unreachable host as unreachable", async () => {
            const host = server({ copy: UNREACHABLE });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result.kind).toBe("unreachable");
        });

        it("reports a copy to a known host whose network is gone as unreachable", async () => {
            const host = server({ create: HOST_AWAY });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result.kind).toBe("unreachable");
            expect(host.calls).toHaveLength(1);
        });
    });

    describe("copies", () => {
        it("copies a file to the host, relative to its home, in a session of its own", async () => {
            const host = server({ copy: OK });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result).toEqual({ kind: "succeeded" });
            expect(host.calls.map((args) => words(args)[0])).toEqual(["api", "cp", "kill"]);
            expect(host.calls[1]).toEqual([
                ...GLOBAL,
                "cp",
                "-s",
                SESSION,
                "scratch/a.json",
                ":a.json",
            ]);
            expect(killed(host.calls)).toEqual([SESSION]);
            expect(host.timeouts.slice(0, 2)).toEqual([30_000, 30_000]);
        });

        it("copies a file from the host in a session of its own", async () => {
            const host = server({ copy: OK });

            const result = await contract(host).copyFrom(LABEL, "a.json", "scratch/a.json", 30_000);

            expect(result).toEqual({ kind: "succeeded" });
            expect(host.calls.map((args) => words(args)[0])).toEqual(["api", "cp", "kill"]);
            expect(host.calls[1]).toEqual([
                ...GLOBAL,
                "cp",
                "-s",
                SESSION,
                ":a.json",
                "scratch/a.json",
            ]);
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("reports any other copy failure with Rex's message, and kills the session", async () => {
            const host = server({
                copy: { ok: false, error: "rex failed: Error: :a.json: no such file" },
            });

            const result = await contract(host).copyFrom(LABEL, "a.json", "scratch/a.json", 30_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: copy a.json from the host: rex cp: :a.json: no such file",
            });
            expect(killed(host.calls)).toEqual([SESSION]);
        });

        it("fails with Rex's reason when the session cannot be created, and copies nothing", async () => {
            const host = server({
                create: { ok: false, error: "rex failed: Error: 500 internal" },
            });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: copy scratch/a.json to the host: rex api call session.create: 500 internal",
            });
            expect(host.calls).toHaveLength(1);
        });

        it("reports a session that cannot be killed after a copy that succeeded", async () => {
            const host = server({
                copy: OK,
                kill: { ok: false, error: "rex failed: Error: 500 internal" },
            });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("rex kill");
        });
    });
});
