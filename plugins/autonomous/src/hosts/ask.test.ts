import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shellQuote } from "../shell-quote.ts";
import { askHost, type HostAsker } from "./ask.ts";
import type { CopyResult, HostContract, HostRunResult } from "./contract.ts";
import { HOST_ANSWER_SCHEMA, HOST_REQUEST_SCHEMA, type HostRequest } from "./request.ts";
import {
    ANSWER,
    answers,
    COMPARE,
    DISCARD,
    LAUNCH,
    LEAVE,
    PUSH,
    STATUS,
    status,
} from "./request-fixtures.ts";

const MARKETPLACE = "daily-agentic-task-force";
const INSTALLED = "/opt/cache/autonomous/3.9.0/src/run.ts";
const HOME_PATH = "/Users/a person/work";

interface Call {
    label: string;
    argv: readonly string[];
    limitMs: number;
}

interface Copy {
    remote: string;
    text: string;
    limitMs: number;
}

type Run = (call: Call) => HostRunResult | Promise<HostRunResult>;

function ok(stdout: string, stderr = ""): HostRunResult {
    return { kind: "succeeded", stdout, stderr };
}

const answersStatus: Run = () => ok(JSON.stringify(status()));

function fakeContract(run: Run, copied: () => CopyResult = () => ({ kind: "succeeded" })) {
    const calls: Call[] = [];
    const copies: Copy[] = [];
    const locals: string[] = [];
    const contract: HostContract = {
        run: async (label, argv, limitMs) => {
            const call = { label, argv, limitMs };
            calls.push(call);
            return Promise.resolve(run(call));
        },
        copyTo: async (_, local, remote, limitMs) => {
            copies.push({ remote, text: await readFile(local, "utf8"), limitMs });
            locals.push(local);
            return copied();
        },
        copyFrom: async () =>
            Promise.resolve({ kind: "error", reason: "no copy from a host here" }),
    };
    return { contract, calls, copies, locals };
}

function asker(contract: HostContract, fields: Partial<HostAsker> = {}): HostAsker {
    return {
        contract,
        runner: null,
        inventory: [
            {
                label: "studio",
                state: "out",
                reason: "no quota",
                detail: "",
                runner: INSTALLED,
            },
        ],
        marketplace: async () => Promise.resolve({ ok: true, value: MARKETPLACE }),
        version: "3.9.0",
        ...fields,
    };
}

const LARGE = {
    ...COMPARE,
    candidates: COMPARE.candidates.map((entry) => ({
        ...entry,
        task: { ...entry.task, description: "é".repeat(40_000) },
    })),
};

function statusOfBytes(bytes: number): HostRequest {
    const empty = { ...STATUS, launches: [""] };
    const rest = bytes - Buffer.byteLength(JSON.stringify(empty));
    return { ...STATUS, launches: [`é${"x".repeat(rest - 2)}`] };
}

describe("Time limits of host requests", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("Slow host", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const seconds: Record<string, number> = { studio: 500, laptop: 4 };
        const after = async ({ label, limitMs }: Call) =>
            new Promise<HostRunResult>((resolve) => {
                const ms = (seconds[label] ?? 0) * 1000;
                const reason = `${label}: run sh did not end within its limit`;
                setTimeout(
                    () => {
                        resolve(
                            ms > limitMs
                                ? { kind: "timed-out", reason }
                                : ok(JSON.stringify(status())),
                        );
                    },
                    Math.min(ms, limitMs),
                );
            });
        const { contract, calls } = fakeContract(after);
        const start = Date.now();
        const ends: number[] = [];
        const timed = async (label: string) => {
            const reply = await askHost(asker(contract), label, STATUS);
            ends.push(Date.now() - start);
            return reply;
        };

        const iteration = Promise.all([timed("studio"), timed("laptop")]);
        await vi.runAllTimersAsync();

        expect(await iteration).toEqual([
            { kind: "unreachable", reason: "studio: no answer within 120 s" },
            { kind: "answered", answer: status() },
        ]);
        expect(ends).toEqual([4000, 120_000]);

        seconds.studio = 1;
        const next = askHost(asker(contract), "studio", STATUS);
        await vi.runAllTimersAsync();

        expect(await next).toMatchObject({ kind: "answered" });
        expect(calls).toHaveLength(3);
    });

    it.each([
        [120, STATUS],
        [600, LAUNCH],
        [330, COMPARE],
        [180, DISCARD],
        [300, LEAVE],
        [300, ANSWER],
        [300, PUSH],
    ])("gives %i s to one contract call for $op", async (limit, request) => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { contract, calls } = fakeContract(() => ({ kind: "timed-out", reason: "late" }));

        const reply = await askHost(asker(contract), "studio", request);

        expect(reply).toEqual({
            kind: "unreachable",
            reason: `studio: no answer within ${limit} s`,
        });
        expect(calls.map((call) => call.limitMs)).toEqual([limit * 1000]);
    });

    it.each([
        ["a shorter one holds, and the reason names it", 42_000, 42],
        ["a longer one does not", 400_000, 300],
    ])("with a limit given for the call, %s", async (_, given, limit) => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { contract, calls } = fakeContract(() => ({ kind: "timed-out", reason: "" }));

        const reply = await askHost(asker(contract), "studio", PUSH, given);

        expect(reply).toMatchObject({ reason: `studio: no answer within ${limit} s` });
        expect(calls.map((call) => call.limitMs)).toEqual([limit * 1000]);
    });

    it("takes the copy of a large request from the same limit", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { contract, calls, copies } = fakeContract(
            () => ok("{}"),
            () => {
                vi.setSystemTime(Date.now() + 30_000);
                return { kind: "succeeded" };
            },
        );

        await askHost(asker(contract), "studio", LARGE);

        expect(copies.map((copy) => copy.limitMs)).toEqual([330_000]);
        expect(calls.map((call) => call.limitMs)).toEqual([300_000]);
    });

    it("sends no request after a copy that used up the limit, and removes the copy", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { contract, calls, copies } = fakeContract(
            () => ok("{}"),
            () => {
                vi.setSystemTime(Date.now() + 330_000);
                return { kind: "succeeded" };
            },
        );

        const reply = await askHost(asker(contract), "studio", LARGE);

        expect(reply).toEqual({
            kind: "unreachable",
            reason: "studio: no answer within 330 s",
            started: false,
        });
        expect(calls.map((call) => call.argv)).toEqual([
            ["sh", "-c", 'rm -f "$HOME/$1"', "sh", copies[0]?.remote],
        ]);
    });
});

describe("What a host's reply means", () => {
    const reply = async (run: Run, request: HostRequest = STATUS) =>
        askHost(asker(fakeContract(run).contract), "studio", request);

    it("reads the answer whatever surrounds it on the error output", async () => {
        const text = `\n${JSON.stringify(status())}\n`;

        expect(await reply(() => ok(text, "a warning"))).toEqual({
            kind: "answered",
            answer: status(),
        });
    });

    it("gives the host's own failure as its answer", async () => {
        const answer = {
            schema: HOST_ANSWER_SCHEMA,
            op: "launch",
            ok: false,
            reason: "no worktree",
        };

        expect(await reply(() => ok(JSON.stringify(answer)), LAUNCH)).toEqual({
            kind: "answered",
            answer,
        });
    });

    it("no connection is unreachable", async () => {
        const reason = "studio could not be reached: refused";

        expect(await reply(() => ({ kind: "unreachable", reason }))).toEqual({
            kind: "unreachable",
            reason: "studio: no connection: could not be reached: refused",
        });
    });

    it("an answer of a schema the loop does not read", async () => {
        const answer = { ...status(), schema: "autonomous.host-answer.v1" };

        expect(await reply(() => ok(JSON.stringify(answer)))).toEqual({
            kind: "other-schema",
            schema: "autonomous.host-answer.v1",
            reason: "studio answers with autonomous.host-answer.v1, which this loop does not read",
        });
    });

    it("a request of a schema the host does not read", async () => {
        const unread = {
            ...answers,
            ok: false,
            op: "status",
            reason: "not read",
            unread: HOST_REQUEST_SCHEMA,
        };

        expect(await reply(() => ok(JSON.stringify(unread)))).toEqual({
            kind: "other-schema",
            schema: HOST_REQUEST_SCHEMA,
            reason: `studio does not read ${HOST_REQUEST_SCHEMA}, which this loop asks with`,
            started: false,
        });
    });

    it("text beside the answer makes it unreadable", async () => {
        const text = `hello\n${JSON.stringify(status())}`;

        expect(await reply(() => ok(text))).toMatchObject({
            kind: "failed",
            reason: expect.stringContaining("studio: its answer cannot be read") as string,
        });
    });

    it("a runner that fails gives its first line", async () => {
        const stderr = "unknown flag --host-request\nusage: more\n";

        expect(await reply(() => ({ kind: "failed", code: 1, stdout: "", stderr }))).toEqual({
            kind: "failed",
            reason: "studio: the runner failed with exit code 1: unknown flag --host-request",
        });
    });

    it("a known runner that exits as the lookup does is a runner that failed", async () => {
        const failure: HostRunResult = { kind: "failed", code: 91, stdout: "", stderr: "" };

        expect(await reply(() => failure)).toEqual({
            kind: "failed",
            reason: "studio: the runner failed with exit code 91",
        });
    });

    it.each<[string, Run]>([
        ["no connection", () => ({ kind: "unreachable", reason: `studio: ${HOME_PATH}` })],
        ["a time limit", () => ({ kind: "timed-out", reason: `studio: ${HOME_PATH}` })],
        ["a contract error", () => ({ kind: "error", reason: `studio: ${HOME_PATH}` })],
        ["a contract that throws", async () => Promise.reject(new Error(HOME_PATH))],
        [
            "a runner that failed",
            () => ({ kind: "failed", code: 1, stdout: "", stderr: `no module "${HOME_PATH}"` }),
        ],
        ["a malformed answer", () => ok(HOME_PATH)],
    ])("%s gives a reason without a path", async (_, run) => {
        const { kind, reason } = (await reply(run)) as { kind: string; reason: string };

        expect(["unreachable", "failed"]).toContain(kind);
        expect(reason).toMatch(/^studio: \w/);
        expect(reason).not.toMatch(/\/|person|work/);
    });
});

describe("Whether the host may have done the request", () => {
    const started = async (run: Run, fields: Partial<HostAsker> = {}) => {
        const reply = await askHost(asker(fakeContract(run).contract, fields), "studio", LEAVE);
        return "started" in reply ? reply.started : undefined;
    };
    const exits =
        (code: number, stderr = "", stdout = ""): Run =>
        () => ({ kind: "failed", code, stdout, stderr });

    it.each<[string, Run, Partial<HostAsker>]>([
        [
            "the call never left",
            () => ({ kind: "unreachable", reason: "studio", started: false }),
            {},
        ],
        ["autonomous is not installed there", exits(91), { inventory: null }],
        ["claude cannot list the installs there", exits(90), { inventory: null }],
        ["bash has no bun", exits(127, "sh: line 3: bun: command not found\n"), {}],
        ["dash has no bun", exits(127, "sh: 3: bun: not found\n"), {}],
        [
            "the loop's own install cannot be read",
            exits(0),
            {
                inventory: null,
                marketplace: async () => Promise.resolve({ ok: false, error: "no claude" }),
            },
        ],
    ])("it did nothing when %s", async (_, run, fields) => {
        expect(await started(run, fields)).toBe(false);
    });

    it.each<[string, Run]>([
        ["the link is cut", () => ({ kind: "unreachable", reason: "studio" })],
        ["the limit passes", () => ({ kind: "timed-out", reason: "studio" })],
        ["the runner fails", exits(1)],
        ["127 comes with nothing printed", exits(127)],
        ["127 comes with another line", exits(127, "sh: line 3: bun: command not found\nmoved\n")],
        ["127 comes with an error of the runner's", exits(127, "git: command not found\n")],
        ["127 comes with output", exits(127, "sh: 3: bun: not found\n", "moved")],
        ["the answer cannot be read", () => ok("hello")],
    ])("it may have when %s", async (_, run) => {
        expect(await started(run)).toBeUndefined();
    });
});

describe("The path of the host's runner", () => {
    const words = (calls: readonly Call[]) => calls[0]?.argv.slice(3);

    it("AUTONOMOUS_HOST_RUNNER wins over the inventory", async () => {
        const { contract, calls } = fakeContract(answersStatus);

        await askHost(asker(contract, { runner: "~/src/run.ts" }), "studio", STATUS);

        expect(words(calls)).toEqual(["sh", "src/run.ts", "-", JSON.stringify(STATUS)]);
    });

    it("the inventory's is used without reading the loop's own install", async () => {
        const { contract, calls } = fakeContract(answersStatus);
        const marketplace = vi.fn<HostAsker["marketplace"]>();

        await askHost(asker(contract, { marketplace }), "Studio", STATUS);

        expect(words(calls)).toEqual(["sh", INSTALLED, "-", JSON.stringify(STATUS)]);
        expect(marketplace).not.toHaveBeenCalled();
    });

    it("a loop whose own install cannot be read asks nothing", async () => {
        const { contract, calls } = fakeContract(answersStatus);
        const unread = { ok: false, error: "plugin list: exit code 1" } as const;

        const reply = await askHost(
            asker(contract, { marketplace: async () => Promise.resolve(unread) }),
            "laptop",
            STATUS,
        );

        expect(reply).toEqual({
            kind: "failed",
            reason: "laptop: the loop's own install cannot be read: plugin list: exit code 1",
            started: false,
        });
        expect(calls).toEqual([]);
    });

    it("a checkout with no version to look for asks nothing", async () => {
        const { contract, calls } = fakeContract(answersStatus);
        const marketplace = async () => Promise.resolve({ ok: true, value: null } as const);

        const reply = await askHost(
            asker(contract, { marketplace, version: null }),
            "laptop",
            STATUS,
        );

        expect(reply).toMatchObject({ kind: "failed" });
        expect(calls).toEqual([]);
    });
});

describe("A large request", () => {
    it.each([
        [65_535, 0],
        [65_536, 1],
    ])("of %i bytes is copied %i times", async (bytes, times) => {
        const request = statusOfBytes(bytes);
        const { contract, copies, calls } = fakeContract(() => ok("{}"));

        await askHost(asker(contract), "studio", request);

        expect(Buffer.byteLength(JSON.stringify(request))).toBe(bytes);
        expect(copies).toHaveLength(times);
        expect(calls).toHaveLength(1);
    });

    it("travels as a file, named by the one request call", async () => {
        const { contract, calls, copies, locals } = fakeContract(() => ok("{}"));

        await askHost(asker(contract), "studio", LARGE);

        const [copy] = copies;
        expect(copy?.text).toBe(JSON.stringify(LARGE));
        expect(calls).toHaveLength(1);
        expect(calls[0]?.argv.at(-1)).toBe(copy?.remote);
        await expect(readFile(locals[0] ?? "")).rejects.toThrow("ENOENT");
    });

    it("a copy that fails sends no request", async () => {
        const { contract, calls } = fakeContract(answersStatus, () => ({
            kind: "unreachable",
            reason: "studio could not be reached: refused",
        }));

        expect(await askHost(asker(contract), "studio", LARGE)).toMatchObject({
            kind: "unreachable",
        });
        expect(calls).toEqual([]);
    });

    it.each([
        ["timed-out", "unreachable"],
        ["error", "failed"],
    ] as const)("removes what a copy that ends as %s may have left", async (kind, told) => {
        const { contract, calls, copies } = fakeContract(answersStatus, () => ({
            kind,
            reason: "late",
        }));

        expect(await askHost(asker(contract), "studio", LARGE)).toMatchObject({ kind: told });
        expect(calls.map((call) => call.argv)).toEqual([
            ["sh", "-c", 'rm -f "$HOME/$1"', "sh", copies[0]?.remote],
        ]);
    });

    it("its copy is removed when the request gives no answer", async () => {
        const { contract, calls, copies } = fakeContract(() => ({
            kind: "timed-out",
            reason: "late",
        }));

        await askHost(asker(contract), "studio", LARGE);

        expect(calls.slice(1).map((call) => call.argv)).toEqual([
            ["sh", "-c", 'rm -f "$HOME/$1"', "sh", copies[0]?.remote],
        ]);
    });

    it.each<[string, Run]>([
        ["fails", () => ({ kind: "unreachable", reason: "studio could not be reached" })],
        ["rejects", async () => Promise.reject(new Error("the session is gone"))],
    ])("says that its copy may remain when the removal %s", async (_, removal) => {
        let runs = 0;
        const { contract } = fakeContract(async (call) =>
            ++runs === 1 ? { kind: "timed-out", reason: "late" } : removal(call),
        );

        const reply = await askHost(asker(contract), "studio", LARGE);

        expect(reply.kind).toBe("unreachable");
        expect(JSON.stringify(reply)).toMatch(/no answer within 330 s.+\bcopy\b/);
    });
});

// The lines themselves, in the `sh` of this machine, with a home and a `claude` made for the test.
describe("On the host's shell", () => {
    let home = "";

    beforeEach(async () => {
        home = await mkdtemp(join(tmpdir(), "ask host-"));
    });

    afterEach(async () => {
        await rm(home, { recursive: true, force: true });
    });

    const ECHO = `import { readFileSync } from "node:fs";
const [flag, word] = process.argv.slice(2);
const text = word.startsWith("/") ? readFileSync(word, "utf8") : word;
const { op, launches } = JSON.parse(text);
const reason = JSON.stringify([import.meta.dir.split("/").at(-2), flag, word[0], launches ?? text.length]);
console.log(JSON.stringify({ schema: "${HOST_ANSWER_SCHEMA}", op, ok: false, reason }));`;

    async function put(path: string, text: string): Promise<string> {
        const file = join(home, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, text);
        return file;
    }

    async function claude(body: string): Promise<void> {
        await chmod(await put(".local/bin/claude", `#!/bin/sh\n${body}\n`), 0o755);
    }

    async function install(...entries: [id: string, version: string, scope?: string][]) {
        const listed = entries.map(([id, version, scope = "user"], index) => ({
            id,
            version,
            scope,
            installPath: join(home, `copy-${index}`),
        }));
        await Promise.all(listed.map(async (_, index) => put(`copy-${index}/src/run.ts`, ECHO)));
        await put("list.json", JSON.stringify([...listed, { id: "x@builtin", scope: "user" }]));
        await claude('[ "$*" = "plugin list --json" ] && cat "$HOME/list.json"');
    }

    // Quoted into one line, as the contract does.
    async function shell(argv: readonly string[]): Promise<HostRunResult> {
        const line = argv.map((word) => shellQuote(word)).join(" ");
        const bin = join(home, ".local/bin");
        const env = { HOME: home, PATH: [bin, process.env.PATH].join(delimiter) };
        return new Promise((resolve) => {
            execFile("sh", ["-c", line], { env, cwd: "/" }, (error, stdout, stderr) => {
                const code = typeof error?.code === "number" ? error.code : 1;
                resolve(
                    error === null ? ok(stdout, stderr) : { kind: "failed", code, stdout, stderr },
                );
            });
        });
    }

    const contract: HostContract = {
        run: async (_, argv) => shell(argv),
        copyTo: async (_, local, remote) => {
            await put(remote, await readFile(local, "utf8"));
            return { kind: "succeeded" };
        },
        copyFrom: async () =>
            Promise.resolve({ kind: "error", reason: "no copy from a host here" }),
    };

    async function asked(fields: Partial<HostAsker>, request: HostRequest = STATUS) {
        const reply = await askHost(
            asker(contract, { inventory: null, ...fields }),
            "studio",
            request,
        );
        return reply.kind === "answered" && !reply.answer.ok
            ? (JSON.parse(reply.answer.reason) as unknown)
            : reply;
    }

    const checkout = async () => Promise.resolve({ ok: true, value: null } as const);

    it("finds the user-scope install of the loop's marketplace, whatever its version", async () => {
        await install(
            ["autonomous@another", "3.9.0"],
            [`autonomous@${MARKETPLACE}`, "3.7.0", "project"],
            [`autonomous@${MARKETPLACE}`, "3.8.0"],
        );

        expect(await asked({})).toEqual(["copy-2", "--host-request", "{", ["launch-1"]]);
    });

    it("finds the first user-scope install with the version of a checkout", async () => {
        await install(
            ["other@another", "3.9.0"],
            ["autonomous@another", "3.8.0"],
            ["autonomous@second", "3.9.0"],
            ["autonomous@third", "3.9.0"],
        );

        expect(await asked({ marketplace: checkout })).toEqual([
            "copy-2",
            "--host-request",
            "{",
            ["launch-1"],
        ]);
    });

    it("says that no install matches", async () => {
        await install(["autonomous@another", "3.8.0"]);

        expect(await asked({})).toEqual({
            kind: "failed",
            reason: `studio: autonomous is not installed from the marketplace ${MARKETPLACE} there`,
            started: false,
        });
        expect(await asked({ marketplace: checkout })).toEqual({
            kind: "failed",
            reason: "studio: autonomous 3.9.0 is not installed there",
            started: false,
        });
    });

    it("knows that nothing started on a host with no bun", async () => {
        const bare: HostContract = {
            ...contract,
            run: async (_, argv) => shell(["env", "PATH=/usr/bin:/bin", ...argv]),
        };

        const reply = await askHost(asker(bare, { runner: "src/run.ts" }), "studio", LEAVE);

        expect(reply).toMatchObject({ kind: "failed", started: false });
    });

    it("says that claude failed", async () => {
        await claude("echo not today >&2; exit 3");

        expect(await asked({})).toEqual({
            kind: "failed",
            reason: "studio: claude plugin list failed: not today",
            started: false,
        });
    });

    it.each(["~/my copy/src/run.ts", "my copy/src/run.ts", "absolute"])(
        "runs the known path %s",
        async (path) => {
            const file = await put("my copy/src/run.ts", ECHO);

            expect(await asked({ runner: path === "absolute" ? file : path })).toEqual([
                "my copy",
                "--host-request",
                "{",
                ["launch-1"],
            ]);
        },
    );

    it("hands over a request with quotes and expansions as it is", async () => {
        await put("copy/src/run.ts", ECHO);
        const launches = ["it's", '"$(touch oops)" `id` $HOME \\ \n'];

        expect(await asked({ runner: "copy/src/run.ts" }, { ...STATUS, launches })).toEqual([
            "copy",
            "--host-request",
            "{",
            launches,
        ]);
    });

    it("reads a large request from its copy and removes it", async () => {
        await put("copy/src/run.ts", ECHO);

        expect(await asked({ runner: "copy/src/run.ts" }, LARGE)).toEqual([
            "copy",
            "--host-request",
            "/",
            JSON.stringify(LARGE).length,
        ]);
        expect(await readdir(home)).toEqual(["copy"]);
    });

    it("removes the copy when no install is found", async () => {
        await install(["autonomous@another", "3.8.0"]);

        expect(await asked({}, LARGE)).toMatchObject({ kind: "failed" });
        expect((await readdir(home)).filter((name) => name.includes("request"))).toEqual([]);
    });
});
