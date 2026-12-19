import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import type { CopyResult, RunResult } from "./contract.ts";
import { PRELUDE, rexHostContract } from "./rex.ts";

// Session, block and not-found shapes recorded from Rex on 2026-12-19, ids and host names
// replaced. The texts of a failed `rex cp` and of `wait --for` giving up were not observed:
// those fixtures are assumed.
const LABEL = "host-a";
const GLOBAL = ["--autostart=false", "--color", "never", "-S", LABEL];
const SESSION = "session:01a2f1c0-0d1e-7a44-b7be-491d6c209cfc";
const CREATED = "session:01a2f1c0-77aa-7a44-b7be-491d6c209cfc";
const BLOCK = "block:01a2f1c1-1a2b-77cc-a0b4-d98242775d10";
const RM_BLOCK = "block:01a2f1c1-9f8e-77cc-a0b4-d98242775d10";
const ID = "0b9c3e3a-6f1d-4c2e-9a57-2d8e4f1b7c60";
const DIR = `.cache/autonomous-hosts/${ID}`;
const PROBE = ["claude", "plugin", "list", "--json"];

const SESSIONS = {
    sessions: [
        { session_id: "session:01a1a2e0-eb04-73a5-8078-7e7b8c91a8fd", label: "Commander" },
        { session_id: SESSION, label: "autonomous-hosts" },
    ],
};

// What Rex prints when it cannot reach a host: several lines, exit 4.
const UNREACHABLE: ExecResult = {
    ok: false,
    error: [
        "rex failed: Error: connecting to Rex server: probing https://host-a: connecting to API control: failed to WebSocket dial: dial tcp: lookup host-a: no such host",
        "probing https://host-a:7297: connecting to API control: failed to WebSocket dial: dial tcp: lookup host-a: no such host",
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

const OK: ExecResult = { ok: true, stdout: "" };

interface Files {
    out?: string;
    err?: string;
    code?: string;
}

interface Host {
    sessions?: unknown;
    files?: Files; // what the command left in its directory
    list?: ExecResult;
    wait?: (block: string) => ExecResult;
    copy?: ExecResult; // a `rex cp` reply that replaces the server's own
    close?: (block: string) => ExecResult;
}

function json(value: unknown): ExecResult {
    return { ok: true, stdout: JSON.stringify(value) };
}

// The words after the global flags and `-S <label>`, with a session flag left out.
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

// A Rex server on `host-a` holding the plugin's session, whose blocks close as soon as their
// shell exits: `wait` reports them not found. `rex cp` copies all the files or none.
function server(host: Host = {}) {
    const calls: string[][] = [];
    const timeouts: number[] = [];
    const blocks = [BLOCK, RM_BLOCK];
    let next = 0;
    async function copy(args: string[]): Promise<ExecResult> {
        if (host.copy !== undefined) {
            return host.copy;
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
        "session.list": () => host.list ?? json(host.sessions ?? SESSIONS),
        "session.create": () => json({ session_id: CREATED }),
        "session.new_block": () => {
            const block = blocks[next] ?? "block:unexpected";
            next += 1;
            return json({ block_id: block });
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
    return rexHostContract(host.exec, time, () => ID);
}

function reasonOf(result: RunResult | CopyResult): string {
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

        it("leaves the loop's sessions alone: no session is listed, created in a window or killed", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const used = host.calls.map((args) => method(args));
            for (const word of ["ls", "new", "kill", "session.new_window", "session.close"]) {
                expect(used.some((call) => call.split(" ").includes(word))).toBe(false);
            }
        });
    });

    describe("No visible block on a host", () => {
        it("places no block in a window and leaves no block it created open", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            for (const args of host.calls) {
                const used = words(args);
                expect(used[0]).not.toBe("run");
                expect(used[0]).not.toBe("split");
                expect(used.slice(0, 2)).not.toEqual(["window", "new"]);
                expect(used).not.toContain("session.move_block");
            }
            for (const args of host.calls.filter(
                (call) => method(call) === "api call session.new_block",
            )) {
                expect(Object.keys(payload(args) as object).sort()).toEqual(["flavor", "options"]);
            }
            expect(closed(host.calls)).toEqual([BLOCK, RM_BLOCK]);
        });

        it("creates the plugin's session with no window when it is missing, and runs there", async () => {
            const host = server({
                sessions: { sessions: [{ session_id: SESSION, label: "Commander" }] },
                files: { out: "", err: "", code: "0\n" },
            });

            await contract(host).run(LABEL, PROBE, 60_000);

            const create = host.calls.find((args) => method(args) === "api call session.create");
            expect(payload(create!)).toEqual({ label: "autonomous-hosts", initial_windows: [] });
            const block = host.calls.find((args) => method(args) === "api call session.new_block");
            expect(block!.slice(GLOBAL.length, GLOBAL.length + 4)).toEqual([
                "api",
                "call",
                "-s",
                CREATED,
            ]);
        });

        it("passes the session to wait and to block.close", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const wait = host.calls.find((args) => words(args)[0] === "wait")!;
            expect(wait.slice(GLOBAL.length)).toEqual([
                "wait",
                "-s",
                SESSION,
                BLOCK,
                "--for",
                "60s",
            ]);
            for (const args of host.calls.filter(
                (call) => method(call) === "api call block.close",
            )) {
                expect(args.slice(GLOBAL.length, GLOBAL.length + 5)).toEqual([
                    "api",
                    "call",
                    "-s",
                    SESSION,
                    "block.close",
                ]);
            }
        });

        it("starts every command's script with the prelude, once", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const [command] = scripts(host.calls);
            expect(command!.startsWith(PRELUDE)).toBe(true);
            expect(command!.split(PRELUDE)).toHaveLength(2);
        });

        it("quotes every word of the command as one shell word", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, ["echo", "it's", "a b"], 60_000);

            expect(scripts(host.calls)[0]).toContain(`'echo' 'it'\\''s' 'a b' >"$d/out"`);
        });
    });

    describe("The answer of a command", () => {
        it("copies the three files back from the work directory under the host's home", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            const copy = host.calls.find((args) => words(args)[0] === "cp")!;
            expect(copy.slice(GLOBAL.length, -1)).toEqual([
                "cp",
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
                close: () => CLOSE_NOT_FOUND,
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
            const host = server({ files: { out: "" }, close: () => CLOSE_NOT_FOUND });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("host-a: run claude: the exit code file is missing");
        });

        it("fails when the exit code file holds no exit code", async () => {
            const host = server({ files: { out: "", err: "", code: "\n" } });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("not an exit code");
        });

        it("removes the files with a second detached block, which it waits for and closes", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            expect(scripts(host.calls)[1]).toBe(`d="$HOME/${DIR}"; rm -rf "$d"`);
            const waits = host.calls.filter((args) => words(args)[0] === "wait");
            expect(waits.map((args) => args.at(-3))).toEqual([BLOCK, RM_BLOCK]);
            expect(closed(host.calls)).toContain(RM_BLOCK);
        });

        it("counts a block already gone as closed", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                close: () => CLOSE_NOT_FOUND,
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result).toEqual({ kind: "succeeded", stdout: "ok\n", stderr: "" });
        });

        it("fails when the block cannot be closed, even with an answer", async () => {
            const host = server({
                files: { out: "ok\n", err: "", code: "0\n" },
                close: () => ({ ok: false, error: "rex failed: Error: 500 internal" }),
            });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("error");
            expect(reasonOf(result)).toContain("rex api call block.close");
        });
    });

    describe("Time limits", () => {
        it("fails a command that has not ended at its limit, naming the host and the limit, and closes the block", async () => {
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
            expect(closed(host.calls)[0]).toBe(BLOCK);
        });

        it("bounds each call by the time the operation has left", async () => {
            const host = server({ files: { out: "", err: "", code: "0\n" } });

            await contract(host).run(LABEL, PROBE, 60_000);

            expect(host.timeouts[0]).toBe(60_000);
            const wait = host.calls.findIndex((args) => words(args)[0] === "wait");
            expect(host.timeouts[wait]).toBeGreaterThan(60_000);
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
            const host = server({ list: UNREACHABLE });

            const result = await contract(host).run(LABEL, PROBE, 60_000);

            expect(result.kind).toBe("unreachable");
            const reason = reasonOf(result);
            expect(reason).toMatch(/^host-a could not be reached: connecting to Rex server: /);
            expect(reason).not.toContain("\n");
            expect(reason).toContain("lookup host-a: no such host probing https://host-a:7297");
            expect(host.calls).toHaveLength(1);
        });

        it("reports a copy to an unreachable host as unreachable", async () => {
            const host = server({ copy: UNREACHABLE });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result.kind).toBe("unreachable");
        });
    });

    describe("copies", () => {
        it("copies a file to the host, relative to its home", async () => {
            const host = server({ copy: OK });

            const result = await contract(host).copyTo(LABEL, "scratch/a.json", "a.json", 30_000);

            expect(result).toEqual({ kind: "succeeded" });
            expect(host.calls).toEqual([[...GLOBAL, "cp", "scratch/a.json", ":a.json"]]);
            expect(host.timeouts).toEqual([30_000]);
        });

        it("copies a file from the host", async () => {
            const host = server({ copy: OK });

            const result = await contract(host).copyFrom(LABEL, "a.json", "scratch/a.json", 30_000);

            expect(result).toEqual({ kind: "succeeded" });
            expect(host.calls).toEqual([[...GLOBAL, "cp", ":a.json", "scratch/a.json"]]);
        });

        it("reports any other copy failure with Rex's message", async () => {
            const host = server({
                copy: { ok: false, error: "rex failed: Error: :a.json: no such file" },
            });

            const result = await contract(host).copyFrom(LABEL, "a.json", "scratch/a.json", 30_000);

            expect(result).toEqual({
                kind: "error",
                reason: "host-a: copy a.json from the host: rex cp: :a.json: no such file",
            });
        });
    });
});
