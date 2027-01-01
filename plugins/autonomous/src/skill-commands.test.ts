// The guard over the skills' text (spec skill-commands, "A skill command that loads the
// directory's configuration fails the tests"; design D3). bun loads the current directory's
// bunfig.toml and .env files before a script, so every command of a plugin script needs both
// flags ahead of the script's path, and no other --env-file, --config or -c there, which would
// load the files again: what follows the path goes to the script.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, onTestFinished } from "vitest";

import { stripFrontmatter } from "./stages/skills.ts";

const FLAGS = ["--config=/dev/null", "--env-file=/dev/null"];
// An option that names a configuration or environment file: only FLAGS may be one.
const FILE_OPTION = /^(?:--(?:config|env-file)(?:=|$)|-c)/;
const REPOSITORY = fileURLToPath(new URL("../../../", import.meta.url));
const SKILLS_DIR = fileURLToPath(new URL("../skills/", import.meta.url));

// A word of a command, short of the plugin's path. Anything but `run`, a flag or a flag's value
// ends the command, so prose and another script's arguments do not match.
const TICK = "`";
const ROOT = String.raw`["']?\$\{CLAUDE_PLUGIN_ROOT\}`;
const OPTION = String.raw`(?:run|-[^\s=${TICK}]+(?:=[^\s${TICK}]*|\s+(?!-|${ROOT})[^\s${TICK}]+)?)`;
// `bun`, its options and the plugin's root. The rest of the command is only read ahead, so that
// it cannot swallow the command that follows.
const COMMAND = new RegExp(
    String.raw`(?<![\w./-])bun((?:\s+${OPTION})*?)\s+${ROOT}(?=([^\n${TICK};&]*?)(?:$|[\n${TICK};&]| \|| bun ))`,
    "g",
);

interface Command {
    text: string;
    flagged: boolean;
}

const commands = (markdown: string): Command[] => {
    const joined = markdown.replaceAll(/\\\r?\n/g, "");
    return joined
        .matchAll(COMMAND)
        .map((match) => {
            const options = new Set((match[1] ?? "").split(/\s+/));
            return {
                text: (match[0] + (match[2] ?? "")).replaceAll(/\s+/g, " ").trim(),
                flagged:
                    FLAGS.every((flag) => options.has(flag)) &&
                    [...options].every(
                        (option) => FLAGS.includes(option) || !FILE_OPTION.test(option),
                    ),
            };
        })
        .toArray();
};

const skillFiles = (directory = SKILLS_DIR): string[] =>
    readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name));

describe("the matcher of the skills' commands", () => {
    const BOTH = "--config=/dev/null --env-file=/dev/null";
    const SCRIPT = "${CLAUDE_PLUGIN_ROOT}/src/tool/cli.ts";

    it.each([
        ["no flag", `bun ${SCRIPT} plan`],
        ["only --config", `bun --config=/dev/null ${SCRIPT} plan`],
        ["only --env-file", `bun --env-file=/dev/null ${SCRIPT} plan`],
        ["flags after the path", `bun ${SCRIPT} ${BOTH} plan`],
        ["another value of a flag", `bun --config=/dev/null --env-file=.env ${SCRIPT}`],
        ["a flag's value apart", `bun --env-file .env ${SCRIPT}`],
        ["a quoted value apart", `bun --env-file "$FILE" ${SCRIPT}`],
        ["bun run", `bun run ${SCRIPT}`],
        ["a quoted path", `bun "${SCRIPT}" plan`],
        ["a quoted root", 'bun "${CLAUDE_PLUGIN_ROOT}"/src/tool/cli.ts'],
        ["inline code", `Run \`bun ${SCRIPT} plan\` first.`],
        ["wrapped inline code", `Run \`bun\n${SCRIPT} plan\` first.`],
        ["an allowed-tools rule", `allowed-tools: Bash(bun ${SCRIPT} *)`],
        ["a command broken with a backslash", `bun \\\n    ${SCRIPT} plan`],
        ["another env file after both flags", `bun ${BOTH} --env-file=.env ${SCRIPT}`],
        ["another env file apart after both flags", `bun ${BOTH} --env-file .env ${SCRIPT}`],
        ["another env file before both flags", `bun --env-file=.env ${BOTH} ${SCRIPT}`],
        ["another config after both flags", `bun ${BOTH} --config=bunfig.toml ${SCRIPT}`],
        ["a short config after both flags", `bun ${BOTH} -c=bunfig.toml ${SCRIPT}`],
        ["a bare --config after both flags", `bun ${BOTH} --config ${SCRIPT}`],
        ["a bare --env-file before both flags", `bun --env-file ${BOTH} ${SCRIPT}`],
    ])("reports %s", (_, sample) => {
        expect(commands(sample).map((command) => command.flagged)).toEqual([false]);
    });

    it.each([
        ["both flags", `bun ${BOTH} ${SCRIPT} plan`],
        ["both flags and run", `bun ${BOTH} run ${SCRIPT}`],
        ["a quoted path", `bun ${BOTH} '${SCRIPT}'`],
        ["inline code", `Run \`bun ${BOTH} ${SCRIPT}\` first.`],
        ["an allowed-tools rule", `allowed-tools: Bash(bun ${BOTH} ${SCRIPT} *)`],
        ["a broken command", `bun --config=/dev/null \\\n  --env-file=/dev/null \\\n  ${SCRIPT}`],
    ])("accepts %s", (_, sample) => {
        expect(commands(sample).map((command) => command.flagged)).toEqual([true]);
    });

    it.each([
        ["bare first", `bun ${SCRIPT} plan && bun ${BOTH} ${SCRIPT} collect`, [false, true]],
        ["flagged first", `bun ${BOTH} ${SCRIPT} plan; bun ${SCRIPT} collect`, [true, false]],
        ["two spans", `\`bun ${BOTH} ${SCRIPT}\` or \`bun ${SCRIPT}\``, [true, false]],
        [
            "two rules, flagged first",
            `Bash(bun ${BOTH} ${SCRIPT} *), Bash(bun ${SCRIPT} *)`,
            [true, false],
        ],
        [
            "two rules, bare first",
            `Bash(bun ${SCRIPT} *), Bash(bun ${BOTH} ${SCRIPT} *)`,
            [false, true],
        ],
        ["an unspaced pipe", `bun ${BOTH} ${SCRIPT} a|bun ${SCRIPT} b`, [true, false]],
    ])("judges two commands on one line apart, %s", (_, sample, flagged) => {
        expect(commands(sample).map((command) => command.flagged)).toEqual(flagged);
    });

    it.each([
        ["plain prose", `The tools run with bun, from ${SCRIPT}.`],
        ["another path", "bun run test && bun scripts/check.ts"],
        ["another script given the path", `bun scripts/check.ts ${SCRIPT}`],
        ["another program", `bunx ${SCRIPT}`],
        ["another script after a flag with its value", `bun ${BOTH} scripts/check.ts ${SCRIPT}`],
    ])("ignores %s", (_, sample) => {
        expect(commands(sample)).toEqual([]);
    });
});

describe("the commands of the skills", () => {
    it.each(["review-team", "labelling-new-tasks"])(
        "are found in %s, the allowed-tools rule included",
        (skill) => {
            const text = readFileSync(path.join(SKILLS_DIR, skill, "SKILL.md"), "utf8");
            const body = stripFrontmatter(text);
            const frontmatter = text.slice(0, text.indexOf(body));

            expect(commands(frontmatter)).not.toEqual([]);
            expect(commands(body)).not.toEqual([]);
        },
    );

    it("keep bun from loading the current directory's configuration", () => {
        const offenders = skillFiles().flatMap((file) =>
            commands(readFileSync(file, "utf8"))
                .filter((command) => !command.flagged)
                .map((command) => `${path.relative(REPOSITORY, file)}: ${command.text}`),
        );

        expect(offenders, `not only ${FLAGS.join(" ")}:\n${offenders.join("\n")}`).toEqual([]);
    });

    it("are reported in every file of a skill, whatever its name", () => {
        const directory = mkdtempSync(path.join(tmpdir(), "skill-commands-"));
        onTestFinished(() => {
            rmSync(directory, { recursive: true, force: true });
        });
        const command = "bun ${CLAUDE_PLUGIN_ROOT}/src/tool/cli.ts plan";
        const files = [
            "some-skill/SKILL.md",
            "some-skill/scripts/run",
            "some-skill/scripts/run.sh",
        ];
        mkdirSync(path.join(directory, "some-skill", "scripts"), { recursive: true });
        for (const file of files) {
            writeFileSync(path.join(directory, file), `${command}\n`);
        }

        const offenders = skillFiles(directory).flatMap((file) =>
            commands(readFileSync(file, "utf8"))
                .filter((found) => !found.flagged)
                .map((found) => `${path.relative(directory, file)}: ${found.text}`),
        );

        expect(offenders.toSorted()).toEqual(files.map((file) => `${file}: ${command}`).toSorted());
    });
});
