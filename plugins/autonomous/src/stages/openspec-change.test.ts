import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PullRequests } from "../pull-request/port.ts";
import {
    countTasks,
    findBranchChange,
    readBranchChange,
    readTaskCounts,
} from "./openspec-change.ts";
import { wrapUpChangeCheck } from "./openspec-stage.ts";
import { gitSync, isolatedGit as git, stageEnv, tipOf } from "./test-fixtures.ts";

let root: string;
let clone: string;

function run(cwd: string, ...args: string[]): void {
    gitSync(
        [
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.com",
            "-c",
            "commit.gpgsign=false",
            ...args,
        ],
        cwd,
    );
}

function write(path: string, content = "x\n"): void {
    const full = join(clone, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
}

function commit(message: string): void {
    run(clone, "add", "-A");
    run(clone, "commit", "-m", message);
}

function push(): void {
    run(clone, "push", "origin", "feature/work");
}

function archive(name: string, date = "2026-12-03"): void {
    mkdirSync(join(clone, "openspec/changes/archive"), { recursive: true });
    run(clone, "mv", `openspec/changes/${name}`, `openspec/changes/archive/${date}-${name}`);
}

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "openspec-change-"));
    const origin = join(root, "origin.git");
    clone = join(root, "clone");
    run(root, "init", "--bare", "-b", "main", origin);
    run(root, "clone", origin, clone);
    run(clone, "checkout", "-b", "main");
    write("README.md");
    write("openspec/changes/y/proposal.md");
    write("plugins/x/GLOSSARY.md", "base\n");
    commit("base");
    run(clone, "push", "origin", "main");
    run(clone, "checkout", "-b", "feature/work");
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

const lookup = (ref = "feature/work") => ({ directory: clone, base: "main", ref });

describe("findBranchChange", () => {
    it("One change: the branch adds the files of a change", async () => {
        write("openspec/changes/read-github-blockers/proposal.md");
        write("openspec/changes/read-github-blockers/tasks.md");
        commit("propose");

        expect(await findBranchChange(git, lookup())).toEqual({
            ok: true,
            value: "read-github-blockers",
        });
    });

    it("No change: the branch adds only files outside openspec/changes", async () => {
        write("docs/notes.md");
        commit("notes");

        const found = await findBranchChange(git, lookup());

        expect(found.ok).toBe(false);
        expect(!found.ok && found.error).toContain("adds no OpenSpec change");
        expect(!found.ok && found.error).toContain("feature/work");
        expect(!found.ok && found.error).toContain("origin/main");
    });

    it("Two changes: the error names both", async () => {
        write("openspec/changes/alpha/proposal.md");
        write("openspec/changes/beta/proposal.md");
        commit("propose two");

        const found = await findBranchChange(git, lookup());

        expect(found.ok).toBe(false);
        expect(!found.ok && found.error).toContain("alpha");
        expect(!found.ok && found.error).toContain("beta");
    });

    it("Archive only: archived and archiving changes are not the change to implement", async () => {
        write("openspec/changes/archive/2026-01-01-x/proposal.md");
        commit("add archived");
        run(clone, "mv", "openspec/changes/y", "openspec/changes/archive/2026-01-02-y");
        commit("archive y");

        const found = await findBranchChange(git, lookup());

        expect(found.ok).toBe(false);
        expect(!found.ok && found.error).toContain("adds no OpenSpec change");
    });

    it("Glossary alongside: a modified glossary file does not hide the change", async () => {
        write("plugins/x/GLOSSARY.md", "changed\n");
        write("plugins/x/NEW.md");
        write("openspec/changes/gamma/proposal.md");
        write("openspec/changes/gamma/design.md");
        commit("propose with glossary");

        expect(await findBranchChange(git, lookup())).toEqual({ ok: true, value: "gamma" });
    });

    it("HEAD: the checked out branch is inspected when ref is HEAD", async () => {
        write("openspec/changes/delta/proposal.md");
        commit("propose");

        expect(await findBranchChange(git, lookup("HEAD"))).toEqual({ ok: true, value: "delta" });
    });

    it("Commit read under the branch's name: the errors name the branch", async () => {
        const commit = tipOf(clone, "feature/work")!;
        const named = { ...lookup(commit), name: "feature/work" };

        expect(await findBranchChange(git, named)).toEqual({
            ok: false,
            error: "feature/work adds no OpenSpec change under openspec/changes/ compared with origin/main",
        });
        const unread = await findBranchChange(git, { ...named, base: "nope" });
        expect(!unread.ok && unread.error).toContain("merge base of feature/work and origin/nope");
    });

    it("Git failure: an unknown base is reported with what was being done", async () => {
        const found = await findBranchChange(git, { ...lookup(), base: "nope" });

        expect(found.ok).toBe(false);
        expect(!found.ok && found.error).toContain("finding the merge base");
    });
});

describe("readBranchChange", () => {
    it("Change not archived: the branch's change is read active, with its unchecked tasks", async () => {
        write("openspec/changes/add-export/proposal.md");
        write(
            "openspec/changes/add-export/tasks.md",
            "- [x] 1.1 Done\n- [ ] 1.2 Left\n  - [ ] 1.3 Nested\n",
        );
        commit("propose");
        push();

        expect(await readBranchChange(git, lookup())).toEqual({
            ok: true,
            value: {
                name: "add-export",
                archived: false,
                dir: "openspec/changes/add-export",
                unchecked: ["1.2 Left", "1.3 Nested"],
            },
        });
    });

    it("Change archived by the branch: the change is read archived, under its dated directory", async () => {
        write("openspec/changes/add-export/proposal.md");
        write("openspec/changes/add-export/tasks.md", "- [x] 1.1 Done\n");
        commit("propose");
        archive("add-export");
        commit("archive");
        push();

        expect(await readBranchChange(git, lookup())).toEqual({
            ok: true,
            value: {
                name: "add-export",
                archived: true,
                dir: "openspec/changes/archive/2026-12-03-add-export",
                unchecked: [],
            },
        });
    });

    it("Change archived with a task left unchecked: the archived change lists it", async () => {
        write(
            "openspec/changes/add-export/tasks.md",
            "- [x] 1.1 Done\n- [ ] 2.1 After the merge\n",
        );
        commit("propose");
        archive("add-export");
        commit("archive");
        push();

        const read = await readBranchChange(git, lookup());

        expect(read.ok && read.value?.archived).toBe(true);
        expect(read.ok && read.value?.unchecked).toEqual(["2.1 After the merge"]);
    });

    it("Change with loosely written task lines: the unchecked ones are listed as OpenSpec counts them", async () => {
        write("openspec/changes/add-export/proposal.md");
        write(
            "openspec/changes/add-export/tasks.md",
            [
                "-[ ] tight",
                "-  [ ] wide",
                "-\t[ ] tab",
                "- [] empty box",
                "- [  ] padded box",
                "- [ ]",
                "- [~] partial",
                "- [ ] crlf\r",
                "- [x] done",
                "- [ ](./link.md)",
                "- [A](./link.md)",
                "- [Some doc](./doc.md)",
                "",
            ].join("\n"),
        );
        commit("propose");
        push();

        const read = await readBranchChange(git, lookup());

        expect(read.ok && read.value?.unchecked).toEqual([
            "tight",
            "wide",
            "tab",
            "empty box",
            "padded box",
            "- [ ]",
            "partial",
            "crlf",
            "(./link.md)",
        ]);
    });

    it("Change without a tasks.md: it has no unchecked task", async () => {
        write("openspec/changes/add-export/proposal.md");
        commit("propose");
        push();

        const read = await readBranchChange(git, lookup());

        expect(read.ok && read.value?.unchecked).toEqual([]);
    });

    it("Branch without a change: nothing is read, and the reader says so with no change", async () => {
        write("docs/notes.md");
        commit("notes");
        push();

        expect(await readBranchChange(git, lookup())).toEqual({ ok: true, value: null });
    });

    it("Branch adding more than one change: refused, naming both, one of them archived", async () => {
        write("openspec/changes/one/proposal.md");
        write("openspec/changes/two/proposal.md");
        commit("propose");
        archive("one");
        commit("archive one");
        push();

        const read = await readBranchChange(git, lookup());

        expect(read.ok).toBe(false);
        expect(!read.ok && read.error).toContain("more than one OpenSpec change");
        expect(!read.ok && read.error).toContain("one, two");
        expect(!read.ok && read.unreadable).toBeUndefined();
    });

    it("Branch not on origin: unreadable, with the fetch's reason", async () => {
        write("openspec/changes/add-export/proposal.md");
        commit("propose");

        const read = await readBranchChange(git, lookup());

        expect(read.ok).toBe(false);
        expect(!read.ok && read.unreadable).toBe(true);
        expect(!read.ok && read.error).toContain("fetching main and feature/work from origin");
    });
});

describe("countTasks", () => {
    it("Checked and unchecked tasks: every task line is counted, only the unchecked ones are unchecked", () => {
        expect(countTasks("- [x] 1.1 Done\n- [X] 1.2 Done too\n- [ ] 1.3 Left\n")).toEqual({
            total: 3,
            unchecked: 1,
        });
    });

    it("Loose checkbox marks: any mark but x or X is unchecked, and each line is one task", () => {
        expect(
            countTasks(
                "- [ x ] spaced done\n* [X] star done\n1. [ ] numbered\n-[ ] tight\n- [~] partial\n",
            ),
        ).toEqual({ total: 5, unchecked: 3 });
    });

    it("Non-task lines: they are not counted", () => {
        expect(
            countTasks("# Tasks\n\nSome prose [x] here\n- plain item\n- [x] 1.1 Done\n"),
        ).toEqual({ total: 1, unchecked: 0 });
    });

    it("Empty text: no task", () => {
        expect(countTasks("")).toEqual({ total: 0, unchecked: 0 });
    });
});

describe("readTaskCounts", () => {
    it("Change on the ref: its task lines are counted as they are on that ref", async () => {
        write(
            "openspec/changes/add-export/tasks.md",
            "- [x] 1.1 Done\n- [ ] 1.2 Left\n* [X] 1.3 Done too\n",
        );
        commit("propose");
        push();
        write("openspec/changes/add-export/tasks.md", "- [ ] 1.1 Edited locally\n");

        expect(await readTaskCounts(git, lookup(), "openspec/changes/add-export")).toEqual({
            ok: true,
            value: { total: 3, unchecked: 1 },
        });
    });

    it("Change without a tasks.md on the ref: unreadable, naming the directory and the ref", async () => {
        write("openspec/changes/add-export/proposal.md");
        commit("propose");
        push();

        const read = await readTaskCounts(git, lookup(), "openspec/changes/add-export");

        expect(read.ok).toBe(false);
        expect(!read.ok && read.error).toBe(
            "no tasks.md in openspec/changes/add-export on feature/work",
        );
    });

    it("A tasks.md with no task line: 0 of 0", async () => {
        write("openspec/changes/add-export/tasks.md", "# Tasks\n");
        commit("propose");
        push();

        expect(await readTaskCounts(git, lookup(), "openspec/changes/add-export")).toEqual({
            ok: true,
            value: { total: 0, unchecked: 0 },
        });
    });

    it("A directory named tasks.md is not a tasks.md: the count is unreadable, not 0 of 0", async () => {
        write("openspec/changes/add-export/tasks.md/inner.md", "- [ ] 1.1 Hidden task\n");
        commit("propose");
        push();

        const read = await readTaskCounts(git, lookup(), "openspec/changes/add-export");

        expect(read.ok).toBe(false);
        expect(!read.ok && read.error).toContain("openspec/changes/add-export/tasks.md");
    });

    it("A symlinked tasks.md gives the advice an unknown task count", async () => {
        write("openspec/changes/add-export/actual.md", "- [ ] 1.1 Real task\n");
        symlinkSync("actual.md", join(clone, "openspec/changes/add-export/tasks.md"));
        commit("propose");
        push();

        const read = await readTaskCounts(git, lookup(), "openspec/changes/add-export");

        expect(read.ok).toBe(false);
        expect(!read.ok && read.error).toContain("openspec/changes/add-export/tasks.md");
    });

    it("Unknown ref: unreadable, with the git failure's reason", async () => {
        const read = await readTaskCounts(git, lookup("no-such-ref"), "openspec/changes/y");

        expect(read.ok).toBe(false);
        expect(!read.ok && read.unreadable).toBe(true);
        expect(!read.ok && read.error).toContain(
            "reading openspec/changes/y/tasks.md on no-such-ref",
        );
    });
});

// Wrap-up reads the branch's change as ready to merge's prerequisites do: one change, active or
// archived, and its unchecked tasks refuse nothing.
describe("wrapUpChangeCheck", () => {
    function check() {
        const defaultBranch: PullRequests["defaultBranch"] = () =>
            Promise.resolve({ ok: true, value: "main" });
        const env = stageEnv({ repository: clone, branch: "feature/work" });
        return wrapUpChangeCheck(
            {
                ...env,
                readers: {
                    ...env.readers,
                    git,
                    pullRequests: { defaultBranch } as Partial<PullRequests> as PullRequests,
                },
            },
            {},
        );
    }

    it("Change not archived: the context names it, its unchecked task refusing nothing", async () => {
        write(
            "openspec/changes/add-export/tasks.md",
            "- [x] 1.1 Done\n- [ ] 1.2 After the merge\n",
        );
        commit("propose");
        push();

        expect(await check()).toEqual({ ok: true, value: { change: "add-export" } });
    });

    it("Change archived by the branch: the context names the archived change", async () => {
        write("openspec/changes/add-export/tasks.md", "- [x] 1.1 Done\n");
        commit("propose");
        archive("add-export");
        commit("archive");
        push();

        expect(await check()).toEqual({ ok: true, value: { change: "add-export" } });
    });

    it("Branch without a change: refused, saying the branch adds no OpenSpec change", async () => {
        write("docs/notes.md");
        commit("notes");
        push();

        expect(await check()).toEqual({
            ok: false,
            error: "feature/work adds no OpenSpec change under openspec/changes/ compared with origin/main",
        });
    });

    it("Branch adding more than one change: refused, naming both", async () => {
        write("openspec/changes/one/proposal.md");
        write("openspec/changes/two/proposal.md");
        commit("propose");
        archive("one");
        commit("archive one");
        push();

        const found = await check();

        expect(found.ok).toBe(false);
        expect(!found.ok && found.error).toBe(
            "feature/work adds more than one OpenSpec change compared with origin/main: one, two",
        );
    });
});
