// Carries out a `status` request: what this machine is, what became of the launches the loop asks
// about, and what stops the tasks it holds.

import { basename } from "node:path";

import { attemptReconciler, leftAsIs } from "../attempts/reconcile.ts";
import { attemptOfLaunch, type AttemptRecord } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import type { ConfigLoad } from "../config.ts";
import { errorText, readRunningVersion } from "../update/copy.ts";
import { listRepositories } from "../workspace/infer.ts";
import { isUnpushed, pullHere, whyOutOfStep } from "./answer-beads.ts";
import type { AnsweringHost } from "./answering-host.ts";
import { waitingTasks, type Repositories } from "./answer-status-tasks.ts";
import { readHostStatus } from "./host-status.ts";
import { failedAnswer, HOST_ANSWER_SCHEMA, type AnswerTo, type StatusRequest } from "./request.ts";
import type { BeadsState } from "./request-beads.ts";
import type { LaunchStatus } from "./request-status.ts";

type Reconciled = ReturnType<typeof leftAsIs>;

// The pull ends within 45 s: this, and the 5 s of grace that exec gives a stopped child.
const PULL_MS = 40_000;

// `hasRunLock`: whether this request holds the run lock. Without it, another run does, and nothing may be
// changed.
export async function answerStatus(
    request: StatusRequest,
    host: AnsweringHost,
    hasRunLock: boolean,
): Promise<AnswerTo<StatusRequest>> {
    const { ctx, copyDir } = host;
    const version = await readRunningVersion(copyDir);
    if (!version.ok) {
        return failedAnswer("status", `the plugin version could not be read: ${version.error}`);
    }
    const { login, chezmoi, quota } = ctx.io;
    const repositories = repositoriesOf(ctx.config);
    // The loop waits for all of it, so only what builds on another part comes after it.
    const [machine, folders, { beads, ...held }] = await Promise.all([
        readHostStatus({ version: version.value, login, chezmoi, quota, now: ctx.now }),
        repositories,
        hasRunLock ? settled(request, host, repositories) : asRecorded(request, ctx.io.state),
    ]);
    return {
        schema: HOST_ANSWER_SCHEMA,
        op: "status",
        ok: true,
        version: machine.version,
        scope: machine.scope,
        quota: machine.quota,
        // After the reconcile and the checks of the tasks, which both may write.
        beads: { ...beads, unpushed: await isUnpushed(ctx.io.state) },
        repositories: folders.ok
            ? { ok: true, names: folders.paths.map((path) => basename(path)) }
            : folders,
        ...held,
    };
}

async function repositoriesOf(config: ConfigLoad): Promise<Repositories> {
    if (!config.ok) {
        return { ok: false, reason: config.error };
    }
    try {
        return { ok: true, paths: await listRepositories(config.config.workspace.root) };
    } catch (error) {
        return { ok: false, reason: errorText(error) };
    }
}

interface Held {
    beads: BeadsState;
    launches: LaunchStatus[];
    tasks: Awaited<ReturnType<typeof waitingTasks>> | null;
}

// The pull first, since the rest reads and writes Beads tasks. The tasks after the attempts: one
// whose attempt ends here is waiting from now on.
async function settled(
    request: StatusRequest,
    host: AnsweringHost,
    repositories: Promise<Repositories>,
): Promise<Held> {
    const { ctx } = host;
    const beads = await pullHere(host, PULL_MS);
    const reconcile = isolated(ctx);
    const records = await listRecords(ctx.io.state);
    const launches = await Promise.all(
        request.launches.map(async (launch): Promise<LaunchStatus> => {
            const record = attemptOfLaunch(records, launch);
            return record === null
                ? { launch, kind: "none" }
                : statusOf(launch, await reconcile(record));
        }),
    );
    const { askAgainMinutes } = request;
    const unreadBeads = whyOutOfStep(beads);
    const tasks = await waitingTasks(ctx, { askAgainMinutes, unreadBeads }, repositories);
    return { beads, launches, tasks };
}

// Each attempt has a session, a workspace and a record of its own, so they are reconciled at the
// same time, and what one throws is its own error.
function isolated({ config, ...ctx }: AnsweringHost["ctx"]) {
    return async (record: AttemptRecord): Promise<Reconciled> => {
        try {
            return config.ok
                ? await attemptReconciler({ config, ...ctx }, config.config)(record)
                : unreconciled(record, config.error);
        } catch (error) {
            return unreconciled(record, errorText(error));
        }
    };
}

function unreconciled(record: AttemptRecord, error: string): Reconciled {
    const { attempt } = leftAsIs(record);
    return { record, attempt: { ...attempt, detail: error }, error };
}

async function asRecorded({ launches }: StatusRequest, state: string): Promise<Held> {
    const records = await listRecords(state);
    return {
        beads: { state: "not checked" },
        launches: launches.map((launch) => {
            const record = attemptOfLaunch(records, launch);
            return record === null
                ? { launch, kind: "unknown" }
                : statusOf(launch, leftAsIs(record));
        }),
        tasks: null,
    };
}

// An attempt that failed carries its error as the detail too, without its own id in front.
function statusOf(launch: string, { attempt, record, error }: Reconciled): LaunchStatus {
    return {
        launch,
        kind: "attempt",
        attempt,
        cleanupPending: record.state === "completed" && record.cleanup !== null,
        error: error === null ? null : attempt.detail,
        session: record.session !== null && record.session.id !== null,
    };
}
