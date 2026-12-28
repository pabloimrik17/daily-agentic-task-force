import { readFileSync } from "node:fs";

import { loadConfig, type Source } from "../config.ts";
import { DECIDED_GROUPS, type DecidedGroup } from "../label-contract/contract.ts";
import type { JudgedBug } from "./bug.ts";
import { check, prepare, type CheckInput, type JudgedGroup } from "./check.ts";

export const USAGE = `Usage:
  cli.ts prepare --source <linear|beads|github> [--repo <owner/name>] [--label <name>]... [--type <name>]
  cli.ts decide  --source <linear|beads|github> [--repo <owner/name>] [--label <name>]... [--type <name>] [--judged <scope|autonomy>=<label>[,<label>]@<confidence>]... [--judged bug=bug@<confidence>]`;

interface Parsed {
    mode: "prepare" | "decide";
    input: CheckInput;
    judged: JudgedGroup[];
    bug?: JudgedBug;
}

type ParseResult = { ok: true; value: Parsed } | { ok: false; error: string };

interface Draft {
    mode: Parsed["mode"];
    source?: Source;
    repo?: string;
    labels: string[];
    type?: string;
    judged: JudgedGroup[];
    bug?: JudgedBug;
}

// Each handler records one flag's value and returns an error, if any.
type FlagHandler = (draft: Draft, value: string) => string | undefined;

const SOURCES: ReadonlySet<string> = new Set(["linear", "beads", "github"]);

// The stage is never judged: it follows the autonomy.
const JUDGED = new RegExp(String.raw`^(${DECIDED_GROUPS.join("|")})=(.*)@(\d+(?:\.\d+)?)$`);

// The bug is not a group: its only label is `bug`, so only its confidence is given.
const JUDGED_BUG = /^bug=bug@(\d+(?:\.\d+)?)$/;

function parseBug(value: string, draft: Draft): string | undefined {
    const match = JUDGED_BUG.exec(value);
    if (!match) return `invalid --judged: ${value}`;
    const confidence = Number(match[1]);
    if (confidence > 1) return `--judged confidence must be in [0, 1]: ${value}`;
    if (draft.bug !== undefined) return "--judged bug given twice";
    draft.bug = { confidence };
    return undefined;
}

function parseJudged(value: string, judged: readonly JudgedGroup[]): JudgedGroup | string {
    const match = JUDGED.exec(value);
    if (!match) return `invalid --judged: ${value}`;
    const group = match[1] as DecidedGroup;
    const confidence = Number(match[3]);
    if (confidence < 0 || confidence > 1) {
        return `--judged confidence must be in [0, 1]: ${value}`;
    }
    if (judged.some((item) => item.group === group)) {
        return `--judged group given twice: ${group}`;
    }
    return { group, labels: match[2] === "" ? [] : match[2]!.split(","), confidence };
}

const FLAGS = new Map<string, FlagHandler>([
    [
        "--source",
        (draft, value) => {
            if (draft.source !== undefined || !SOURCES.has(value)) {
                return `invalid or repeated --source: ${value}`;
            }
            draft.source = value as Source;
            return undefined;
        },
    ],
    [
        "--repo",
        (draft, value) => {
            if (draft.repo !== undefined) return "--repo given twice";
            draft.repo = value;
            return undefined;
        },
    ],
    [
        "--label",
        (draft, value) => {
            draft.labels.push(value);
            return undefined;
        },
    ],
    [
        "--type",
        (draft, value) => {
            if (draft.type !== undefined) return "--type given twice";
            draft.type = value;
            return undefined;
        },
    ],
    [
        "--judged",
        (draft, value) => {
            if (draft.mode !== "decide") return "--judged is only accepted by decide";
            if (value.startsWith("bug=")) return parseBug(value, draft);
            const judged = parseJudged(value, draft.judged);
            if (typeof judged === "string") return judged;
            draft.judged.push(judged);
            return undefined;
        },
    ],
]);

function invalidFlags({ source, repo, type }: Draft): string | undefined {
    if (!source) return "--source is required";
    if (source === "github" && !repo) return "--repo is required for github";
    if (source !== "github" && repo) return "--repo is only accepted for github";
    if (source === "linear" && type !== undefined) {
        return "--type is not accepted for linear: it has no issue types";
    }
    return undefined;
}

function finish(draft: Draft): ParseResult {
    const { mode, source, repo, labels, type, judged, bug } = draft;
    const error = invalidFlags(draft);
    if (error !== undefined || !source)
        return { ok: false, error: error ?? "--source is required" };
    return {
        ok: true,
        value: {
            mode,
            input: {
                source,
                labels,
                ...(repo && { repo }),
                ...(type !== undefined && { type }),
            },
            judged,
            ...(bug && { bug }),
        },
    };
}

function isMode(value: string | undefined): value is Parsed["mode"] {
    return value === "prepare" || value === "decide";
}

function applyFlag(
    draft: Draft,
    flag: string | undefined,
    value: string | undefined,
): string | undefined {
    if (!flag || !value || value.startsWith("--")) {
        return `missing value for ${flag ?? "argument"}`;
    }
    const handler = FLAGS.get(flag);
    return handler ? handler(draft, value) : `unknown flag: ${flag}`;
}

function parse(argv: readonly string[]): ParseResult {
    const mode = argv[0];
    if (!isMode(mode)) {
        return { ok: false, error: "expected prepare or decide" };
    }
    const draft: Draft = { mode, labels: [], judged: [] };
    for (let index = 1; index < argv.length; index += 2) {
        const error = applyFlag(draft, argv[index], argv[index + 1]);
        if (error !== undefined) return { ok: false, error };
    }
    return finish(draft);
}

export interface MainDeps {
    env: Record<string, string | undefined>;
    readConfig?: (path: string) => string;
    stdout: (text: string) => void;
    stderr: (text: string) => void;
}

export function main(argv: readonly string[], dependencies: MainDeps): number {
    const parsed = parse(argv);
    if (!parsed.ok) {
        dependencies.stderr(`${parsed.error}\n${USAGE}`);
        return 1;
    }
    const load = loadConfig(dependencies.env, dependencies.readConfig);
    const criteria = readFileSync(new URL("../label-triage/criteria.md", import.meta.url), "utf8");
    if (parsed.value.mode === "prepare") {
        dependencies.stdout(criteria);
        dependencies.stdout(prepare(parsed.value.input, load).join("\n"));
    } else {
        if (!load.ok) dependencies.stdout(criteria);
        dependencies.stdout(
            check(parsed.value.input, load, parsed.value.judged, parsed.value.bug).join("\n"),
        );
    }
    return 0;
}

if (import.meta.main) {
    process.exitCode = main(process.argv.slice(2), {
        env: process.env,
        stdout: (value) => process.stdout.write(`${value}\n`),
        stderr: (value) => process.stderr.write(`${value}\n`),
    });
}
