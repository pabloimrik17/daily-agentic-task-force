import { describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import type { SessionSpec, SessionTool } from "./manager.ts";
import { rexManager } from "./rex.ts";

// Shapes recorded from Rex 1.0.1 (API revision 31) on 2026-12-05; paths shortened, user fields
// left out.
const BLOCK = "block:01a246da-cfd9-77cc-a0b4-d98242775d10";
const SESSION = "session:01a223d7-8197-74d2-ab6b-ec178321fd5b";
const CONVERSATION = "fe4fd320-711a-4fdb-a151-bf091d87f540";
const TRUST = ["--settings", '{"enableAllProjectMcpServers":true}'];
const GLOBAL = ["--autostart=false", "--color", "never"];
const NOT_INSTALLED = "rex CLI not found on PATH";

const SESSIONS = {
    sessions: [
        { session_id: "session:01a1a2e0-eb04-73a5-8078-7e7b8c91a8fd", label: "Commander" },
        { session_id: SESSION, label: "Daily agentic task force" },
        { session_id: "session:01a2405f-29bf-7e77-a50a-1b6e1281f4dd", label: "Dotfiles" },
    ],
};

const NEW_WINDOW = {
    window_id: "window:01a246da-d008-774f-af21-79b63c54b4a9",
    block_ids: [BLOCK],
    revision: 10_000_000_310,
};

const CREATED = {
    session_id: "session:01a246e1-d010-7a44-b7be-491d6c209cfc",
    initial_windows: [
        {
            window_id: "window:01a246e1-d03c-76ae-901f-7c048619055b",
            block_ids: [BLOCK],
            revision: 1,
        },
    ],
};

const CLAUDE = {
    pid: 28_403,
    name: "2.1.337",
    path: "~/.local/share/claude/versions/2.1.337",
    invoked_path: "~/.local/bin/claude",
    argv0: "~/.local/bin/claude",
    cwd: "/repos/repo-worktrees/feature-X-1-fixture",
};

const CODEX = {
    pid: 70_783,
    name: "codex",
    path: "~/.codex/packages/standalone/releases/0.173.0-x86_64-apple-darwin/bin/codex",
    invoked_path: "~/.local/bin/codex",
    argv0: "codex",
    cwd: "/repos/repo-worktrees/feature-X-1-fixture",
};

const LOGIN = { pid: 63_946, name: "login", path: "/usr/bin/login" };

const ZSH = {
    pid: 63_963,
    name: "zsh",
    path: "/bin/zsh",
    invoked_path: "/bin/zsh",
    argv0: "-zsh",
    cwd: "~",
};

const RUNNING = { last_exit: null, child: CLAUDE, foreground: CLAUDE, home: "~" };

const EXITED = { last_exit: { exit_code: 0 }, home: "~" };

// After a restore the terminal runs a login shell; the agent, if resumed, is its foreground job.
const RESTORED = {
    last_exit: null,
    child: LOGIN,
    foreground: { ...CLAUDE, pid: 65_671 },
    ancestors: [{ ...ZSH, pid: 63_964, cwd: CLAUDE.cwd }, LOGIN],
    home: "~",
};

const PLAIN_SHELL = {
    last_exit: null,
    child: LOGIN,
    foreground: ZSH,
    ancestors: [LOGIN],
    home: "~",
};

// Right after a creation the interactive shell reads its startup files in the foreground.
const STARTING = { last_exit: null, child: ZSH, foreground: ZSH, home: "~" };

const RESUME = {
    records: [
        {
            owner: { pid: 28_403, name: "2.1.337" },
            program: "claude",
            cwd: CLAUDE.cwd,
            reported_at: "2026-12-05T15:38:02Z",
            chosen: true,
            trusted: true,
            rule: "claude",
            command: ["claude", "--resume", CONVERSATION, ...TRUST, "--model", "haiku"],
        },
    ],
};

const NONE = { records: [] };

const SPEC: SessionSpec = {
    path: "/repos/repo-worktrees/feature-X-1-fixture",
    title: "🦾|❔🧪 Fixture (X-1)",
    project: "daily-agentic-task-force",
    attempt: "linear:X-1:test:1",
    tool: "claude",
    binary: null,
    args: ["--model", "haiku"],
    instruction: "Read /state/attempts/linear/X-1/test/1/prompt.md and follow it.",
};

const AGENT: { tool: SessionTool; binary: string | null } = { tool: "claude", binary: null };

function fakeExec(handler: (args: string[]) => ExecResult): Exec & { calls: string[][] } {
    const calls: string[][] = [];
    const exec = async (args: string[]) => {
        calls.push(args);
        return Promise.resolve(handler(args));
    };
    return Object.assign(exec, { calls });
}

function json(value: unknown): ExecResult {
    return { ok: true, stdout: JSON.stringify(value) };
}

// What Rex prints for a closed block under `-s`.
function notFoundText(id: string): string {
    return `Error: block target "${id}" not found: session scope: no open block has ID "${id}"`;
}

function notFound(id: string): ExecResult {
    return { ok: false, error: `rex failed: ${notFoundText(id)}` };
}

function status(...records: Record<string, unknown>[]): { records: Record<string, unknown>[] } {
    return { records };
}

function record(state: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        state,
        app: "claude-code",
        effective_app: "claude-code",
        updated_at: "2026-12-05T16:38:13.990927+01:00",
        owner: { pid: 28_403, name: "2.1.337" },
        ...extra,
    };
}

// What a block whose program set no title answers.
const UNTITLED = { title: "" };

const OWNER = { pid: 28_403, name: "2.1.337" };

const titled = (title: string, owner: unknown = OWNER): { title: string; owner: unknown } => ({
    title,
    owner,
});

const methods = (exec: { calls: string[][] }): unknown[] => exec.calls.map((args) => args.at(-1));

// The four block methods `observe` calls, answered from one table.
function block(replies: { process: unknown; status: unknown; title?: unknown; resume?: unknown }) {
    return fakeExec((args) => {
        const method = args.at(-1);
        if (method === "process") {
            return json(replies.process);
        }
        if (method === "title") {
            return json(replies.title ?? UNTITLED);
        }
        return json(method === "program_status" ? replies.status : (replies.resume ?? NONE));
    });
}

// A clock that moves only when slept on, recording each wait.
function fakeClock() {
    const waits: number[] = [];
    let time = 0;
    return {
        waits,
        now: () => time,
        sleep: async (ms: number) => {
            waits.push(ms);
            time += ms;
            return Promise.resolve();
        },
    };
}

// `block inspect` succeeds; each `process` call takes the next reply, and the last one repeats.
function starting(...replies: ExecResult[]) {
    let next = 0;
    return fakeExec((args) => {
        if (args.at(-1) !== "process") {
            return { ok: true, stdout: "" };
        }
        const reply = replies[Math.min(next, replies.length - 1)]!;
        next += 1;
        return reply;
    });
}

// Answers like a Rex server holding `sessions`, where creation and inspection succeed and the
// agent is in the foreground.
function answer(args: string[], sessions: unknown = SESSIONS): ExecResult {
    const command = args.slice(3, 6).join(" ");
    if (command === "ls --json") {
        return json(sessions);
    }
    if (command === "api call session.new_window") {
        return json(NEW_WINDOW);
    }
    if (command === "api call session.create") {
        return json(CREATED);
    }
    if (args.at(-1) === "process") {
        return json(RUNNING);
    }
    return { ok: true, stdout: "" };
}

function server(sessions: unknown = SESSIONS): Exec & { calls: string[][] } {
    return fakeExec((args) => answer(args, sessions));
}

function payload(args: string[] | undefined): unknown {
    return JSON.parse(args!.at(-1)!);
}

function layout(command: string[]): unknown {
    return {
        block: {
            flavor: "com.superlogical.terminal.shell",
            label: SPEC.attempt,
            options: {
                command,
                cwd: SPEC.path,
                exit: { on_completion: false },
                interactive: true,
            },
        },
    };
}

const CLAUDE_COMMAND = ["claude", ...TRUST, "--model", "haiku", SPEC.instruction];

describe("rexManager", () => {
    describe("placement", () => {
        it("names the first Rex session whose label matches, in Rex's order", async () => {
            const exec = server({
                sessions: [
                    ...SESSIONS.sessions,
                    { session_id: "session:01a2", label: "daily_agentic-task/force" },
                ],
            });

            expect(await rexManager(exec, AGENT).placement("daily-agentic-task-force")).toEqual({
                ok: true,
                value: "Daily agentic task force",
            });
            expect(exec.calls).toEqual([[...GLOBAL, "ls", "--json"]]);
        });

        it("returns the matching session's own label, not the humanised project name", async () => {
            const exec = server({
                sessions: [{ session_id: SESSION, label: "DAILY agentic-task force" }],
            });

            expect(await rexManager(exec, AGENT).placement("daily-agentic-task-force")).toEqual({
                ok: true,
                value: "DAILY agentic-task force",
            });
        });

        it("names the session it would create when no label matches, and creates nothing", async () => {
            const exec = server();

            expect(await rexManager(exec, AGENT).placement("someNewRepo")).toEqual({
                ok: true,
                value: "Some new repo",
            });
            expect(exec.calls).toEqual([[...GLOBAL, "ls", "--json"]]);
        });

        it("skips a Rex session without a label", async () => {
            const exec = server({
                sessions: [
                    { session_id: "session:01a0" },
                    { session_id: "session:01a1", label: null },
                    { session_id: SESSION, label: "Some_New-Repo" },
                ],
            });

            expect(await rexManager(exec, AGENT).placement("someNewRepo")).toEqual({
                ok: true,
                value: "Some_New-Repo",
            });
        });

        it("is an error naming rex ls --json when rex is not installed", async () => {
            const exec = fakeExec(() => ({ ok: false, error: NOT_INSTALLED }));

            expect(await rexManager(exec, AGENT).placement("repo")).toEqual({
                ok: false,
                error: `rex ls --json: ${NOT_INSTALLED}`,
            });
        });

        it("is an error naming rex ls --json on a malformed listing", async () => {
            const exec = fakeExec(() => json({ sessions: [{ label: "Dotfiles" }] }));

            expect(await rexManager(exec, AGENT).placement("repo")).toEqual({
                ok: false,
                error: "rex ls --json: output does not match the expected shape: $.sessions[0].session_id must be a string",
            });
        });
    });

    describe("create", () => {
        it("opens a tab in the existing Rex session, keyed and labelled with the attempt", async () => {
            const exec = server();
            const result = await rexManager(exec, AGENT).create(SPEC);

            expect(result).toEqual({
                ok: true,
                value: { id: BLOCK, group: "Daily agentic task force" },
            });
            expect(exec.calls).toHaveLength(3);
            expect(exec.calls[0]).toEqual([...GLOBAL, "ls", "--json"]);
            expect(exec.calls[1]!.slice(0, -1)).toEqual([
                ...GLOBAL,
                "api",
                "call",
                "session.new_window",
            ]);
            expect(payload(exec.calls[1])).toEqual({
                session_id: SESSION,
                window_label: SPEC.title,
                focus: false,
                idempotency_key: SPEC.attempt,
                layout: layout(CLAUDE_COMMAND),
            });
            expect(exec.calls[2]).toEqual([...GLOBAL, "block", "inspect", "-s", BLOCK, BLOCK]);
        });

        it("creates the Rex session with the tab as its first window when none matches", async () => {
            const exec = server({ sessions: [] });
            const result = await rexManager(exec, AGENT).create({
                ...SPEC,
                project: "someNewRepo",
            });

            expect(result).toEqual({ ok: true, value: { id: BLOCK, group: "Some new repo" } });
            expect(exec.calls[1]!.slice(0, -1)).toEqual([
                ...GLOBAL,
                "api",
                "call",
                "session.create",
            ]);
            expect(payload(exec.calls[1])).toEqual({
                label: "Some new repo",
                idempotency_key: SPEC.attempt,
                initial_windows: [{ window_label: SPEC.title, layout: layout(CLAUDE_COMMAND) }],
            });
            expect(exec.calls[2]).toEqual([...GLOBAL, "block", "inspect", "-s", BLOCK, BLOCK]);
        });

        it("adds no trust arguments for codex and runs the binary override", async () => {
            const exec = server();
            await rexManager(exec, AGENT).create({
                ...SPEC,
                tool: "codex",
                binary: "/usr/local/bin/codex",
                args: ["-m", "gpt-6-luna"],
                instruction: "Read the task's prompt.md.",
            });

            expect(payload(exec.calls[1])).toMatchObject({
                layout: {
                    block: {
                        options: {
                            command: [
                                "/usr/local/bin/codex",
                                "-m",
                                "gpt-6-luna",
                                "Read the task's prompt.md.",
                            ],
                        },
                    },
                },
            });
        });

        it("keeps the trust arguments for claude run through a wrapper, and no bypass", async () => {
            const exec = server();
            await rexManager(exec, AGENT).create({ ...SPEC, binary: "/opt/bin/claude-wrapper" });
            const { command } = (
                payload(exec.calls[1]) as {
                    layout: { block: { options: { command: string[] } } };
                }
            ).layout.block.options;

            expect(command).toEqual(["/opt/bin/claude-wrapper", ...CLAUDE_COMMAND.slice(1)]);
            expect(command).not.toContain("--dangerously-skip-permissions");
            expect(command).not.toContain("--permission-mode");
        });

        it.each([
            ["session.new_window", SESSIONS, { ...NEW_WINDOW, block_ids: [] }],
            ["session.create", { sessions: [] }, { ...CREATED, initial_windows: [] }],
            [
                "session.create",
                { sessions: [] },
                { ...CREATED, initial_windows: [{ ...CREATED.initial_windows[0], block_ids: [] }] },
            ],
        ])(
            "is an error naming rex api call %s when its output has no block id",
            async (method, sessions, output) => {
                const exec = fakeExec((args) => json(args[3] === "ls" ? sessions : output));

                expect(await rexManager(exec, AGENT).create(SPEC)).toEqual({
                    ok: false,
                    error: `rex api call ${method}: no block id in output`,
                });
                expect(exec.calls).toHaveLength(2);
            },
        );

        it("is an error naming the creation when its output has no ids at all", async () => {
            const exec = fakeExec((args) => json(args[3] === "ls" ? SESSIONS : {}));

            expect(await rexManager(exec, AGENT).create(SPEC)).toEqual({
                ok: false,
                error: "rex api call session.new_window: output does not match the expected shape: $.block_ids must be an array",
            });
        });

        it("is an error naming the creation when it fails", async () => {
            const exec = fakeExec((args) =>
                args[3] === "ls"
                    ? json(SESSIONS)
                    : { ok: false, error: "rex timed out after 120 s" },
            );

            expect(await rexManager(exec, AGENT).create(SPEC)).toEqual({
                ok: false,
                error: "rex api call session.new_window: rex timed out after 120 s",
            });
        });

        it("is an error naming rex block inspect when the new block cannot be read back", async () => {
            const exec = fakeExec((args) => (args[3] === "block" ? notFound(BLOCK) : answer(args)));

            expect(await rexManager(exec, AGENT).create(SPEC)).toEqual({
                ok: false,
                error: `rex block inspect ${BLOCK}: rex failed: ${notFoundText(BLOCK)}`,
            });
        });

        it("creates nothing when rex is not installed", async () => {
            const exec = fakeExec(() => ({ ok: false, error: NOT_INSTALLED }));

            expect(await rexManager(exec, AGENT).create(SPEC)).toEqual({
                ok: false,
                error: `rex ls --json: ${NOT_INSTALLED}`,
            });
            expect(exec.calls).toHaveLength(1);
        });
    });

    describe("start", () => {
        const inspected = [...GLOBAL, "block", "inspect", "-s", BLOCK, BLOCK];
        const polled = [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "process"];
        const started = { ok: true, value: undefined };

        it("confirms the terminal and does not wait for an agent already in the foreground", async () => {
            const exec = starting(json(RUNNING));
            const clock = fakeClock();

            expect(await rexManager(exec, AGENT, clock).start(BLOCK)).toEqual(started);
            expect(exec.calls).toEqual([inspected, polled]);
            expect(clock.waits).toEqual([]);
        });

        it("polls every 500 ms while the shell is still in the foreground", async () => {
            const exec = starting(json(STARTING), json(STARTING), json(RUNNING));
            const clock = fakeClock();

            expect(await rexManager(exec, AGENT, clock).start(BLOCK)).toEqual(started);
            expect(exec.calls).toEqual([inspected, polled, polled, polled]);
            expect(clock.waits).toEqual([500, 500]);
        });

        it.each([
            ["a set last_exit", EXITED],
            ["no foreground", { last_exit: null, home: "~" }],
        ])("stops waiting when the agent already exited: %s", async (_case, reply) => {
            const exec = starting(json(STARTING), json(reply));
            const clock = fakeClock();

            expect(await rexManager(exec, AGENT, clock).start(BLOCK)).toEqual(started);
            expect(exec.calls).toEqual([inspected, polled, polled]);
            expect(clock.waits).toEqual([500]);
        });

        it("gives up after 20 s without failing the start", async () => {
            const exec = starting(json(STARTING));
            const clock = fakeClock();

            expect(await rexManager(exec, AGENT, clock).start(BLOCK)).toEqual(started);
            expect(clock.waits).toEqual(Array.from({ length: 40 }, () => 500));
            expect(exec.calls).toHaveLength(42);
        });

        it("is an error naming the process call when the block is gone during the wait", async () => {
            const exec = starting(json(STARTING), notFound(BLOCK));

            expect(await rexManager(exec, AGENT, fakeClock()).start(BLOCK)).toEqual({
                ok: false,
                error: `rex block call -b ${BLOCK} process: rex failed: ${notFoundText(BLOCK)}`,
            });
        });

        it("is an error naming rex block inspect when the block is gone", async () => {
            const exec = fakeExec(() => notFound(BLOCK));

            expect(await rexManager(exec, AGENT).start(BLOCK)).toEqual({
                ok: false,
                error: `rex block inspect ${BLOCK}: rex failed: ${notFoundText(BLOCK)}`,
            });
            expect(exec.calls).toHaveLength(1);
        });
    });

    describe("observe", () => {
        const open = {
            state: "open",
            busy: false,
            needsHuman: false,
            agentSessionId: CONVERSATION,
        };

        it("reads the process, the status records and the resume records of the block", async () => {
            const exec = block({
                process: RUNNING,
                status: status(record("idle")),
                resume: RESUME,
            });
            await rexManager(exec, AGENT).observe(BLOCK);

            expect(exec.calls).toEqual([
                [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "process"],
                [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "program_status"],
                [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "program_resume_records"],
            ]);
        });

        it("is open and needs a person when the agent is blocked on a permission", async () => {
            const blocked = record("blocked", { kind: "permission", msg: "approve Bash: touch x" });
            const exec = block({ process: RUNNING, status: status(blocked), resume: RESUME });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, status: "blocked", needsHuman: true },
            });
        });

        it("is open and busy when the agent is working", async () => {
            const exec = block({
                process: RUNNING,
                status: status(record("working")),
                resume: RESUME,
            });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, status: "working", busy: true },
            });
        });

        it("is open and busy, not needing a person, when the agent reported no status", async () => {
            const exec = block({ process: RUNNING, status: NONE });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: {
                    ...open,
                    status: "no status",
                    busy: true,
                    agentSessionId: null,
                    silent: "unknown",
                },
            });
        });

        describe("a silent agent", () => {
            const silent = { ...open, status: "no status" };
            const unknown = { ok: true, value: { ...silent, busy: true, silent: "unknown" } };

            it("is not busy when its title starts with ✳", async () => {
                const exec = block({
                    process: RUNNING,
                    status: NONE,
                    title: titled("✳ Claude Code"),
                    resume: RESUME,
                });

                expect(await rexManager(exec, AGENT).observe(BLOCK)).toStrictEqual({
                    ok: true,
                    value: { ...silent, silent: "not-working" },
                });
            });

            it.each(["◐ Claude Code", "◑ Claude Code"])(
                "is busy, its state known, when its title is %s",
                async (title) => {
                    const exec = block({
                        process: RUNNING,
                        status: NONE,
                        title: titled(title),
                        resume: RESUME,
                    });

                    expect(await rexManager(exec, AGENT).observe(BLOCK)).toStrictEqual({
                        ok: true,
                        value: { ...silent, busy: true },
                    });
                },
            );

            it.each([
                ["a title with no symbol", titled("Claude Code")],
                ["a symbol that is not the first character", titled("Claude ✳")],
                ["an empty title", titled("")],
                ["no owner", { title: "✳ Claude Code" }],
                ["a null owner", titled("✳ Claude Code", null)],
                ["an owner with another pid", titled("✳ zsh", { pid: 63_963, name: "2.1.337" })],
                [
                    "an owner with the same pid and another name",
                    titled("✳ Claude Code", { pid: 28_403, name: "2.1.358" }),
                ],
                ["a working title of another owner", titled("◐ x", { pid: 63_963, name: "zsh" })],
                ["an owner with no name", titled("✳ Claude Code", { pid: 28_403 })],
                ["a malformed owner", titled("✳ Claude Code", "2.1.337")],
                ["a malformed answer", { title: 1 }],
            ])("is busy and unknown with %s", async (_case, title) => {
                const exec = block({ process: RUNNING, status: NONE, title, resume: RESUME });

                expect(await rexManager(exec, AGENT).observe(BLOCK)).toStrictEqual(unknown);
            });

            it("is busy and unknown, not an error, when the title call fails", async () => {
                const replies = block({ process: RUNNING, status: NONE, resume: RESUME });
                const exec: Exec = async (args) =>
                    args.at(-1) === "title"
                        ? { ok: false, error: "rex timed out after 120 s" }
                        : replies(args);

                expect(await rexManager(exec, AGENT).observe(BLOCK)).toStrictEqual(unknown);
            });

            it("has its title read once, before the resume records", async () => {
                const exec = block({ process: RUNNING, status: NONE, title: titled("Claude") });
                await rexManager(exec, AGENT).observe(BLOCK);

                expect(exec.calls).toEqual([
                    [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "process"],
                    [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "program_status"],
                    [...GLOBAL, "block", "call", "-s", BLOCK, "-b", BLOCK, "title"],
                    [
                        ...GLOBAL,
                        "block",
                        "call",
                        "-s",
                        BLOCK,
                        "-b",
                        BLOCK,
                        "program_resume_records",
                    ],
                ]);
            });

            it("is gone when the terminal closes before its title is read", async () => {
                const exec = fakeExec((args) => {
                    const method = args.at(-1);
                    if (method === "process") {
                        return json(RUNNING);
                    }
                    return method === "program_status" ? json(NONE) : notFound(BLOCK);
                });

                expect(await rexManager(exec, AGENT).observe(BLOCK)).toMatchObject({
                    ok: true,
                    value: { state: "gone", busy: false },
                });
                expect(methods(exec)).toEqual([
                    "process",
                    "program_status",
                    "title",
                    "program_resume_records",
                ]);
            });

            it.each([
                ["an agent that reported a status", RUNNING, status(record("working"))],
                ["an agent that exited", EXITED, NONE],
                ["a plain shell", PLAIN_SHELL, NONE],
            ])("is not %s, whose title is not read", async (_case, process, reported) => {
                const exec = block({
                    process,
                    status: reported,
                    title: titled("✳ Claude Code"),
                });
                const seen = await rexManager(exec, AGENT).observe(BLOCK);

                expect(seen).toMatchObject({ ok: true });
                expect(seen).not.toHaveProperty("value.silent");
                expect(methods(exec)).not.toContain("title");
            });

            it("is busy and unknown when it is Codex, whose title is not read", async () => {
                const exec = block({
                    process: { ...RUNNING, child: CODEX, foreground: CODEX },
                    status: NONE,
                    title: titled("✳ codex", { pid: 70_783, name: "codex" }),
                });

                expect(
                    await rexManager(exec, { tool: "codex", binary: null }).observe(BLOCK),
                ).toStrictEqual({ ...unknown, value: { ...unknown.value, agentSessionId: null } });
                expect(methods(exec)).not.toContain("title");
            });
        });

        it.each(["idle", "done", "error", "hibernating"])(
            "is open and neither busy nor needing a person when the agent reports %s",
            async (state) => {
                const exec = block({
                    process: RUNNING,
                    status: status(record(state)),
                    resume: RESUME,
                });

                expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                    ok: true,
                    value: { ...open, status: state },
                });
            },
        );

        it("reads every record and reports the root one with several", async () => {
            const exec = block({
                process: RUNNING,
                status: status(record("working"), record("blocked", { id: "subagent" })),
                resume: RESUME,
            });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, status: "working", busy: true, needsHuman: true },
            });
        });

        it("is exited, keeping the conversation id, when the agent exited and the tab stayed", async () => {
            const exec = block({ process: EXITED, status: NONE, resume: RESUME });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, state: "exited", status: "no status" },
            });
        });

        it("is gone when the tab was closed by hand", async () => {
            const exec = fakeExec(() => notFound(BLOCK));

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: {
                    state: "gone",
                    status: "not found",
                    busy: false,
                    needsHuman: false,
                    agentSessionId: null,
                },
            });
            expect(exec.calls).toHaveLength(1);
        });

        it("is gone when the block closes between two calls", async () => {
            const exec = fakeExec((args) =>
                args.at(-1) === "process" ? json(RUNNING) : notFound(BLOCK),
            );

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toMatchObject({
                ok: true,
                value: { state: "gone" },
            });
        });

        it("is open under the same id when Rex restarted and resumed the agent", async () => {
            const resumed = record("idle", { owner: { pid: 65_671, name: "2.1.337" } });
            const exec = block({ process: RESTORED, status: status(resumed), resume: RESUME });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, status: "idle" },
            });
        });

        it("is exited when Rex restarted and the terminal came back as a plain shell", async () => {
            const exec = block({ process: PLAIN_SHELL, status: NONE });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, state: "exited", status: "no status", agentSessionId: null },
            });
        });

        it("is exited when a shell is in the foreground, whoever reported the records", async () => {
            const exec = block({
                process: PLAIN_SHELL,
                status: status(record("idle")),
                resume: RESUME,
            });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toMatchObject({
                ok: true,
                value: { state: "exited", status: "idle" },
            });
        });

        describe("resume records", () => {
            const [chosen] = RESUME.records;
            const OTHER = "11111111-2222-4333-8444-555555555555";
            const ageing = { ...chosen, chosen: false, command: ["claude", "--resume", OTHER] };
            const idOf = async (records: unknown[]) =>
                rexManager(
                    block({
                        process: RUNNING,
                        status: status(record("idle")),
                        resume: { records },
                    }),
                    AGENT,
                ).observe(BLOCK);

            it("takes the id of the chosen record, not of the first one", async () => {
                expect(await idOf([ageing, chosen])).toMatchObject({
                    ok: true,
                    value: { agentSessionId: CONVERSATION },
                });
            });

            it("has no id when the chosen record has no --resume", async () => {
                const plain = { ...chosen, command: ["claude", "--model", "haiku"] };

                expect(await idOf([ageing, plain])).toMatchObject({
                    ok: true,
                    value: { agentSessionId: null },
                });
            });

            it("has no id when --resume is the last argument", async () => {
                const last = { ...chosen, command: ["claude", "--resume"] };

                expect(await idOf([last])).toMatchObject({
                    ok: true,
                    value: { agentSessionId: null },
                });
            });
        });

        it("recognises Codex by its process name; it keeps no resume record", async () => {
            const blocked = record("blocked", {
                kind: "permission",
                app: "codex",
                effective_app: "codex",
                owner: { pid: 70_783, name: "codex" },
            });
            const process = { last_exit: null, child: CODEX, foreground: CODEX, home: "~" };
            const exec = block({ process, status: status(blocked), resume: NONE });

            expect(await rexManager(exec, { tool: "codex", binary: null }).observe(BLOCK)).toEqual({
                ok: true,
                value: { ...open, status: "blocked", needsHuman: true, agentSessionId: null },
            });
        });

        it("recognises the agent behind a wrapper by the tool, before any record", async () => {
            const exec = block({ process: RUNNING, status: NONE });
            const wrapped = { tool: "claude" as const, binary: "/opt/bin/claude-wrapper" };

            expect(await rexManager(exec, wrapped).observe(BLOCK)).toMatchObject({
                ok: true,
                value: { state: "open", busy: true },
            });
        });

        it("recognises the agent by the binary's name", async () => {
            const own = {
                ...CLAUDE,
                name: "agent",
                path: "/opt/bin/agent",
                invoked_path: "/opt/bin/agent",
                argv0: "agent",
            };
            const exec = block({ process: { ...RUNNING, foreground: own }, status: NONE });

            expect(
                await rexManager(exec, { tool: "claude", binary: "/opt/bin/agent" }).observe(BLOCK),
            ).toMatchObject({ ok: true, value: { state: "open" } });
        });

        it("recognises the agent as the owner of the status records", async () => {
            const unnamed = { pid: 28_403, name: "2.1.337", path: "/opt/claude/2.1.337" };
            const exec = block({
                process: { ...RUNNING, foreground: unnamed },
                status: status(record("done")),
            });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toMatchObject({
                ok: true,
                value: { state: "open", status: "done" },
            });
        });

        it("is an error naming the command, not a state, when no Rex server is running", async () => {
            // An illustrative message: any failure of the first command but a closed block.
            const exec = fakeExec(() => ({ ok: false, error: "rex failed: no server" }));

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: false,
                error: `rex block call -b ${BLOCK} process: rex failed: no server`,
            });
            expect(exec.calls).toHaveLength(1);
        });

        it("is an error naming the command, not gone, when rex is not installed", async () => {
            const exec = fakeExec(() => ({ ok: false, error: NOT_INSTALLED }));

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: false,
                error: `rex block call -b ${BLOCK} process: ${NOT_INSTALLED}`,
            });
        });

        it("is an error naming the command when the process has no last_exit", async () => {
            const { last_exit: _exit, ...withoutExit } = RUNNING;
            const exec = block({ process: withoutExit, status: NONE });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: false,
                error: `rex block call -b ${BLOCK} process: output does not match the expected shape: $.last_exit must be present`,
            });
        });

        it("is an error naming the command when a status record has no state", async () => {
            const exec = block({ process: RUNNING, status: status({ app: "claude-code" }) });

            expect(await rexManager(exec, AGENT).observe(BLOCK)).toEqual({
                ok: false,
                error: `rex block call -b ${BLOCK} program_status: output does not match the expected shape: $.records[0].state must be a string`,
            });
        });
    });

    describe("find", () => {
        const resolved = (label: string, blockId = BLOCK) => ({
            kind: "block",
            session_id: SESSION,
            window_id: "window:01a246e1-d03c-76ae-901f-7c048619055b",
            block_id: blockId,
            label,
            where: "window 1 of Daily agentic task force",
        });

        function resolving(result: Record<string, unknown>) {
            return fakeExec(() => json({ results: [{ query: SPEC.attempt, ...result }] }));
        }

        it("asks Rex for blocks labelled with the attempt id, in every session", async () => {
            const exec = resolving({ status: "not_found" });
            await rexManager(exec, AGENT).find({
                path: SPEC.path,
                title: SPEC.title,
                attempt: SPEC.attempt,
            });

            expect(exec.calls).toHaveLength(1);
            expect(exec.calls[0]!.slice(0, -1)).toEqual([
                ...GLOBAL,
                "api",
                "call",
                "target.resolve",
            ]);
            expect(payload(exec.calls[0])).toEqual({ kinds: ["block"], queries: [SPEC.attempt] });
        });

        it("finds the terminal labelled once", async () => {
            const exec = resolving({ status: "resolved", target: resolved(SPEC.attempt) });

            expect(
                await rexManager(exec, AGENT).find({
                    path: SPEC.path,
                    title: SPEC.title,
                    attempt: SPEC.attempt,
                }),
            ).toEqual({ ok: true, value: [{ id: BLOCK }] });
        });

        it("finds both terminals labelled twice", async () => {
            const other = "block:01a246e2-7e9c-7831-b5ec-92590dc4f882";
            const exec = resolving({
                status: "ambiguous",
                candidates: [resolved(SPEC.attempt), resolved(SPEC.attempt, other)],
            });

            expect(
                await rexManager(exec, AGENT).find({
                    path: SPEC.path,
                    title: SPEC.title,
                    attempt: SPEC.attempt,
                }),
            ).toEqual({
                ok: true,
                value: [{ id: BLOCK }, { id: other }],
            });
        });

        it("finds nothing when no terminal has the label", async () => {
            const exec = resolving({ status: "not_found" });

            expect(
                await rexManager(exec, AGENT).find({
                    path: SPEC.path,
                    title: SPEC.title,
                    attempt: SPEC.attempt,
                }),
            ).toEqual({ ok: true, value: [] });
        });

        it("keeps only the exact label: Rex's match ignores case", async () => {
            const exec = resolving({ status: "resolved", target: resolved("LINEAR:X-1:TEST:1") });

            expect(
                await rexManager(exec, AGENT).find({
                    path: SPEC.path,
                    title: SPEC.title,
                    attempt: SPEC.attempt,
                }),
            ).toEqual({ ok: true, value: [] });
        });

        it("is an error naming rex api call target.resolve", async () => {
            const exec = fakeExec(() => ({ ok: false, error: NOT_INSTALLED }));

            expect(
                await rexManager(exec, AGENT).find({
                    path: SPEC.path,
                    title: SPEC.title,
                    attempt: SPEC.attempt,
                }),
            ).toEqual({ ok: false, error: `rex api call target.resolve: ${NOT_INSTALLED}` });
        });

        it("is an error naming the command on a status it does not know", async () => {
            const exec = resolving({ status: "pending" });

            expect(
                await rexManager(exec, AGENT).find({
                    path: SPEC.path,
                    title: SPEC.title,
                    attempt: SPEC.attempt,
                }),
            ).toEqual({
                ok: false,
                error: 'rex api call target.resolve: output does not match the expected shape: $.results[0].status must be one of resolved, ambiguous, not_found (got "pending")',
            });
        });
    });

    describe("capture", () => {
        it("keeps the last lines of the trimmed screen and scrollback", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "one\ntwo\n\nfour\nfive\n" }));

            expect(await rexManager(exec, AGENT).capture(BLOCK, 3)).toEqual({
                ok: true,
                value: "\nfour\nfive\n",
            });
            expect(exec.calls).toEqual([
                [...GLOBAL, "capture", "-s", BLOCK, "-b", BLOCK, "--trim"],
            ]);
        });

        it("keeps everything when the screen has fewer lines", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "one\ntwo\n" }));

            expect(await rexManager(exec, AGENT).capture(BLOCK, 200)).toEqual({
                ok: true,
                value: "one\ntwo\n",
            });
        });

        it("keeps output without a final newline as it is", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "a\nb\nc" }));

            expect(await rexManager(exec, AGENT).capture(BLOCK, 2)).toEqual({
                ok: true,
                value: "b\nc",
            });
        });

        it("keeps nothing for no lines", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "one\ntwo\n" }));

            expect(await rexManager(exec, AGENT).capture(BLOCK, 0)).toEqual({
                ok: true,
                value: "",
            });
        });

        it("is an error naming the command", async () => {
            const exec = fakeExec(() => notFound(BLOCK));

            expect(await rexManager(exec, AGENT).capture(BLOCK, 200)).toEqual({
                ok: false,
                error: `rex capture -b ${BLOCK} --trim: rex failed: ${notFoundText(BLOCK)}`,
            });
        });
    });

    describe("remove", () => {
        it("closes the block only, never a session", async () => {
            const exec = server();

            expect(await rexManager(exec, AGENT).remove(BLOCK)).toEqual({
                ok: true,
                value: undefined,
            });
            expect(exec.calls).toEqual([[...GLOBAL, "block", "close", "-s", BLOCK, BLOCK]]);
            expect(exec.calls.flat()).not.toContain("kill");
        });

        it("counts a block already gone as removed", async () => {
            const exec = fakeExec(() => notFound(BLOCK));

            expect(await rexManager(exec, AGENT).remove(BLOCK)).toEqual({
                ok: true,
                value: undefined,
            });
        });

        it("is an error naming the command when rex is not installed", async () => {
            const exec = fakeExec(() => ({ ok: false, error: NOT_INSTALLED }));

            expect(await rexManager(exec, AGENT).remove(BLOCK)).toEqual({
                ok: false,
                error: `rex block close ${BLOCK}: ${NOT_INSTALLED}`,
            });
        });
    });

    it("scopes every block call with -s and the id it targets, and no other call", async () => {
        const exec = server();
        const manager = rexManager(exec, AGENT);
        await manager.placement("repo");
        await manager.create(SPEC);
        await manager.start(BLOCK);
        await manager.observe(BLOCK);
        await manager.find({ path: SPEC.path, title: SPEC.title, attempt: SPEC.attempt });
        await manager.capture(BLOCK, 10);
        await manager.remove(BLOCK);

        for (const call of exec.calls) {
            const command = call.slice(GLOBAL.length);
            const isScoped = ["block", "capture"].includes(command[0]!);
            expect(command.includes("-s")).toBe(isScoped);
            if (isScoped) {
                expect(command[command.indexOf("-s") + 1]).toBe(BLOCK);
            }
        }
        expect(exec.calls.filter((call) => call.includes("-s"))).toHaveLength(7);
    });

    it("passes the global flags to every command and never a profile", async () => {
        const exec = server();
        const manager = rexManager(exec, AGENT);
        await manager.placement("repo");
        await manager.create(SPEC);
        await manager.start(BLOCK);
        await manager.find({ path: SPEC.path, title: SPEC.title, attempt: SPEC.attempt });
        await manager.capture(BLOCK, 10);
        await manager.remove(BLOCK);

        expect(exec.calls).toHaveLength(9);
        for (const call of exec.calls) {
            expect(call.slice(0, 3)).toEqual(GLOBAL);
        }
        expect(exec.calls.flat()).not.toContain("--profile");
    });
});
