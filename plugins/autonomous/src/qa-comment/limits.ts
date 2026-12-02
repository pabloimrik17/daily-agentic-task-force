// The refusals before upload (spec qa-evidence, "Attachment limits are checked before upload" and
// "Evidence shows synthetic data only"; design D7). Pure: the mode stats the files and passes what
// it found; every fault is reported with its file, its size and the limit it breaks, and nothing is
// dropped, shrunk or converted to get under a limit.

import { destinationOf } from "./format.ts";
import type { QaRecord } from "./record.ts";

const MEGABYTE = 1024 * 1024;

// GitHub's limit for an image or a GIF; a video's depends on the repository owner's plan.
export const IMAGE_LIMIT_BYTES = 10 * MEGABYTE;

// A video's limit: 10 MB on a Free plan, 100 MB on any other. An unknown plan (null) gets the
// lower one, so nothing GitHub would refuse is uploaded.
export function videoLimitFor(plan: string | null): number {
    return plan === null || plan === "free" ? 10 * MEGABYTE : 100 * MEGABYTE;
}

export const MAX_ATTACHMENTS = 50;

// The length of a comment's body GitHub accepts, in characters.
export const COMMENT_LIMIT_CHARS = 65_536;

// The types `gh pr comment --attach` uploads, by extension.
const IMAGE_TYPES = ["png", "jpg", "jpeg", "gif"];
const VIDEO_TYPES = ["mp4", "mov", "webm"];

export interface LimitFile {
    path: string; // as the record names it: relative to the attempt's directory
    bytes: number; // ignored when the file does not exist
    exists: boolean;
    outside?: boolean; // its real path, symbolic links followed, is not under the evidence directory
    scenario?: string; // the scenario whose evidence it is, to name it in a fault
}

type LimitRule =
    | "missing"
    | "outside-evidence"
    | "image-size"
    | "video-size"
    | "type"
    | "attachment-count"
    | "comment-size"
    | "home-directory";

export interface LimitFault {
    rule: LimitRule;
    file: string | null; // null for a fault of the comment as a whole
    scenario?: string;
    actual?: number; // bytes, a number of files or characters
    limit?: number; // in the same unit
    message: string;
}

export interface LimitInput {
    files: readonly LimitFile[];
    videoLimitBytes: number;
    body: string; // the rendered comment
    references: readonly string[]; // the paths the body attaches by, which gh replaces with assets
    home: string; // the machine's home directory
    record: QaRecord;
}

function megabytes(bytes: number): string {
    return `${Number((bytes / MEGABYTE).toFixed(1))} MB`;
}

// Empty when the file name has no extension.
function extensionOf(path: string): string {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
}

function named(file: LimitFile): string {
    return file.scenario === undefined ? file.path : `${file.path} (scenario ${file.scenario})`;
}

function fault(
    file: LimitFile,
    rule: LimitRule,
    message: string,
    extra: Partial<LimitFault> = {},
): LimitFault {
    return {
        rule,
        file: file.path,
        ...(file.scenario === undefined ? {} : { scenario: file.scenario }),
        message,
        ...extra,
    };
}

function sizeFault(
    file: LimitFile,
    rule: LimitRule,
    what: string,
    limit: number,
): LimitFault | undefined {
    return file.bytes > limit
        ? fault(
              file,
              rule,
              `${named(file)} is ${megabytes(file.bytes)}, over the ${megabytes(limit)} limit for ${what}`,
              { actual: file.bytes, limit },
          )
        : undefined;
}

function fileFault(file: LimitFile, videoLimitBytes: number): LimitFault | undefined {
    if (!file.exists) {
        return fault(file, "missing", `${named(file)} does not exist`);
    }
    if (file.outside === true) {
        return fault(
            file,
            "outside-evidence",
            `${named(file)} leads outside the evidence directory through a symbolic link: only files under it are uploaded`,
        );
    }
    const type = extensionOf(file.path);
    if (IMAGE_TYPES.includes(type)) {
        return sizeFault(file, "image-size", "an image or a GIF", IMAGE_LIMIT_BYTES);
    }
    return VIDEO_TYPES.includes(type)
        ? sizeFault(file, "video-size", "a video", videoLimitBytes)
        : fault(
              file,
              "type",
              `${named(file)} is of a type GitHub does not attach (${type === "" ? "no extension" : `.${type}`}); it takes ${[...IMAGE_TYPES, ...VIDEO_TYPES].join(", ")}`,
          );
}

function wholeFault(rule: LimitRule, message: string, actual?: number, limit?: number): LimitFault {
    return {
        rule,
        file: null,
        message,
        ...(actual === undefined ? {} : { actual }),
        ...(limit === undefined ? {} : { limit }),
    };
}

function countFaults(files: readonly LimitFile[]): LimitFault[] {
    return files.length > MAX_ATTACHMENTS
        ? [
              wholeFault(
                  "attachment-count",
                  `the comment would attach ${files.length} files, over the limit of ${MAX_ATTACHMENTS}`,
                  files.length,
                  MAX_ATTACHMENTS,
              ),
          ]
        : [];
}

function bodyFaults(body: string): LimitFault[] {
    return body.length > COMMENT_LIMIT_CHARS
        ? [
              wholeFault(
                  "comment-size",
                  `the comment body is ${body.length} characters, over GitHub's limit of ${COMMENT_LIMIT_CHARS}`,
                  body.length,
                  COMMENT_LIMIT_CHARS,
              ),
          ]
        : [];
}

function stringsOf(value: unknown): string[] {
    if (typeof value === "string") {
        return [value];
    }
    return typeof value === "object" && value !== null
        ? Object.values(value).flatMap(stringsOf)
        : [];
}

// The home directory, not a longer name that starts with it.
function holdsHome(text: string, home: string): boolean {
    const root = home.replace(/[/\\]+$/u, "");
    return (
        root !== "" &&
        new RegExp(`${root.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?![\\w.-])`, "u").test(text)
    );
}

// The body without its attachment references, in either form the body writes them: each is
// replaced with its uploaded asset, and one climbs through the home directory when the workspace
// is outside it and the state directory under it.
function unreferenced(body: string, references: readonly string[]): string {
    return references
        .flatMap((reference) => [destinationOf(reference), reference])
        .reduce((text, reference) => text.split(reference).join(""), body);
}

// Names the scenario (or the QA skip) whose text holds the home directory; the body is the last
// resort for text the record does not hold.
function homeFaults({ body, references, home, record }: LimitInput): LimitFault[] {
    const parts: { where: string; scenario?: string; part: unknown }[] = [
        ...record.scenarios.map((part) => ({
            where: `scenario ${part.id}`,
            scenario: part.id,
            part,
        })),
        ...(record.skip === undefined ? [] : [{ where: "the QA skip", part: record.skip }]),
    ];
    const message = (where: string) =>
        `${where} holds the home directory of this machine: QA evidence shows no path of the machine`;
    const found = parts
        .filter(({ part }) => stringsOf(part).some((text) => holdsHome(text, home)))
        .map(({ where, scenario }) => ({
            ...wholeFault("home-directory", message(where)),
            ...(scenario === undefined ? {} : { scenario }),
        }));
    if (found.length > 0) {
        return found;
    }
    return holdsHome(unreferenced(body, references), home)
        ? [wholeFault("home-directory", message("the comment"))]
        : [];
}

export function checkLimits(input: LimitInput): LimitFault[] {
    return [
        ...input.files.flatMap((file) => fileFault(file, input.videoLimitBytes) ?? []),
        ...countFaults(input.files),
        ...bodyFaults(input.body),
        ...homeFaults(input),
    ];
}
