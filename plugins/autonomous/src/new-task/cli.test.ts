import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AutonomousConfig } from "../config.ts";
import type { ExecResult } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { workTask } from "../select/test-fixtures.ts";
import { inferRepository, listRepositories } from "../workspace/infer.ts";
import { main, USAGE } from "./cli.ts";

const CONFIG_PATH = "/home/me/.config/autonomous/config.json";
const PERSONAL: ExecResult = { ok: true, stdout: '{"machineType":"personal"}' };
const WORK: ExecResult = { ok: true, stdout: '{"machineType":"work"}' };
const UNREADABLE: ExecResult = { ok: false, error: "chezmoi: command not found" };

let root: string;
let settings: AutonomousConfig;

beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "new-task-"));
    settings = { ...config(), workspace: { root } };
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

const clone = (name: string): string => {
    mkdirSync(path.join(root, name, ".git"), { recursive: true });
    return path.join(root, name);
};

interface Machine {
    chezmoi?: ExecResult;
    readConfig?: () => string;
}

interface Invocation {
    code: number;
    output: unknown;
    stderr: string;
    chezmoiCalls: number;
}

const invoke = async (
    argv: string[],
    { chezmoi = PERSONAL, readConfig }: Machine = {},
): Promise<Invocation> => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    let chezmoiCalls = 0;
    const code = await main(argv, {
        env: { AUTONOMOUS_CONFIG: CONFIG_PATH },
        readConfig: readConfig ?? ((): string => JSON.stringify(settings)),
        chezmoi: async () => {
            chezmoiCalls += 1;
            return Promise.resolve(chezmoi);
        },
        stdout: (value) => {
            stdout.push(value);
        },
        stderr: (value) => {
            stderr.push(value);
        },
    });
    const output: unknown = stdout.length === 0 ? null : JSON.parse(stdout.join("\n"));
    return { code, output, stderr: stderr.join("\n"), chezmoiCalls };
};

const missingFile = (): string => {
    throw Object.assign(new Error("no such file"), { code: "ENOENT" });
};

const refusal = (...reasons: unknown[]): object => ({ ok: false, reasons });

describe("facts", () => {
    it("prints the threshold, the scopes, the sources and the folder names of the clones", async () => {
        clone("monolab");
        clone("dotfiles");
        mkdirSync(path.join(root, "notes"));

        const { code, output } = await invoke(["facts"], { chezmoi: WORK });

        expect(code).toBe(0);
        expect(output).toEqual({
            ok: true,
            threshold: 0.95,
            scopes: { accepted: ["work", "personal"] },
            sources: {
                linear: { enabled: true },
                beads: { enabled: true, directory: "/repo" },
                github: { enabled: true, repos: ["owner/repo"] },
            },
            repositories: ["dotfiles", "monolab"],
        });
    });

    it("accepts only personal on a personal machine", async () => {
        const { output } = await invoke(["facts"]);

        expect(output).toMatchObject({ scopes: { accepted: ["personal"] } });
    });

    it("says why the machine scope cannot be read, and still prints the rest", async () => {
        clone("monolab");

        const { code, output } = await invoke(["facts"], { chezmoi: UNREADABLE });

        expect(code).toBe(0);
        expect(output).toMatchObject({
            ok: true,
            scopes: { error: "chezmoi data: chezmoi: command not found" },
            repositories: ["monolab"],
        });
    });

    it("shows a disabled source as disabled", async () => {
        settings.sources.beads.enabled = false;

        const { code, output } = await invoke(["facts"]);

        expect(code).toBe(0);
        expect(output).toMatchObject({
            sources: { linear: { enabled: true }, beads: { enabled: false } },
        });
    });

    it("exits 3 naming the path of a missing configuration", async () => {
        const { code, output } = await invoke(["facts"], { readConfig: missingFile });

        expect(code).toBe(3);
        expect(output).toEqual(refusal(expect.stringContaining(CONFIG_PATH)));
    });

    it("exits 3 naming the path of an invalid configuration", async () => {
        const { code, output } = await invoke(["facts"], { readConfig: () => "{}" });

        expect(code).toBe(3);
        expect(output).toEqual(refusal(expect.stringContaining(CONFIG_PATH)));
    });

    it("exits 3 with the reason when the workspace root cannot be read", async () => {
        settings.workspace.root = path.join(root, "missing");

        const { code, output } = await invoke(["facts"]);

        expect(code).toBe(3);
        expect(output).toEqual(
            refusal(expect.stringContaining(`${settings.workspace.root} cannot be read`)),
        );
    });
});

describe("check", () => {
    it.each([
        ["linear", ["--project", "Mono Lab (v2)"], "mono-lab-v2", "Mono Lab (v2)"],
        ["beads", ["--label", "work", "--label", "mono lab"], "mono-lab", "mono lab"],
        ["github", ["--repo", "owner/repo"], "repo", "repo"],
    ])("passes for %s", async (source, destination, folder, inferredFrom) => {
        const repository = clone(folder);
        mkdirSync(path.join(repository, "openspec"));
        clone("other");

        const { code, output } = await invoke([
            "check",
            "--source",
            source,
            ...destination,
            "--stage",
            "proposal",
            "--scope",
            "personal",
        ]);

        expect(output).toEqual({ ok: true, repository, inferredFrom });
        expect(code).toBe(0);
    });

    it("checks a destination alone without reading the machine scope", async () => {
        clone("monolab");

        const { code, chezmoiCalls } = await invoke(
            ["check", "--source", "linear", "--project", "Monolab"],
            { chezmoi: UNREADABLE },
        );

        expect({ code, chezmoiCalls }).toEqual({ code: 0, chezmoiCalls: 0 });
    });

    it("Project without a clone", async () => {
        clone("monolab");

        const { code, output } = await invoke([
            "check",
            "--source",
            "linear",
            "--project",
            "Elsewhere",
        ]);

        expect(code).toBe(3);
        expect(output).toEqual(refusal(expect.stringContaining("linear signals [Elsewhere]")));
    });

    it("Labels that name two repositories", async () => {
        const first = clone("dotfiles");
        const second = clone("monolab");

        const { code, output } = await invoke([
            "check",
            "--source",
            "beads",
            "--label",
            "monolab",
            "--label",
            "dotfiles",
        ]);

        expect(code).toBe(3);
        expect(output).toEqual(
            refusal(`several repositories match: ${first} (dotfiles), ${second} (monolab)`),
        );
    });

    it.each(["other/monolab", "Owner/Repo"])(
        "GitHub repository outside the configuration: %s, spelled as launch compares it",
        async (repository) => {
            clone("monolab");
            clone("repo");

            const { code, output } = await invoke([
                "check",
                "--source",
                "github",
                "--repo",
                repository,
            ]);

            expect(code).toBe(3);
            expect(output).toEqual(refusal(`sources.github.repos does not list ${repository}`));
        },
    );

    it("Proposal in a repository without OpenSpec", async () => {
        const repository = clone("monolab");
        const destination = ["check", "--source", "linear", "--project", "monolab"];

        const proposal = await invoke([...destination, "--stage", "proposal"]);
        const grill = await invoke([...destination, "--stage", "grill-me"]);

        expect(proposal.code).toBe(3);
        expect(proposal.output).toEqual(
            refusal(
                `the repository ${repository} has no OpenSpec root: ${path.join(repository, "openspec")} is not a directory`,
            ),
        );
        expect(grill.code).toBe(0);
    });

    it("Work task on a personal machine", async () => {
        clone("monolab");
        const argv = ["check", "--source", "linear", "--project", "monolab", "--scope", "work"];

        const personal = await invoke(argv);
        const work = await invoke(argv, { chezmoi: WORK });

        expect(personal.code).toBe(3);
        expect(personal.output).toEqual(
            refusal("this machine does not accept work, only personal"),
        );
        expect(work.code).toBe(0);
    });

    it("refuses a scope when the machine scope cannot be read", async () => {
        clone("monolab");

        const { code, output } = await invoke(
            ["check", "--source", "linear", "--project", "monolab", "--scope", "personal"],
            { chezmoi: UNREADABLE },
        );

        expect(code).toBe(3);
        expect(output).toEqual(refusal("chezmoi data: chezmoi: command not found"));
    });

    it("refuses a disabled source", async () => {
        clone("monolab");
        settings.sources.linear.enabled = false;

        const { code, output } = await invoke([
            "check",
            "--source",
            "linear",
            "--project",
            "monolab",
        ]);

        expect(code).toBe(3);
        expect(output).toEqual(refusal("linear is not enabled"));
    });

    it("reports every refusal at once", async () => {
        const repository = clone("monolab");
        settings.sources.linear.enabled = false;

        const { code, output } = await invoke([
            "check",
            "--source",
            "linear",
            "--project",
            "monolab",
            "--stage",
            "proposal",
            "--scope",
            "work",
        ]);

        expect(code).toBe(3);
        expect(output).toEqual(
            refusal(
                "linear is not enabled",
                `the repository ${repository} has no OpenSpec root: ${path.join(repository, "openspec")} is not a directory`,
                "this machine does not accept work, only personal",
            ),
        );
    });

    it.each([
        ["one match", ["Daily_agentic task-Force!", "AFK"]],
        ["no match", ["elsewhere"]],
        ["several matches", ["monolab", "daily agentic task force"]],
    ])("answers as inferRepository does for the same task: %s", async (_, labels) => {
        clone("daily-agentic-task-force");
        clone("monolab");
        const inferred = inferRepository(
            workTask("beads", "bd-1", labels),
            await listRepositories(root),
        );

        const { output } = await invoke([
            "check",
            "--source",
            "beads",
            ...labels.flatMap((label) => ["--label", label]),
        ]);

        expect(output).toEqual(inferred.ok ? inferred : refusal(inferred.reason));
    });
});

const LINEAR = ["check", "--source", "linear", "--project", "monolab"];

describe("usage errors", () => {
    it.each([
        ["no mode", [], "expected facts or check"],
        ["an unknown mode", ["create"], "expected facts or check"],
        ["an argument to facts", ["facts", "--source", "linear"], "facts takes no arguments"],
        ["an unknown flag", [...LINEAR, "--title", "x"], "--title"],
        ["a stray word", [...LINEAR, "stray"], "'stray'"],
        ["a flag with no value", ["check", "--source", "linear", "--project"], "--project"],
        ["a flag as a value", ["check", "--source", "beads", "--label", "--stage"], "--label"],
        ["an empty value", ["check", "--source", "linear", "--project", ""], "--project"],
        ["no source", ["check", "--project", "monolab"], "--source is required"],
        ["an invalid source", ["check", "--source", "jira"], "invalid --source: jira"],
        ["no destination", ["check", "--source", "beads"], "--label is required for beads"],
        ["another source's flag", [...LINEAR, "--label", "x"], "--label is not accepted"],
        ["a repeated flag", [...LINEAR, "--project", "x"], "--project given twice"],
        ["an invalid stage", [...LINEAR, "--stage", "implement"], "invalid --stage: implement"],
        ["an invalid scope", [...LINEAR, "--scope", "home"], "invalid --scope: home"],
    ])("exits 1 for %s", async (_, argv, message) => {
        const { code, output, stderr } = await invoke(argv);

        expect(code).toBe(1);
        expect(output).toBeNull();
        expect(stderr.replace(USAGE, "")).toContain(message);
        expect(stderr).toContain(USAGE);
    });
});
