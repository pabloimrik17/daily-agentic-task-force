// The guard over the skills' text (spec skill-commands, "A skill command that loads the
// directory's configuration fails the tests"; design D3). bun loads the current directory's
// bunfig.toml and .env files before a script, and reads its tsconfig.json or jsconfig.json, so
// every command of a plugin script needs all of FLAGS ahead of the script's path, and nothing
// else there but `run`. An allowlist, because bun has many options that load a file of the
// directory (--preload, -r, another --env-file) and a list of those to reject can miss one. What
// follows the path goes to the script.

import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, onTestFinished } from "vitest";

import { stripFrontmatter } from "./stages/skills.ts";

const FLAGS = ["--config=/dev/null", "--env-file=/dev/null", "--tsconfig-override=/dev/null"];
const REPOSITORY = fileURLToPath(new URL("../../../", import.meta.url));
const SKILLS_DIR = fileURLToPath(new URL("../skills/", import.meta.url));

// Any bun, whatever path names it, whose script is the plugin's root or a variable, which may
// hold it. Anything but `run`, a flag or a flag's value ends the command, so prose and another
// script's arguments do not match.
const TICK = "`";
const BUN = String.raw`(?<![\w./-])(?:[\w.~{}$-]*\/)*bun["']?`;
const TARGET = String.raw`["']?\$\{?[A-Za-z_]`;
// A shell word, in which quotes keep a space.
const PART = String.raw`(?:"[^"\n]*"|'[^'\n]*'|\\.|[^\s"'\\;&|${TICK}])`;
// An option, quoted whole or not. Only one without `=` takes the next word as its value.
const NAME = String.raw`(?:"-[^"=\n]*"|'-[^'=\n]*'|-[^\s="';&|${TICK}]+)`;
const ASSIGNED = String.raw`"-[^"=\n]*=[^"\n]*"|'-[^'=\n]*=[^'\n]*'|-[^\s="';&|${TICK}]+=${PART}*`;
const VALUE = `(?!["']?-|${TARGET})${PART}+`;
const OPTION = String.raw`(?:run|${ASSIGNED}|${NAME}(?:\s+${VALUE})?)`;
// `bun`, its options and the start of its script. The rest of the command is only read ahead,
// so that it cannot swallow the command that follows.
const COMMAND = new RegExp(
    String.raw`${BUN}((?:\s+${OPTION})*?)\s+${TARGET}(?=([^\n${TICK};&]*?)(?:$|[\n${TICK};&]| \|| bun ))`,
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
            const options = (match[1] ?? "").split(/\s+/).filter(Boolean);
            return {
                text: (match[0] + (match[2] ?? "")).replaceAll(/\s+/g, " ").trim(),
                flagged:
                    FLAGS.every((flag) => options.includes(flag)) &&
                    options.every((option) => option === "run" || FLAGS.includes(option)),
            };
        })
        .toArray();
};

const skillFiles = (directory = SKILLS_DIR): string[] =>
    readdirSync(directory, { recursive: true, withFileTypes: true })
        .map((entry) => path.join(entry.parentPath, entry.name))
        // statSync follows a symbolic link, so a linked file counts as a file.
        .filter((file) => statSync(file).isFile());

// The commands that do not give bun exactly FLAGS before the script, each behind its file's path
// from base.
const unflagged = (directory: string, base: string): string[] =>
    skillFiles(directory).flatMap((file) =>
        commands(readFileSync(file, "utf8"))
            .filter((command) => !command.flagged)
            .map((command) => `${path.relative(base, file)}: ${command.text}`),
    );

describe("the matcher of the skills' commands", () => {
    const ALL = "--config=/dev/null --env-file=/dev/null --tsconfig-override=/dev/null";
    const SCRIPT = "${CLAUDE_PLUGIN_ROOT}/src/tool/cli.ts";

    it.each([
        ["no flag", `bun ${SCRIPT} plan`],
        ["no --config", `bun --env-file=/dev/null --tsconfig-override=/dev/null ${SCRIPT} plan`],
        ["no --env-file", `bun --config=/dev/null --tsconfig-override=/dev/null ${SCRIPT} plan`],
        ["no --tsconfig-override", `bun --config=/dev/null --env-file=/dev/null ${SCRIPT} plan`],
        ["flags after the path", `bun ${SCRIPT} ${ALL} plan`],
        [
            "another value of a flag",
            `bun --config=/dev/null --env-file=.env --tsconfig-override=/dev/null ${SCRIPT}`,
        ],
        ["a flag's value apart", `bun --env-file .env ${SCRIPT}`],
        ["a quoted value apart", `bun --env-file "$FILE" ${SCRIPT}`],
        ["bun run", `bun run ${SCRIPT}`],
        ["a quoted path", `bun "${SCRIPT}" plan`],
        ["a quoted root", 'bun "${CLAUDE_PLUGIN_ROOT}"/src/tool/cli.ts'],
        ["inline code", `Run \`bun ${SCRIPT} plan\` first.`],
        ["wrapped inline code", `Run \`bun\n${SCRIPT} plan\` first.`],
        ["an allowed-tools rule", `allowed-tools: Bash(bun ${SCRIPT} *)`],
        ["a command broken with a backslash", `bun \\\n    ${SCRIPT} plan`],
        ["another env file after the flags", `bun ${ALL} --env-file=.env ${SCRIPT}`],
        ["another env file apart after the flags", `bun ${ALL} --env-file .env ${SCRIPT}`],
        ["another env file before the flags", `bun --env-file=.env ${ALL} ${SCRIPT}`],
        ["another config after the flags", `bun ${ALL} --config=bunfig.toml ${SCRIPT}`],
        ["a short config after the flags", `bun ${ALL} -c=bunfig.toml ${SCRIPT}`],
        ["a bare --config after the flags", `bun ${ALL} --config ${SCRIPT}`],
        ["a bare --env-file before the flags", `bun --env-file ${ALL} ${SCRIPT}`],
        ["another tsconfig after the flags", `bun ${ALL} --tsconfig-override=t.json ${SCRIPT}`],
        [
            "another tsconfig apart after the flags",
            `bun ${ALL} --tsconfig-override t.json ${SCRIPT}`,
        ],
        ["a preload after the flags", `bun ${ALL} --preload ./setup.ts ${SCRIPT}`],
        ["a preload with = after the flags", `bun ${ALL} --preload=./setup.ts ${SCRIPT}`],
        ["a short preload after the flags", `bun ${ALL} -r ./setup.ts ${SCRIPT}`],
        ["bun named by a path", `/opt/homebrew/bin/bun ${SCRIPT} plan`],
        ["bun named by a quoted path", `"$HOME/.bun/bin/bun" ${SCRIPT} plan`],
        ["the script in a variable", `CLI=${SCRIPT}\nbun "$CLI" plan`],
        ["the script in a braced variable", "bun ${CLI} plan"],
        ["a whole quoted option", `bun "--env-file=.env" ${SCRIPT}`],
        ["a whole quoted option after the flags", `bun ${ALL} "--env-file=.env" ${SCRIPT}`],
        ["a value with a space after =", `bun --env-file="my env" ${SCRIPT}`],
        ["a value with a space after = and the flags", `bun ${ALL} --env-file="my env" ${SCRIPT}`],
        ["a value with a space apart", `bun --env-file "my env" ${SCRIPT}`],
        ["a value with an escaped space after =", `bun --env-file=my\\ env ${SCRIPT}`],
        ["a value with an escaped space and the flags", `bun ${ALL} --env-file=my\\ env ${SCRIPT}`],
        ["a value with an escaped space apart", `bun --env-file my\\ env ${SCRIPT}`],
        ["a value with a space apart after the flags", `bun ${ALL} --env-file 'my env' ${SCRIPT}`],
    ])("reports %s", (_, sample) => {
        expect(commands(sample).map((command) => command.flagged)).toEqual([false]);
    });

    it.each([
        ["the three flags", `bun ${ALL} ${SCRIPT} plan`],
        ["the flags and run", `bun ${ALL} run ${SCRIPT}`],
        ["the script in a variable", `bun ${ALL} "$CLI" plan`],
        ["a quoted path", `bun ${ALL} '${SCRIPT}'`],
        ["inline code", `Run \`bun ${ALL} ${SCRIPT}\` first.`],
        ["an allowed-tools rule", `allowed-tools: Bash(bun ${ALL} ${SCRIPT} *)`],
        [
            "a broken command",
            `bun --config=/dev/null \\\n  --env-file=/dev/null \\\n  --tsconfig-override=/dev/null \\\n  ${SCRIPT}`,
        ],
    ])("accepts %s", (_, sample) => {
        expect(commands(sample).map((command) => command.flagged)).toEqual([true]);
    });

    it.each([
        ["bare first", `bun ${SCRIPT} plan && bun ${ALL} ${SCRIPT} collect`, [false, true]],
        ["flagged first", `bun ${ALL} ${SCRIPT} plan; bun ${SCRIPT} collect`, [true, false]],
        ["two spans", `\`bun ${ALL} ${SCRIPT}\` or \`bun ${SCRIPT}\``, [true, false]],
        [
            "two rules, flagged first",
            `Bash(bun ${ALL} ${SCRIPT} *), Bash(bun ${SCRIPT} *)`,
            [true, false],
        ],
        [
            "two rules, bare first",
            `Bash(bun ${SCRIPT} *), Bash(bun ${ALL} ${SCRIPT} *)`,
            [false, true],
        ],
        ["an unspaced pipe", `bun ${ALL} ${SCRIPT} a|bun ${SCRIPT} b`, [true, false]],
    ])("judges two commands on one line apart, %s", (_, sample, flagged) => {
        expect(commands(sample).map((command) => command.flagged)).toEqual(flagged);
    });

    it.each([
        ["plain prose", `The tools run with bun, from ${SCRIPT}.`],
        ["another path", "bun run test && bun scripts/check.ts"],
        ["another script given the path", `bun scripts/check.ts ${SCRIPT}`],
        ["another program", `bunx ${SCRIPT}`],
        ["another script given a variable", 'bun scripts/check.ts "$CLI"'],
        ["a variable in the next command after ;", 'bun --version; echo "$HOME"'],
        ["a variable in the next command after &&", 'bun --version && echo "$HOME"'],
        ["prose naming bun by a path", `Install /opt/homebrew/bin/bun, then read ${SCRIPT}.`],
        ["another script after a flag with its value", `bun ${ALL} scripts/check.ts ${SCRIPT}`],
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
        const offenders = unflagged(SKILLS_DIR, REPOSITORY);

        expect(
            offenders,
            `a command must give bun exactly ${FLAGS.join(" ")} before the script, and no other option but run:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("start with the prefix of their skill's allowed-tools rule", () => {
        const skills = skillFiles().filter((file) => path.basename(file) === "SKILL.md");
        const offenders = skills.flatMap((file) => {
            const skill = path.basename(path.dirname(file));
            const text = readFileSync(file, "utf8");
            const body = stripFrontmatter(text);
            const frontmatter = text.slice(0, text.indexOf(body));
            const prefix = /^allowed-tools: Bash\((.+) \*\)$/m.exec(frontmatter)?.[1];
            return commands(body)
                .filter((command) => prefix === undefined || !command.text.startsWith(prefix))
                .map((command) => `${skill}: ${command.text}`);
        });

        expect(offenders, `not matched by allowed-tools:\n${offenders.join("\n")}`).toEqual([]);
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

        const offenders = unflagged(directory, directory);

        expect(offenders.toSorted()).toEqual(files.map((file) => `${file}: ${command}`).toSorted());
    });

    it("are reported in a file of a skill that is a symbolic link", () => {
        const directory = mkdtempSync(path.join(tmpdir(), "skill-commands-"));
        onTestFinished(() => {
            rmSync(directory, { recursive: true, force: true });
        });
        const command = "bun ${CLAUDE_PLUGIN_ROOT}/src/tool/cli.ts plan";
        const skills = path.join(directory, "skills");
        const outside = path.join(directory, "outside");
        mkdirSync(path.join(skills, "some-skill"), { recursive: true });
        mkdirSync(path.join(outside, "folder"), { recursive: true });
        writeFileSync(path.join(outside, "file.md"), `${command}\n`);
        writeFileSync(path.join(outside, "folder", "inner.md"), `${command}\n`);
        symlinkSync(path.join(outside, "file.md"), path.join(skills, "some-skill", "linked.md"));
        symlinkSync(path.join(outside, "folder"), path.join(skills, "some-skill", "linked"));

        const offenders = unflagged(skills, skills);

        expect(offenders.toSorted()).toEqual(
            ["some-skill/linked.md", "some-skill/linked/inner.md"].map(
                (file) => `${file}: ${command}`,
            ),
        );
    });
});
