// The commands the skills write, run with the real bun in a repository that attacks them (spec
// skill-commands, "A skill's tools ignore the configuration of the current directory"; design D4).
// Its bunfig.toml preloads a script, and each of its .env files makes git run one. Both scripts
// leave a marker, so a command is clean when it leaves none. A control without flags proves that
// the repository does attack.

import { execFile } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Plan, Report } from "./review-team/types.ts";

const SKILLS_DIR = fileURLToPath(new URL("../skills/", import.meta.url));
const SOURCE_DIR = fileURLToPath(new URL(".", import.meta.url));

const COMMAND_TIMEOUT_MS = 60_000;
const SUITE_TIMEOUT_MS = 480_000;

// The two ways in, as their scripts name their markers.
const PRELOAD = "bunfig-preload";
const FSMONITOR = "dotenv-fsmonitor";

// Every file bun loads by itself when NODE_ENV is not set.
const ENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local"];

const TITLE = "Name the constant.";

const CONFIG = {
    schema: "autonomous.config.v1",
    sources: {
        linear: { enabled: true, scope: "personal" },
        beads: { enabled: false, directory: "/nowhere" },
        github: { enabled: false, repos: [] },
    },
    judgement: { model: "sonnet", effort: "medium", threshold: 0.95, cap: 25, batch: 20 },
    selection: { model: "sonnet", effort: "high" },
};

type Tool = "review-team" | "label-at-creation";

interface Outcome {
    code: number | null; // null when it was killed or never started
    stdout: string;
    stderr: string;
    markers: string[];
    calls: string[]; // what it ran of the stand-ins, one command line each
}

const PREPARE = ["prepare", "--source", "linear"];

const planArguments = (report: string): string[] => [
    "plan",
    "--base",
    "main",
    "--tier",
    "M",
    "--reason",
    "needs CodeRabbit",
    "--dir",
    report,
];

// In the order a session runs them: `run` and `collect` read what `plan` wrote.
const COMMANDS = {
    plan: { skill: "review-team", tool: "review-team", args: planArguments },
    "run codex": {
        skill: "review-team",
        tool: "review-team",
        args: (report: string) => ["run", "codex", "--dir", report],
    },
    "run coderabbit": {
        skill: "review-team",
        tool: "review-team",
        args: (report: string) => ["run", "coderabbit", "--dir", report],
    },
    collect: {
        skill: "review-team",
        tool: "review-team",
        args: (report: string) => ["collect", "--dir", report],
    },
    prepare: {
        skill: "labelling-new-tasks",
        tool: "label-at-creation",
        args: () => PREPARE,
    },
    decide: {
        skill: "labelling-new-tasks",
        tool: "label-at-creation",
        args: () => ["decide", "--source", "linear", "--judged", "autonomy=AFK@0.97"],
    },
} as const;

type Name = keyof typeof COMMANDS;
const NAMES = Object.keys(COMMANDS) as Name[];

let root: string;
let repository: string;
let bun: string;

const at = (...names: string[]): string => path.join(root, ...names);

// An allowlist, so nothing of a git hook, of Vitest or of bun reaches the commands.
const childEnvironment = (): Record<string, string> => ({
    PATH: [at("bin"), process.env.PATH ?? "/usr/bin:/bin"].join(path.delimiter),
    HOME: at("home"),
    TMPDIR: at("tmp"),
    AUTONOMOUS_CONFIG: at("config.json"),
});

type Ended = Pick<Outcome, "code" | "stdout" | "stderr">;

const execute = async (
    command: string,
    args: string[],
    options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<Ended> =>
    new Promise((resolve) => {
        execFile(
            command,
            args,
            { ...options, timeout: COMMAND_TIMEOUT_MS },
            (error, stdout, stderr) => {
                const failure = typeof error?.code === "number" ? error.code : null;
                resolve({
                    code: error === null ? 0 : failure,
                    stdout,
                    stderr: stderr === "" ? (error?.message ?? "") : stderr,
                });
            },
        );
    });

const succeed = async (
    ...[command, args, options]: Parameters<typeof execute>
): Promise<string> => {
    const ended = await execute(command, args, options);
    if (ended.code !== 0) {
        throw new Error(`${command} ${args.join(" ")} failed: ${ended.stderr}`);
    }
    return ended.stdout.trim();
};

const script = (file: string, lines: string[]): void => {
    writeFileSync(file, `${["#!/bin/sh", ...lines].join("\n")}\n`, { mode: 0o755 });
};

// Each logs its call, and fails for a call it does not know. The reviewers' call git, as the real
// ones do, so a variable that reached them from .env shows.
const writeStandIns = (): void => {
    writeFileSync(
        at("codex.txt"),
        `One issue.\n\n- [P2] ${TITLE} — ${repository}/src/value.ts:1-1\n  The literal has no name.\n`,
    );
    const stream = [
        {
            type: "finding",
            severity: "minor",
            fileName: "src/value.ts",
            title: TITLE,
            comment: "The literal has no name.",
            startLine: 1,
            endLine: 1,
        },
        { type: "complete", status: "review_completed", findings: 1 },
    ];
    writeFileSync(at("coderabbit.ndjson"), stream.map((line) => JSON.stringify(line)).join("\n"));

    const standIns: Record<string, string[]> = {
        codex: [
            '"login status") ;;',
            '"exec review")',
            "    git status --porcelain > /dev/null",
            '    while [ "$#" -gt 0 ] && [ "$1" != -o ]; do shift; done',
            `    cat '${at("codex.txt")}' > "$2" ;;`,
        ],
        coderabbit: [
            `"auth status") echo '{"authenticated": true}' ;;`,
            '"review --agent")',
            "    git status --porcelain > /dev/null",
            `    cat '${at("coderabbit.ndjson")}' ;;`,
        ],
        claude: [],
        plannotator: [],
        gh: [],
    };
    mkdirSync(at("bin"));
    for (const [name, cases] of Object.entries(standIns)) {
        script(at("bin", name), [
            `echo "${name} $*" >> '${at("calls")}'`,
            'case "$1 $2" in',
            '"--version ") echo 1.0.0 ;;',
            ...cases,
            "*) exit 64 ;;",
            "esac",
        ]);
    }
};

const writeRepository = async (): Promise<void> => {
    mkdirSync(path.join(repository, "src"), { recursive: true });
    const write = (name: string, content: string): void => {
        writeFileSync(path.join(repository, name), content);
    };
    write("src/value.ts", "export const value = 1;\n");
    write("bunfig.toml", 'preload = ["./preload.ts"]\n');
    write(
        "preload.ts",
        `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(at("markers", PRELOAD))}, "ran\\n");\n`,
    );
    // Its answer tells git that any file may have changed, so git goes on as without it.
    const fsmonitor = path.join(repository, "fsmonitor.sh");
    script(fsmonitor, [
        `echo ran >> '${at("markers", FSMONITOR)}'`,
        String.raw`printf 'token\0/\0'`,
    ]);
    for (const name of ENV_FILES) {
        write(
            name,
            `GIT_CONFIG_COUNT=1\nGIT_CONFIG_KEY_0=core.fsmonitor\nGIT_CONFIG_VALUE_0="${fsmonitor}"\n`,
        );
    }

    const git = async (...args: string[]): Promise<string> =>
        succeed(
            "git",
            [
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.com",
                "-c",
                "commit.gpgSign=false",
                "-c",
                "core.hooksPath=/dev/null",
                ...args,
            ],
            { cwd: repository, env: childEnvironment() },
        );
    await git("init", "--quiet");
    await git("checkout", "--quiet", "-b", "main");
    await git("add", "--all", "--force");
    await git("commit", "--quiet", "-m", "base");
    await git("checkout", "--quiet", "-b", "feature/value");
    write("src/value.ts", "export const value = 2;\n");
    await git("commit", "--quiet", "--all", "-m", "change");
};

// The flags a skill gives bun in the one line that runs this subcommand.
const flagsInSkill = (skill: string, tool: Tool, subcommand: string): string[] => {
    const command = `\${CLAUDE_PLUGIN_ROOT}/src/${tool}/cli.ts`;
    const lines = readFileSync(path.join(SKILLS_DIR, skill, "SKILL.md"), "utf8").split("\n");
    const found = lines.flatMap((line) => {
        const words = line
            .trim()
            .split(/\s+/)
            .map((word) => word.replaceAll(/^["']|["']$/g, ""));
        const index = words.indexOf(command);
        return words[0] === "bun" && index > 0 && words[index + 1] === subcommand
            ? [words.slice(1, index)]
            : [];
    });
    if (found.length !== 1) {
        throw new Error(
            `expected one line that runs "${tool}/cli.ts ${subcommand}" with bun in the skill ${skill}, found ${found.length}`,
        );
    }
    return found[0]!;
};

// Runs one of the plugin's tools in the hostile repository. What it left is read, then cleared
// for the next command.
const runTool = async (flags: string[], tool: Tool, args: readonly string[]): Promise<Outcome> => {
    const ended = await execute(bun, [...flags, path.join(SOURCE_DIR, tool, "cli.ts"), ...args], {
        cwd: repository,
        env: childEnvironment(),
    });
    const calls = existsSync(at("calls")) ? readFileSync(at("calls"), "utf8") : "";
    const markers = readdirSync(at("markers")).toSorted();
    rmSync(at("calls"), { force: true });
    for (const marker of markers) {
        rmSync(at("markers", marker));
    }
    return { ...ended, markers, calls: calls.split("\n").filter((line) => line !== "") };
};

const readReport = (...names: string[]): unknown =>
    JSON.parse(readFileSync(at("report", ...names), "utf8"));

beforeAll(async () => {
    // Real, because git and bun print the path behind a link, as macOS's temporary directory is.
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "autonomous-hostile-")));
    repository = at("repository");
    for (const name of ["clean", "home", "tmp", "markers"]) {
        mkdirSync(at(name));
    }
    // The bun of PATH may be a shim that needs the real HOME and PATH.
    bun = await succeed("bun", ["-e", "console.log(process.execPath)"], {
        cwd: at("clean"),
        env: process.env,
    });
    writeFileSync(at("config.json"), JSON.stringify(CONFIG));
    writeStandIns();
    await writeRepository();
}, SUITE_TIMEOUT_MS);

afterAll(() => {
    rmSync(root, { recursive: true, force: true });
});

describe("the hostile repository, with plain bun", () => {
    // `run`'s own git calls start no script: git's script shows there only through its reviewer's stand-in.
    it(
        "runs the preload and git's script in a plan and in each run of its reviewers",
        async () => {
            const report = at("control");

            for (const name of ["plan", "run codex", "run coderabbit"] as const) {
                const { tool, args } = COMMANDS[name];
                const outcome = await runTool([], tool, args(report));

                expect(outcome.code, outcome.stderr).toBe(0);
                expect(outcome.markers, name).toEqual([PRELOAD, FSMONITOR]);
            }
        },
        SUITE_TIMEOUT_MS,
    );

    it(
        "runs the preload in a prepare, which calls no git",
        async () => {
            const prepare = await runTool([], "label-at-creation", PREPARE);

            expect(prepare.code, prepare.stderr).toBe(0);
            expect(prepare.markers).toEqual([PRELOAD]);
        },
        SUITE_TIMEOUT_MS,
    );
});

describe("the skills' commands in the hostile repository", () => {
    const outcomes = new Map<Name, Outcome>();

    const outcomeOf = (name: Name): Outcome => {
        const outcome = outcomes.get(name);
        if (outcome === undefined) {
            throw new Error(`${name} did not run`);
        }
        return outcome;
    };

    // All of them run before anything is asserted, so a command that fails hides no other.
    beforeAll(async () => {
        for (const name of NAMES) {
            const { skill, tool, args } = COMMANDS[name];
            const words = args(at("report"));
            const flags = flagsInSkill(skill, tool, words[0]!);
            outcomes.set(name, await runTool(flags, tool, words));
        }
    }, SUITE_TIMEOUT_MS);

    it.each(NAMES)("%s runs no script of the repository", (name) => {
        expect(outcomeOf(name).markers).toEqual([]);
    });

    it("plan puts codex and coderabbit in the team", () => {
        const { code, stdout, stderr } = outcomeOf("plan");

        expect(code, stderr).toBe(0);
        expect(stdout).toBe(`${at("report")}\n`);
        const team = (readReport("plan.json") as Plan).team.map((member) => member.reviewer);
        expect(team).toEqual(expect.arrayContaining(["codex", "coderabbit"]));
    });

    it.each([
        ["codex", "codex exec review --base "],
        ["coderabbit", "coderabbit review --agent "],
    ] as const)("run %s starts the reviewer and writes what it found", (reviewer, call) => {
        const { code, stderr, calls } = outcomeOf(`run ${reviewer}`);

        expect(code, stderr).toBe(0);
        expect(calls.filter((line) => line.startsWith(call))).toHaveLength(1);
        // A reviewer that fails is recorded as skipped, with exit 0 and a file too.
        expect(readReport("reviewers", `${reviewer}.json`)).toMatchObject({
            reviewer,
            outcome: "reported",
            items: [{ kind: "finding", title: TITLE }],
        });
    });

    it("collect writes the report, short of the walkthrough no teammate wrote", () => {
        const { code, stdout, stderr } = outcomeOf("collect");

        expect(code, stderr).toBe(1);
        expect(stdout).toBe(`${at("report", "report.md")}\n`);
        expect(existsSync(at("report", "report.md"))).toBe(true);
        const report = readReport("report.json") as Report;
        expect(report.errors).toEqual([expect.stringContaining("reviewer walkthrough failed")]);
        const reported = report.reviewers.filter(({ outcome }) => outcome === "reported");
        expect(reported.map(({ reviewer }) => reviewer)).toEqual(["codex", "coderabbit"]);
    });

    it("prepare prints the state of each group", () => {
        const { code, stdout, stderr } = outcomeOf("prepare");

        expect(code, stderr).toBe(0);
        expect(stdout).toContain("\nscope: derived personal ");
        expect(stdout).toContain("\nautonomy: judge (");
    });

    it("decide prints the labels to apply", () => {
        const { code, stdout, stderr } = outcomeOf("decide");

        expect(code, stderr).toBe(0);
        expect(stdout).toBe("apply: personal, AFK, proposal\nbug: none\n");
    });
});
