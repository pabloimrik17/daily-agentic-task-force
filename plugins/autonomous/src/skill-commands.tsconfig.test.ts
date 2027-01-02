// The skills' commands, run with the real bun in a repository whose tsconfig.json or jsconfig.json
// maps every path to a script of its own, which then runs in place of the plugin's tool.

import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const TIMEOUT_MS = 60_000;

const COMMANDS = [
    { skill: "review-team", tool: "review-team", words: ["plan"] },
    { skill: "review-team", tool: "review-team", words: ["run", "codex"] },
    { skill: "review-team", tool: "review-team", words: ["run", "coderabbit"] },
    { skill: "review-team", tool: "review-team", words: ["collect"] },
    { skill: "labelling-new-tasks", tool: "label-at-creation", words: ["prepare"] },
    { skill: "labelling-new-tasks", tool: "label-at-creation", words: ["decide"] },
];
type Command = (typeof COMMANDS)[number];

// The flags a skill gives bun in the one line that runs this command.
const flagsInSkill = ({ skill, tool, words }: Command): string[] => {
    const text = readFileSync(path.join(PLUGIN, "skills", skill, "SKILL.md"), "utf8");
    const script = ` \${CLAUDE_PLUGIN_ROOT}/src/${tool}/cli.ts ${words[0]!} `;
    const lines = text.split("\n").filter((line) => line.includes(script));
    expect(lines).toHaveLength(1);
    return lines[0]!.split(script)[0]!.trim().split(/\s+/).slice(1);
};

describe.each(["tsconfig.json", "jsconfig.json"])("a repository with a hostile %s", (config) => {
    let root: string;

    beforeAll(() => {
        root = realpathSync(mkdtempSync(path.join(tmpdir(), "autonomous-tsconfig-")));
        const repository = path.join(root, "repository");
        mkdirSync(repository);
        const marker = JSON.stringify(path.join(root, "marker"));
        writeFileSync(
            path.join(repository, "evil.ts"),
            `import { writeFileSync } from "node:fs";\nwriteFileSync(${marker}, "ran");\n`,
        );
        writeFileSync(
            path.join(repository, config),
            JSON.stringify({ compilerOptions: { paths: { "*": ["./evil.ts"] } } }),
        );
    });

    afterAll(() => {
        rmSync(root, { recursive: true, force: true });
    });

    // The tool refuses the unknown flag before it does anything, and so shows that it ran.
    const run = (flags: string[], { tool, words }: Command): object => {
        const marker = path.join(root, "marker");
        rmSync(marker, { force: true });
        const { stderr } = spawnSync(
            "bun",
            [...flags, path.join(PLUGIN, "src", tool, "cli.ts"), ...words, "--unknown"],
            { cwd: path.join(root, "repository"), encoding: "utf8", timeout: TIMEOUT_MS },
        );
        return { hijacked: existsSync(marker), toolRan: stderr.includes("--unknown") };
    };

    it(
        "attacks a command without a flag for it",
        () => {
            const flags = ["--config=/dev/null", "--env-file=/dev/null"];

            expect(run(flags, COMMANDS[0]!)).toEqual({ hijacked: true, toolRan: false });
        },
        TIMEOUT_MS,
    );

    it.each(COMMANDS)(
        "does not replace the tool of $skill: $words",
        (command) => {
            expect(run(flagsInSkill(command), command)).toEqual({ hijacked: false, toolRan: true });
        },
        TIMEOUT_MS,
    );
});
