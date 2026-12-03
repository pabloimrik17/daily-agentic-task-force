import { describe, expect, it } from "vitest";

import {
    checkLimits,
    COMMENT_LIMIT_CHARS,
    IMAGE_LIMIT_BYTES,
    type LimitFile,
    type LimitInput,
    MAX_ATTACHMENTS,
} from "./limits.ts";
import { HOME, qaRecord as record, scenario } from "./test-fixtures.ts";

const MB = 1024 * 1024;

function file(path: string, megabytes: number, overrides: Partial<LimitFile> = {}): LimitFile {
    return { path, bytes: megabytes * MB, exists: true, scenario: "login", ...overrides };
}

function check(overrides: Partial<LimitInput> = {}) {
    return checkLimits({
        files: [file("evidence/a.png", 1)],
        videoLimitBytes: 100 * MB,
        body: "A short body",
        references: [],
        home: HOME,
        record: record(),
        ...overrides,
    });
}

describe("Attachment limits are checked before upload", () => {
    it("lets files within the limits through", () => {
        expect(
            check({
                files: [
                    file("evidence/a.png", 10),
                    file("evidence/b.gif", 3),
                    file("evidence/c.jpg", 1),
                    file("evidence/d.mp4", 60),
                ],
            }),
        ).toEqual([]);
    });

    it("GIF too large: names the file, 14 MB and the limit of 10 MB", () => {
        const faults = check({ files: [file("evidence/flow.gif", 14)] });
        expect(faults).toEqual([
            {
                rule: "image-size",
                file: "evidence/flow.gif",
                scenario: "login",
                actual: 14 * MB,
                limit: IMAGE_LIMIT_BYTES,
                message:
                    "evidence/flow.gif (scenario login) is 14 MB, over the 10 MB limit for an image or a GIF",
            },
        ]);
    });

    it("Video on a Free plan: names the file and the limit of 10 MB", () => {
        const faults = check({ files: [file("evidence/flow.mp4", 25)], videoLimitBytes: 10 * MB });
        expect(faults).toHaveLength(1);
        expect(faults[0]).toMatchObject({
            rule: "video-size",
            file: "evidence/flow.mp4",
            limit: 10 * MB,
        });
        expect(faults[0]?.message).toContain("25 MB, over the 10 MB limit for a video");
    });

    it("lets a video through up to the repository's limit", () => {
        expect(
            check({ files: [file("evidence/flow.mov", 25)], videoLimitBytes: 100 * MB }),
        ).toEqual([]);
    });

    it("Several files over the limit: names both", () => {
        const faults = check({
            files: [
                file("evidence/a.png", 11),
                file("evidence/ok.png", 1),
                file("evidence/b.png", 12.5),
            ],
        });
        expect(faults.map(({ file: name }) => name)).toEqual(["evidence/a.png", "evidence/b.png"]);
        expect(faults[1]?.message).toContain("12.5 MB");
    });

    it("Evidence file missing: names the scenario and the file, and reads no size from it", () => {
        const faults = check({
            files: [
                {
                    path: "evidence/login-after.png",
                    bytes: 99 * MB,
                    exists: false,
                    scenario: "login",
                },
            ],
        });
        expect(faults).toEqual([
            {
                rule: "missing",
                file: "evidence/login-after.png",
                scenario: "login",
                message: "evidence/login-after.png (scenario login) does not exist",
            },
        ]);
    });

    it("refuses a type GitHub does not attach, and a file with no extension", () => {
        const faults = check({ files: [file("evidence/a.bmp", 1), file("evidence/notes", 1)] });
        expect(faults.map(({ rule }) => rule)).toEqual(["type", "type"]);
        expect(faults[0]?.message).toContain("(.bmp)");
        expect(faults[1]?.message).toContain("no extension");
    });

    it("reads the extension in any case", () => {
        expect(check({ files: [file("evidence/A.PNG", 1)] })).toEqual([]);
    });

    it("refuses more than 50 attachments, and accepts 50", () => {
        const many = (n: number) =>
            Array.from({ length: n }, (_, index) => file(`evidence/${index}.png`, 1));
        expect(check({ files: many(MAX_ATTACHMENTS) })).toEqual([]);
        const faults = check({ files: many(MAX_ATTACHMENTS + 1) });
        expect(faults).toEqual([
            expect.objectContaining({
                rule: "attachment-count",
                file: null,
                actual: 51,
                limit: MAX_ATTACHMENTS,
            }),
        ]);
    });

    it("refuses a body over GitHub's comment limit, and accepts one at it", () => {
        expect(check({ body: "x".repeat(COMMENT_LIMIT_CHARS) })).toEqual([]);
        const faults = check({ body: "x".repeat(COMMENT_LIMIT_CHARS + 1) });
        expect(faults).toEqual([
            expect.objectContaining({
                rule: "comment-size",
                file: null,
                actual: COMMENT_LIMIT_CHARS + 1,
                limit: COMMENT_LIMIT_CHARS,
            }),
        ]);
    });

    it("reports every fault at once, in the order of the files", () => {
        const faults = check({
            files: [file("evidence/a.png", 11), file("evidence/b.png", 1, { exists: false })],
            body: "x".repeat(COMMENT_LIMIT_CHARS + 1),
        });
        expect(faults.map(({ rule }) => rule)).toEqual(["image-size", "missing", "comment-size"]);
    });
});

describe("Evidence shows synthetic data only (limits)", () => {
    const transcript = (text: string) =>
        record({
            scenarios: [
                scenario({ id: "clean" }),
                scenario({
                    id: "cli",
                    evidence: [
                        { kind: "text", text, missingTool: "a recorder", caption: "The run" },
                    ],
                }),
            ],
        });

    it("Home directory in a transcript: names the scenario and the rule", () => {
        const faults = check({
            record: transcript(`$ cat ${HOME}/project/file.ts`),
            body: `$ cat ${HOME}/project/file.ts`,
        });
        expect(faults).toEqual([
            expect.objectContaining({ rule: "home-directory", file: null, scenario: "cli" }),
        ]);
        expect(faults[0]?.message).toContain(
            "scenario cli holds the home directory of this machine",
        );
    });

    it("rejects the comment when only the body holds the home directory", () => {
        const faults = check({ body: `seen at ${HOME}` });
        expect(faults).toHaveLength(1);
        expect(faults[0]?.message).toContain("the comment holds the home directory");
    });

    it("rejects a home directory given with a trailing slash, and a QA skip's justification", () => {
        const skipped = record({
            scenarios: [],
            skip: {
                reason: "no-end-user",
                justification: [{ file: `${HOME}/a.md`, why: "Prose" }],
            },
        });
        const faults = check({ record: skipped, home: `${HOME}/`, body: "x" });
        expect(faults).toEqual([expect.objectContaining({ rule: "home-directory" })]);
        expect(faults[0]?.message).toContain("the QA skip");
    });

    it("does not take a longer name that starts like the home directory for it", () => {
        expect(
            check({ body: `${HOME}-other/file`, record: transcript("see /Users/someone2/x") }),
        ).toEqual([]);
    });

    it("checks nothing when no home directory is given", () => {
        expect(check({ home: "", body: "/Users/x" })).toEqual([]);
    });
});
