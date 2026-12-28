// The plan of a review (spec review-team, "The review tier is measured from the diff", "A tier
// can be raised, never lowered", "A reviewer that cannot run is skipped and recorded" and "The
// report"; design D1, D5 to D7 and D11). Code composes the subject, the tier, the security
// trigger, the team and its availability, then writes the report directory's `plan.json` and
// one filled brief per teammate. A refused tier stops it before anything is checked or written.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { CLI_TIMEOUT_MS, type Exec } from "../exec.ts";
import { createForges, type Forges } from "../pull-request/forges.ts";
import type { Result } from "../result.ts";
import {
    checkAvailability,
    engineVersion,
    guideAvailability,
    type Availability,
    type AvailabilityDeps as AvailabilityDependencies,
} from "./availability.ts";
import { chooseTier, measureDiff, tierOf } from "./measure.ts";
import { readPlan } from "./plan-file.ts";
import { REGISTRY } from "./registry.ts";
import { securityMatches } from "./security.ts";
import {
    gitStatus,
    insideRepository,
    pullRequestBaseOn,
    resolveSubject,
    treeFingerprint,
} from "./subject.ts";
import { resolveTeam } from "./team.ts";
import {
    PLAN_SCHEMA,
    type Engine,
    type Measure,
    type Plan,
    type PlannedReviewer,
    type Refusable,
    type ReviewConfig,
    type SkippedReviewer,
    type Subject,
    type TeamRow,
    type Tier,
    type TierChoice,
} from "./types.ts";

// Availability and version checks are read-only and short (design D7).
const CHECK_TIMEOUT_MS = 30_000;

// What `/code-review` is run at when the tier row names no level.
const DEFAULT_LEVEL = "medium";

export interface PlanDeps {
    // Bound to the repository, unless another directory is given.
    exec: (command: string, timeoutMs: number, cwd?: string) => Exec;
    repoRoot: string;
    home: string;
    tmpdir: string;
    now: () => Date;
    exists: (path: string) => boolean;
    fallowPlugin: () => Promise<boolean>;
    review: ReviewConfig;
    briefsDir: string; // skills/review-team/reviewers
    note?: (text: string) => void; // what the person should know beside the plan
}

export interface PlanRequest {
    base?: string;
    tier?: Tier;
    reason?: string;
    dir?: string;
}

interface Measured {
    subject: Subject;
    status: string;
    fingerprint: string;
    measure: Measure;
    tier: TierChoice;
}

interface Composed {
    team: PlannedReviewer[];
    rows: TeamRow[];
    skipped: SkippedReviewer[];
}

// What collect compares the tree with: its status lines and its contents.
async function treeState(
    git: Exec,
    root: string,
    leaveOut?: string,
): Promise<Result<Pick<Measured, "status" | "fingerprint">>> {
    const status = await gitStatus(git, leaveOut);
    if (!status.ok) {
        return status;
    }
    const fingerprint = await treeFingerprint(git, root, leaveOut);
    return fingerprint.ok
        ? { ok: true, value: { status: status.value, fingerprint: fingerprint.value } }
        : fingerprint;
}

// The forges of the reviewed repository, asked with the review's own execs.
const forgesOf = (dependencies: PlanDeps): Forges => {
    const bound = (command: string): Exec => dependencies.exec(command, CLI_TIMEOUT_MS);
    return createForges({
        git: bound("git"),
        hooked: bound("git"),
        ssh: bound("ssh"),
        gh: () => bound("gh"),
        twg: (directory) => dependencies.exec("twg", CLI_TIMEOUT_MS, directory),
    });
};

async function measured(
    request: PlanRequest,
    dependencies: PlanDeps,
): Promise<Refusable<Measured>> {
    const git = dependencies.exec("git", CLI_TIMEOUT_MS);
    // Only a directory the caller names can be in the repository.
    const leaveOut =
        request.dir === undefined
            ? undefined
            : insideRepository(dependencies.repoRoot, request.dir);
    const pullRequestBase = pullRequestBaseOn({
        forges: forgesOf(dependencies),
        gh: dependencies.exec("gh", CLI_TIMEOUT_MS),
        directory: dependencies.repoRoot,
        note: dependencies.note,
    });
    const subject = await resolveSubject(
        { git, pullRequestBase, repoRoot: dependencies.repoRoot, leaveOut },
        request.base,
    );
    if (!subject.ok) {
        return subject;
    }
    const tree = await treeState(git, dependencies.repoRoot, leaveOut);
    if (!tree.ok) {
        return tree;
    }
    const measure = await measureDiff(git, subject.value.mergeBase, subject.value.head);
    if (!measure.ok) {
        return measure;
    }
    const requested =
        request.tier === undefined ? undefined : { tier: request.tier, reason: request.reason };
    const tier = chooseTier(tierOf(measure.value, dependencies.review.tiers), requested);
    return tier.ok
        ? {
              ok: true,
              value: {
                  subject: subject.value,
                  ...tree.value,
                  measure: measure.value,
                  tier: tier.value,
              },
          }
        : tier;
}

function availabilityDependencies(dependencies: PlanDeps): AvailabilityDependencies {
    return {
        exec: (command) => dependencies.exec(command, CHECK_TIMEOUT_MS),
        exists: dependencies.exists,
        home: dependencies.home,
        repoRoot: dependencies.repoRoot,
        fallowPlugin: dependencies.fallowPlugin,
    };
}

// One version call per tool: the five teammates share Claude Code's.
function versions(checks: AvailabilityDependencies): (tool: string) => Promise<string> {
    const seen = new Map<string, Promise<string>>();
    return async (tool) => {
        const version = seen.get(tool) ?? engineVersion(tool, checks);
        seen.set(tool, version);
        return version;
    };
}

function engineOf(row: TeamRow, tool: string, version: string): Engine {
    const { model, effort, level } = row;
    return {
        tool,
        version,
        ...(model !== undefined && { model }),
        ...(effort !== undefined && { effort }),
        ...(level !== undefined && { level }),
    };
}

async function planned(
    row: TeamRow,
    version: (tool: string) => Promise<string>,
): Promise<PlannedReviewer> {
    const entry = REGISTRY[row.reviewer];
    const reviewer: PlannedReviewer = {
        reviewer: entry.id,
        angle: entry.angle,
        kind: entry.kind,
        required: entry.required,
        engine: engineOf(row, entry.tool, await version(entry.tool)),
        output: `reviewers/${entry.id}.json`,
    };
    return entry.kind === "teammate" ? { ...reviewer, brief: `briefs/${entry.id}.md` } : reviewer;
}

// The built-in /security-review takes no base and always diffs against origin/HEAD, so with
// another base it would review a different diff.
async function isOnDefaultBranch(git: Exec, subject: Subject): Promise<boolean> {
    const head = await git(["symbolic-ref", "refs/remotes/origin/HEAD"]);
    return head.ok
        ? head.stdout.trim().replace(/^refs\/remotes\/origin\//, "") === subject.base
        : subject.baseSource === "default-branch";
}

async function securityApplies(
    rows: TeamRow[],
    git: Exec,
    subject: Subject,
): Promise<Availability> {
    if (rows.every((row) => row.reviewer !== "security-review")) {
        return { available: true };
    }
    return (await isOnDefaultBranch(git, subject))
        ? { available: true }
        : {
              available: false,
              reason: `not applicable: /security-review always reviews against the default branch, and the base is ${subject.base}`,
          };
}

async function composeTeam(
    rows: TeamRow[],
    checks: AvailabilityDependencies,
    security: Availability,
): Promise<Composed> {
    const checked = await Promise.all(
        rows.map(async (row) => ({
            row,
            availability:
                row.reviewer === "security-review" && !security.available
                    ? security
                    : await checkAvailability(row.reviewer, checks),
        })),
    );
    const version = versions(checks);
    const composed: Composed = { team: [], rows: [], skipped: [] };
    for (const { row, availability } of checked) {
        if (availability.available) {
            composed.team.push(await planned(row, version));
            composed.rows.push(row);
        } else {
            composed.skipped.push({ reviewer: row.reviewer, reason: availability.reason });
        }
    }
    return composed;
}

// A file-system-safe UTC time, to the second: 20261122T195501Z.
function stamp(date: Date): string {
    return date
        .toISOString()
        .replaceAll(/[-:]/g, "")
        .replace(/\.\d+Z$/, "Z");
}

function reportDir(
    request: PlanRequest,
    dependencies: PlanDeps,
    subject: Subject,
    now: Date,
): string {
    return (
        request.dir ??
        join(
            dependencies.tmpdir,
            "review-team",
            `${subject.repo}-${subject.head.slice(0, 7)}-${stamp(now)}`,
        )
    );
}

function placeholders(dir: string, subject: Subject, row: TeamRow): Record<string, string> {
    return {
        OUTPUT: join(dir, "reviewers", `${row.reviewer}.json`),
        BASE: subject.base,
        MERGE_BASE: subject.mergeBase,
        HEAD: subject.head,
        LEVEL: row.level ?? DEFAULT_LEVEL,
        GUIDE_OUTPUT: join(dir, "walkthrough.json"),
        REVIEWER: row.reviewer,
        NATIVE_SEVERITIES: Object.keys(REGISTRY[row.reviewer].severity).join(", "),
    };
}

// An unknown placeholder would reach the teammate as literal text, so it is an error.
function fill(brief: string, values: Record<string, string>, name: string): Result<string> {
    const unknown = new Set<string>();
    const filled = brief.replaceAll(/\{\{([^{}]*)\}\}/g, (match, key: string) => {
        if (Object.hasOwn(values, key)) {
            return values[key]!;
        }
        unknown.add(match);
        return match;
    });
    return unknown.size === 0
        ? { ok: true, value: filled }
        : {
              ok: false,
              error: `the brief ${name} has unknown placeholders: ${[...unknown].join(", ")}`,
          };
}

function readBrief(path: string): Result<string> {
    try {
        return { ok: true, value: readFileSync(path, "utf8") };
    } catch (error) {
        return { ok: false, error: `cannot read the brief ${path}: ${(error as Error).message}` };
    }
}

function fillBriefs(
    rows: TeamRow[],
    briefsDir: string,
    dir: string,
    subject: Subject,
): Result<Map<string, string>> {
    const briefs = new Map<string, string>();
    for (const row of rows) {
        const name = REGISTRY[row.reviewer].brief;
        if (name === undefined) {
            continue;
        }
        const brief = readBrief(join(briefsDir, name));
        const filled = brief.ok ? fill(brief.value, placeholders(dir, subject, row), name) : brief;
        if (!filled.ok) {
            return filled;
        }
        briefs.set(`briefs/${row.reviewer}.md`, filled.value);
    }
    return { ok: true, value: briefs };
}

// What a review writes in its directory, besides plan.json, which the new plan overwrites.
const GENERATED = [
    "briefs",
    "reviewers",
    "raw",
    "walkthrough.json",
    "walkthrough.patch",
    "walkthrough.html",
    "report.json",
    "report.md",
];

function refusal(dir: string, plan: { ok: false; error: string } | undefined): Result<void> {
    const holds =
        plan === undefined
            ? "review files but no plan.json"
            : `a plan.json that is not a review's (${plan.error})`;
    return {
        ok: false,
        error: `the report directory ${dir} holds ${holds}: empty it or name another directory`,
    };
}

// collect would read an earlier review's files as this run's, so a directory the caller names
// that holds one is cleared first. Only a valid plan.json proves the files are a review's;
// without one nothing is deleted, and the directory is refused if it holds review files.
function clearEarlierReview(dir: string): Result<void> {
    const generated = GENERATED.filter((name) => existsSync(join(dir, name)));
    const plan = existsSync(join(dir, "plan.json")) ? readPlan(dir) : undefined;
    if (plan?.ok !== true) {
        return plan === undefined && generated.length === 0
            ? { ok: true, value: undefined }
            : refusal(dir, plan);
    }
    for (const name of generated) {
        rmSync(join(dir, name), { recursive: true, force: true });
    }
    return { ok: true, value: undefined };
}

// A directory of our own naming must be new; one the caller names may already exist.
function writeDirectory(dir: string, isOwned: boolean, files: Map<string, string>): Result<void> {
    try {
        const cleared = isOwned ? { ok: true as const, value: undefined } : clearEarlierReview(dir);
        if (!cleared.ok) {
            return cleared;
        }
        mkdirSync(dirname(dir), { recursive: true });
        mkdirSync(dir, { recursive: !isOwned });
        for (const sub of ["briefs", "reviewers", "raw"]) {
            mkdirSync(join(dir, sub), { recursive: true });
        }
        for (const [path, content] of files) {
            writeFileSync(join(dir, path), content);
        }
        return { ok: true, value: undefined };
    } catch (error) {
        return {
            ok: false,
            error: `writing the report directory ${dir}: ${(error as Error).message}`,
        };
    }
}

export async function buildPlan(
    request: PlanRequest,
    dependencies: PlanDeps,
): Promise<Refusable<{ dir: string; plan: Plan }>> {
    const base = await measured(request, dependencies);
    if (!base.ok) {
        return base;
    }
    const { subject } = base.value;
    const git = dependencies.exec("git", CLI_TIMEOUT_MS);
    const security = await securityMatches(
        git,
        subject.mergeBase,
        subject.head,
        dependencies.review.security,
    );
    if (!security.ok) {
        return security;
    }
    const isSecurityTriggered = security.value.length > 0;
    const checks = availabilityDependencies(dependencies);
    const rows = resolveTeam(
        base.value.tier.used,
        dependencies.review.team,
        dependencies.review.security,
        isSecurityTriggered,
    );
    const composed = await composeTeam(rows, checks, await securityApplies(rows, git, subject));
    const now = dependencies.now();
    const dir = reportDir(request, dependencies, subject, now);
    const briefs = fillBriefs(composed.rows, dependencies.briefsDir, dir, subject);
    if (!briefs.ok) {
        return briefs;
    }
    const plan: Plan = {
        schema: PLAN_SCHEMA,
        createdAt: now.toISOString(),
        ...base.value,
        security: { triggered: isSecurityTriggered, matches: security.value },
        team: composed.team,
        skipped: composed.skipped,
        guide: await guideAvailability(checks),
    };
    const files = new Map(briefs.value).set("plan.json", `${JSON.stringify(plan, null, 2)}\n`);
    const written = writeDirectory(dir, request.dir === undefined, files);
    return written.ok ? { ok: true, value: { dir, plan } } : written;
}
