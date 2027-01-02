// QA comment mode (spec autonomous-run, "QA comment mode", "QA comment preconditions" and "QA
// comment report"; spec qa-evidence; design D6 and D7): publishes a `qa` attempt's QA comment on its
// pull request with one `gh pr comment --attach`, reads it back and writes `qa-published.json`.
// It writes files beside the attempt record and never the record, so it takes no run lock; its own
// lock keeps two publications of one attempt apart. It never marks the pull request ready, and
// never edits or deletes a comment.

import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { acquireLockAt } from "../attempts/lock.ts";
import { readOpenAttempt } from "../attempts/open.ts";
import type { AttemptId, AttemptRecord } from "../attempts/record.ts";
import type { AutonomousConfig } from "../config.ts";
import type { Exec } from "../exec.ts";
import { pushed } from "../publish/prepare.ts";
import { digestOf } from "../publish/receipt.ts";
import type {
    PullRequest,
    PullRequestComment,
    PullRequests,
    PullRequestsFactory,
} from "../pull-request/port.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import { botOf } from "../review-bots/identify.ts";
import { stageFor } from "../stages/registry.ts";
import type { StageId } from "../stages/stage.ts";
import { destinationOf, qaAttachments, qaCommentBody, type QaAttachment } from "./format.ts";
import { checkLimits, IMAGE_LIMIT_BYTES, videoLimitFor, type LimitFile } from "./limits.ts";
import { parseQaMarker, type QaMarker } from "./marker.ts";
import {
    QA_EVIDENCE_DIR,
    QA_FILE,
    QA_RECEIPT_FILE,
    QA_RECEIPT_SCHEMA,
    readQaReceipt,
    writeQaReceipt,
} from "./receipt.ts";
import { parseQaRecord, type QaEvidence, type QaRecord } from "./record.ts";
import { blankQaComment, type QaCommentReport } from "./report.ts";

// The stages whose attempts publish a QA comment: a QA's, and a wrap-up's replay.
const QA_STAGES: ReadonlySet<StageId> = new Set(["qa", "wrap-up"]);

const BODY_FILE = "qa-comment.md";

const LOCK_FILE = "qa-comment.lock";

// Where gh puts an uploaded attachment: the URL it writes in place of the file's path, or, for a
// video alone in its paragraph, in place of the whole image, as a bare URL GitHub plays.
const ASSET = /https:\/\/github\.com\/user-attachments\/(?:assets|files)\/[\w-]+/gu;

export interface QaCommentDeps {
    config: AutonomousConfig;
    state: string;
    pullRequests: PullRequestsFactory;
    git: Exec; // run with `-C <directory>`
    home: string;
    wait?: Wait;
}

// Every reason that stops the run, or the value it reads.
type Checked<T> = { ok: true; value: T } | { ok: false; reasons: string[] };

interface Ready {
    record: AttemptRecord;
    dir: string;
    qa: QaRecord;
    digest: string; // of the exact qa.json bytes read
    port: PullRequests;
    pullRequest: PullRequest;
}

interface Publishing extends Ready {
    deps: QaCommentDeps;
    report: QaCommentReport;
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

const refused = (...reasons: string[]): { ok: false; reasons: string[] } => ({
    ok: false,
    reasons,
});

export async function runQaComment(
    attempt: AttemptId,
    dependencies: QaCommentDeps,
    startedAt: Date,
): Promise<QaCommentReport> {
    const report = blankQaComment(attempt, startedAt);
    const checked = await check(attempt, dependencies, report);
    const failures = checked.ok
        ? await publishLocked({ ...checked.value, deps: dependencies, report })
        : checked.reasons;
    if (failures.length > 0) {
        report.reasons.push(...failures);
        return report;
    }
    report.outcome = "advance";
    return report;
}

// The branch must be pushed because the comment names the commit tested.
async function check(
    attempt: AttemptId,
    dependencies: QaCommentDeps,
    report: QaCommentReport,
): Promise<Checked<Ready>> {
    const found = await readOpenAttempt(dependencies.state, attempt, dependencies.config);
    if (!found.ok) {
        return refused(found.error);
    }
    const { record, dir } = found.value;
    report.task = { ...record.task };
    if (!QA_STAGES.has(record.stage)) {
        return refused(
            `attempt ${attempt} belongs to the ${record.stage} stage; QA comment mode publishes qa and wrap-up attempts only`,
        );
    }
    const read = await readQa(dir, record.stage === "wrap-up");
    if (!read.ok) {
        return read;
    }
    report.commit = read.value.qa.commit;
    const port = dependencies.pullRequests(record.workspace.path);
    const open = await openPullRequest(port, record, dependencies.git, report);
    return open.ok
        ? { ok: true, value: { record, dir, ...read.value, port, pullRequest: open.value } }
        : open;
}

// The digest is of the bytes validated, so the marker and the receipt name exactly the record published.
async function readQa(
    dir: string,
    isReplay: boolean,
): Promise<Checked<Pick<Ready, "qa" | "digest">>> {
    const file = join(dir, QA_FILE);
    let bytes: Buffer;
    try {
        bytes = await readFile(file);
    } catch (error) {
        const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
        return refused(
            isMissing ? `${file} is missing` : `cannot read ${file}: ${messageOf(error)}`,
        );
    }
    const parsed = parseQaRecord(bytes.toString("utf8"), file, isReplay);
    return parsed.ok
        ? { ok: true, value: { qa: parsed.value, digest: digestOf(bytes) } }
        : refused(parsed.error);
}

async function openPullRequest(
    port: PullRequests,
    record: AttemptRecord,
    git: Exec,
    report: QaCommentReport,
): Promise<Checked<PullRequest>> {
    const { branch, path } = record.workspace;
    const found = await port.find(branch);
    if (!found.ok) {
        return refused(found.error);
    }
    if (found.value === null) {
        return refused(
            `no open pull request for branch ${branch}: run --pull-request <attempt> first`,
        );
    }
    const { number, url } = found.value;
    report.pullRequest = { number, url };
    const unpushed = await pushed(path, branch, git);
    return unpushed === null ? { ok: true, value: found.value } : refused(unpushed);
}

async function publishLocked(publishing: Publishing): Promise<string[]> {
    const lock = await acquireLockAt(
        join(publishing.dir, LOCK_FILE),
        undefined,
        undefined,
        "QA comment",
    );
    if (!lock.ok) {
        return [lock.error];
    }
    try {
        return await publish(publishing);
    } finally {
        await lock.release();
    }
}

// Spec "Publishing the QA comment is idempotent": the attempt's comment, found by its marker,
// is never posted twice, and one that shows another record is left as it is.
async function publish(publishing: Publishing): Promise<string[]> {
    const { port, pullRequest } = publishing;
    const listed = await port.commentRecords(pullRequest.number);
    if (!listed.ok) {
        return [listed.error];
    }
    const existing = attemptComment(listed.value, publishing);
    if (existing !== undefined) {
        return keep(publishing, existing);
    }
    const posted = await post(publishing);
    return posted.length > 0 ? posted : confirm(publishing);
}

// The marker of a comment, when it counts.
const markerOf = ({ deps }: Publishing, comment: PullRequestComment): QaMarker | null => {
    const { bots } = deps.config.review.external;
    return parseQaMarker(comment, (login) => botOf(login, bots) !== null);
};

// The comment whose marker names the attempt, the one of the current record first. A QA comment
// of another attempt is never this one's.
function attemptComment(
    comments: readonly PullRequestComment[],
    publishing: Publishing,
): PullRequestComment | undefined {
    const { record, digest } = publishing;
    const own = comments.filter((found) => markerOf(publishing, found)?.attempt === record.id);
    return own.find((found) => markerOf(publishing, found)?.digest === digest) ?? own[0];
}

async function keep(publishing: Publishing, comment: PullRequestComment): Promise<string[]> {
    const { digest, pullRequest, record, report } = publishing;
    report.comment = comment.url;
    if (markerOf(publishing, comment)?.digest !== digest) {
        return [
            `pull request #${pullRequest.number} already holds the QA comment of ${record.id}, ${comment.url}, and it shows another qa.json than the current one: nothing was posted or edited; restore the qa.json it was written from, or discard the attempt`,
        ];
    }
    return verified(publishing, comment, "existing");
}

// Design D6: the body references each file by a path gh can open from the workspace, where gh
// runs, and `--attach` names the same path, so gh rewrites the reference to the uploaded asset.
function referenceOf({ dir, record }: Pick<Ready, "dir" | "record">, path: string): string {
    return relative(record.workspace.path, join(dir, path));
}

function referenced(ready: Pick<Ready, "dir" | "record">, qa: QaRecord): QaRecord {
    const withReference = (evidence: QaEvidence): QaEvidence =>
        "path" in evidence ? { ...evidence, path: referenceOf(ready, evidence.path) } : evidence;
    return {
        ...qa,
        scenarios: qa.scenarios.map((scenario) => ({
            ...scenario,
            evidence: scenario.evidence.map(withReference),
        })),
    };
}

// Spec "Attachment limits are checked before upload" and "Attachments are uploaded with the
// comment": every refusal before the one command that uploads and posts.
async function post(publishing: Publishing): Promise<string[]> {
    const { dir, port, pullRequest, qa, report } = publishing;
    const attachments = qaAttachments(qa);
    const references = attachments.map(({ path }) => referenceOf(publishing, path));
    const body = await prepareBody(publishing, attachments, references);
    if (!body.ok) {
        return body.reasons;
    }
    const file = join(dir, BODY_FILE);
    try {
        await writeFile(file, body.value);
    } catch (error) {
        return [`cannot write ${file}: ${messageOf(error)}`];
    }
    const posted = await port.commentAttached(pullRequest.number, file, references);
    if (!posted.ok) {
        return [posted.error];
    }
    report.write = "unconfirmed";
    report.attachments = attachments.map(({ path }) => path);
    return [];
}

async function prepareBody(
    publishing: Publishing,
    attachments: readonly QaAttachment[],
    references: readonly string[],
): Promise<Checked<string>> {
    const { deps, digest, qa, record } = publishing;
    const stage = stageFor(record.stage);
    if (stage === undefined) {
        return refused(`stage ${record.stage} is not registered, so its QA comment has no heading`);
    }
    const attachable = await publishing.port.checkAttach();
    if (!attachable.ok) {
        return refused(attachable.error);
    }
    const limit = await videoLimit(publishing, attachments);
    if (!limit.ok) {
        return refused(limit.error);
    }
    const body = qaCommentBody({
        record: referenced(publishing, qa),
        attempt: record.id,
        digest,
        emoji: stage.emoji,
        stage: record.stage,
    });
    const files = await statFiles(publishing.dir, attachments);
    const faults = checkLimits({
        files,
        videoLimitBytes: limit.value,
        body,
        references,
        home: deps.home,
        record: qa,
    });
    return faults.length === 0
        ? { ok: true, value: body }
        : refused(...faults.map(({ message }) => message));
}

// GitHub is asked for the owner's plan only when a video is attached; an unknown plan gets the
// Free plan's limit, and the report says so.
async function videoLimit(
    { port, report }: Publishing,
    attachments: readonly QaAttachment[],
): Promise<Result<number>> {
    if (attachments.every(({ kind }) => kind !== "video")) {
        return { ok: true, value: IMAGE_LIMIT_BYTES };
    }
    const owner = await port.ownerPlan();
    if (!owner.ok) {
        return owner;
    }
    const { owner: login, plan } = owner.value;
    if (plan === null) {
        report.notes.push(
            `GitHub does not show the plan of ${login}, so a video is held to the Free plan's limit of 10 MB`,
        );
    }
    return { ok: true, value: videoLimitFor(plan) };
}

// Spec "An invalid record publishes nothing": the record's path is checked as text, so a file, or
// the evidence directory itself, that is a symbolic link is followed here, and one whose real path
// leaves the attempt's evidence directory is refused rather than uploaded.
async function statFiles(dir: string, attachments: readonly QaAttachment[]): Promise<LimitFile[]> {
    const root = await realpath(dir).catch(() => dir);
    const evidence = join(root, QA_EVIDENCE_DIR) + sep;
    return Promise.all(
        attachments.map(async ({ path, scenario }) => {
            const file = join(dir, path);
            const [found, real] = await Promise.all([
                stat(file).catch(() => null),
                realpath(file).catch(() => ""),
            ]);
            const doesFileExist = found?.isFile() === true;
            const isOutsideEvidence = !real.startsWith(evidence);
            return {
                path,
                bytes: doesFileExist ? found.size : 0,
                exists: doesFileExist,
                outside: isOutsideEvidence,
                scenario,
            };
        }),
    );
}

// Spec "The QA comment is read back and leaves a receipt": the comment with the attempt's marker
// and the current record's digest, holding every attachment the record expects.
async function confirm(publishing: Publishing): Promise<string[]> {
    const { deps, digest, port, pullRequest, record } = publishing;
    const findCurrent = (comments: readonly PullRequestComment[]) =>
        comments.find((comment) => {
            const marker = markerOf(publishing, comment);
            return marker?.attempt === record.id && marker.digest === digest;
        });
    const back = await readUntil(
        async () => port.commentRecords(pullRequest.number),
        (comments) => findCurrent(comments) !== undefined,
        deps.wait,
    );
    if (!back.ok) {
        return [back.error];
    }
    const found = findCurrent(back.value);
    if (found === undefined) {
        return [
            `pull request #${pullRequest.number}: no comment holding the QA comment marker of ${record.id} for the current qa.json was found when read back (${READ_BACK_TRIES})`,
        ];
    }
    publishing.report.comment = found.url;
    return verified(publishing, found, "published");
}

async function verified(
    publishing: Publishing,
    comment: PullRequestComment,
    write: "published" | "existing",
): Promise<string[]> {
    const missing = missingAttachments(publishing, comment.body);
    if (missing.length > 0) {
        const { pullRequest, record } = publishing;
        publishing.report.write = "unconfirmed";
        return [
            ...missing,
            `${comment.url} stays on pull request #${pullRequest.number} as the QA comment of ${record.id}, and no run posts another for it, so neither running this again nor correcting qa.json completes it: only discarding the attempt recovers`,
        ];
    }
    publishing.report.write = write;
    return receipt(publishing, comment.url);
}

// Read offline from the body gh posted, the only trace of the upload: no reference to an evidence
// path is left, and it holds at least one uploaded asset per attachment. gh rewrites each Markdown
// image it can match to an attached file; one it cannot keeps its path, and the file it names is
// appended at the end of the comment, where it counts as an asset but shows out of place.
function missingAttachments(publishing: Publishing, body: string): string[] {
    const expected = qaAttachments(publishing.qa);
    const left = expected.filter(({ path }) =>
        doesHoldReference(body, referenceOf(publishing, path)),
    );
    if (left.length > 0) {
        return left.map(
            ({ path, scenario }) =>
                `the QA comment read back still references ${path} instead of an uploaded asset, so the evidence of scenario ${scenario} is missing`,
        );
    }
    const assets = new Set(body.match(ASSET)).size;
    if (assets >= expected.length) {
        return [];
    }
    const scenarios = [...new Set(expected.map(({ scenario }) => scenario))].join(", ");
    return [
        `the QA comment read back holds ${assets} uploaded assets for ${expected.length} attachments, so evidence of the scenarios ${scenarios} is missing`,
    ];
}

// The path as the body wrote it, bare or as a bracketed destination.
function doesHoldReference(body: string, reference: string): boolean {
    return body.includes(reference) || body.includes(destinationOf(reference));
}

// Kept when it already names this comment and this record; written otherwise.
async function receipt(publishing: Publishing, comment: string): Promise<string[]> {
    const { digest, dir, pullRequest, record, report } = publishing;
    const current = await readQaReceipt(dir);
    if (current.ok && current.value?.comment === comment && current.value.recordDigest === digest) {
        report.receipt = join(dir, QA_RECEIPT_FILE);
        return [];
    }
    const written = await writeQaReceipt(dir, {
        schema: QA_RECEIPT_SCHEMA,
        attempt: record.id,
        pullRequest: { number: pullRequest.number, url: pullRequest.url },
        comment,
        recordDigest: digest,
        publishedAt: report.startedAt,
    });
    if (!written.ok) {
        return [written.error];
    }
    report.receipt = written.value;
    return [];
}
