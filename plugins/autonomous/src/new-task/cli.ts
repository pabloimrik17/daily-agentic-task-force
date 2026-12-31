import { parseArgs } from "node:util";

import { loadConfig, type AutonomousConfig, type Source } from "../config.ts";
import { execCommand, type Exec } from "../exec.ts";
import { isScope } from "../label-contract/contract.ts";
import { checkNewTask, NEW_TASK_STAGES, type CheckInput } from "./check.ts";
import { readFacts } from "./facts.ts";

export const USAGE = `Usage:
  cli.ts facts
  cli.ts check --source linear --project <name>        [--stage <grill-me|proposal>] [--scope <work|personal>]
  cli.ts check --source beads  --label <name>...       [--stage <grill-me|proposal>] [--scope <work|personal>]
  cli.ts check --source github --repo <owner/name>     [--stage <grill-me|proposal>] [--scope <work|personal>]

Prints one JSON object. Exit code 0: pass. 3: refused, or something cannot be read. 1: usage error.
When only the machine scope cannot be read, facts still exits 0 and gives the reason in scopes.error.
A value that starts with a dash is given as --label=<value>.`;

const DESTINATION_FLAGS = { linear: "project", beads: "label", github: "repo" } as const;

// `multiple` on every flag, since parseArgs would keep the last of a repeated one in silence.
const FLAG = { type: "string", multiple: true } as const;
const OPTIONS = {
    source: FLAG,
    project: FLAG,
    label: FLAG,
    repo: FLAG,
    stage: FLAG,
    scope: FLAG,
} as const;

class UsageError extends Error {
    override name = "UsageError";
}

// After the runtime and the script.
const FIRST_ARGUMENT = 2;

const EXIT = { pass: 0, usage: 1, refused: 3 } as const;

type Flags = Partial<Record<keyof typeof OPTIONS, string[]>>;

const parseFlags = (args: string[]): Flags => {
    let flags: Flags;
    try {
        flags = parseArgs({ args, options: OPTIONS, strict: true }).values;
    } catch (error) {
        throw new UsageError((error as Error).message);
    }
    for (const [name, values] of Object.entries(flags)) {
        if (values.some((value) => value.trim() === "")) {
            throw new UsageError(`missing value for --${name}`);
        }
        if (name !== "label" && values.length > 1) {
            throw new UsageError(`--${name} given twice`);
        }
    }
    return flags;
};

const isSource = (value: string): value is Source => Object.hasOwn(DESTINATION_FLAGS, value);

const sourceOf = (flags: Flags): Source => {
    const source = flags.source?.[0];
    if (source === undefined) {
        throw new UsageError("--source is required");
    }
    if (!isSource(source)) {
        throw new UsageError(`invalid --source: ${source}`);
    }
    return source;
};

const checkDestinationFlags = (source: Source, flags: Flags): void => {
    const wanted = DESTINATION_FLAGS[source];
    for (const flag of Object.values(DESTINATION_FLAGS)) {
        if (flag !== wanted && flags[flag] !== undefined) {
            throw new UsageError(`--${flag} is not accepted for ${source}`);
        }
    }
    if (flags[wanted] === undefined) {
        throw new UsageError(`--${wanted} is required for ${source}`);
    }
};

const destinationOf = (flags: Flags): CheckInput["destination"] => {
    const source = sourceOf(flags);
    checkDestinationFlags(source, flags);
    return {
        source,
        project: flags.project?.[0] ?? null,
        labels: flags.label ?? [],
        repository: flags.repo?.[0] ?? null,
    };
};

const stageOf = (flags: Flags): CheckInput["stage"] => {
    const value = flags.stage?.[0];
    const stage = NEW_TASK_STAGES.find((known) => known === value);
    if (value !== undefined && stage === undefined) {
        throw new UsageError(`invalid --stage: ${value}`);
    }
    return stage;
};

const scopeOf = (flags: Flags): CheckInput["scope"] => {
    const value = flags.scope?.[0];
    if (value !== undefined && !isScope(value)) {
        throw new UsageError(`invalid --scope: ${value}`);
    }
    return value;
};

type Mode = (config: AutonomousConfig, chezmoi: Exec) => Promise<object>;

const parse = ([mode, ...args]: readonly string[]): Mode => {
    if (mode === "facts") {
        if (args.length > 0) {
            throw new UsageError(`facts takes no arguments: ${args.join(" ")}`);
        }
        return async (config, chezmoi) => ({ ok: true, ...(await readFacts(config, chezmoi)) });
    }
    if (mode !== "check") {
        throw new UsageError("expected facts or check");
    }
    const flags = parseFlags(args);
    const input: CheckInput = {
        destination: destinationOf(flags),
        stage: stageOf(flags),
        scope: scopeOf(flags),
    };
    return async (config, chezmoi) => checkNewTask(input, config, chezmoi);
};

interface MainDependencies {
    env: Record<string, string | undefined>;
    readConfig?: (path: string) => string;
    chezmoi: Exec;
    stdout: (text: string) => void;
    stderr: (text: string) => void;
}

const run = async (mode: Mode, dependencies: MainDependencies): Promise<object> => {
    const load = loadConfig(dependencies.env, dependencies.readConfig);
    if (!load.ok) {
        return { ok: false, reasons: [load.error] };
    }
    try {
        return await mode(load.config, dependencies.chezmoi);
    } catch (error) {
        return { ok: false, reasons: [(error as Error).message] };
    }
};

export const main = async (
    argv: readonly string[],
    dependencies: MainDependencies,
): Promise<number> => {
    let mode: Mode;
    try {
        mode = parse(argv);
    } catch (error) {
        if (!(error instanceof UsageError)) {
            throw error;
        }
        dependencies.stderr(`${error.message}\n${USAGE}`);
        return EXIT.usage;
    }
    const result = await run(mode, dependencies);
    dependencies.stdout(JSON.stringify(result));
    return "ok" in result && result.ok === true ? EXIT.pass : EXIT.refused;
};

if (import.meta.main) {
    const argv = process.argv.slice(FIRST_ARGUMENT);
    process.exitCode = await main(argv, {
        env: process.env,
        chezmoi: execCommand("chezmoi"),
        stdout: (value) => {
            process.stdout.write(`${value}\n`);
        },
        stderr: (value) => {
            process.stderr.write(`${value}\n`);
        },
    });
}
