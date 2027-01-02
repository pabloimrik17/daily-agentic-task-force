import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

interface SourceFile {
    file: string; // from `src/`
    text: string;
}

const OWNER = "pull-request/";

// Tests and their fakes may read the labels; a fake that only declares the method does not match.
const isTestCode = (file: string): boolean =>
    /\.test\.ts$|(?:^|\/)[^/]*fixtures[^/]*(?:\/|\.ts$)/.test(file);

// A member access, by dot or by name, or the method taken out of the port.
const READS =
    /\.\s*pullRequestLabels\b|\[\s*["'`]pullRequestLabels["'`]\s*\]|\{[^{}()]*\bpullRequestLabels\b[^{}()]*\}\s*(?:=(?!>)|:\s*PullRequests\b)/;

const readers = (files: readonly SourceFile[]): string[] =>
    files.filter(({ file, text }) => !isTestCode(file) && READS.test(text)).map(({ file }) => file);

const outsiders = (files: readonly SourceFile[]): string[] =>
    readers(files).filter((file) => !file.startsWith(OWNER));

const SOURCE = path.join(import.meta.dirname, "..");

const sources = (): SourceFile[] =>
    readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
        .map((entry) => path.join(SOURCE, entry))
        .filter((file) => file.endsWith(".ts") && statSync(file).isFile())
        .map((found) => ({
            file: path.relative(SOURCE, found),
            text: readFileSync(found, "utf8"),
        }));

describe("Nothing reads the labels of a pull request", () => {
    it("only the pull request module reads them", () => {
        const files = sources();

        expect(readers(files)).toContain("pull-request/labels.ts");
        expect(outsiders(files)).toEqual([]);
    });

    it.each([
        "const read = await port.pullRequestLabels(7);",
        "const read = await ctx.io\n    .pullRequests(path)\n    .pullRequestLabels(7);",
        'await port["pullRequestLabels"](7);',
        "const { find, pullRequestLabels } = port;",
        "const read = async ({ pullRequestLabels }: PullRequests) => pullRequestLabels(7);",
    ])("reports a made-up offender: %s", (text) => {
        expect(outsiders([{ file: "select/offender.ts", text }])).toEqual(["select/offender.ts"]);
    });

    it("does not report the module, the tests, their fakes or a declaration", () => {
        const call = "await port.pullRequestLabels(7);";
        const files = [
            { file: "pull-request/labels.ts", text: call },
            { file: "select/step.test.ts", text: call },
            { file: "attempts/test-fixtures.ts", text: call },
            { file: "pull-request/fixtures/port.ts", text: call },
            { file: "select/fake.ts", text: "const port = { pullRequestLabels: async () => [] };" },
        ];

        expect(outsiders(files)).toEqual([]);
    });
});
