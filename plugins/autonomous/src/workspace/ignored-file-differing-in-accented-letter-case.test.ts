// Ignored files whose name differs from the one that the missing commits add in the case of a letter
// outside ASCII, which Git tells apart and some disks do not (spec task-branch, "A branch behind
// GitHub with uncommitted work is refused").

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { applyPlan } from "./apply-plan.ts";
import { readBranch } from "./branch.ts";
import {
    type Clones,
    commitAt,
    commitFiles,
    copiedClones,
    pushFiles,
    takeBranch,
} from "./clone-fixtures.ts";

const BRANCH = "feature/DOT-9-old-title";

const LOWER = "caf\u{e9}";
const UPPER = "CAF\u{c9}";
const DECOMPOSED = "cafe\u{301}"; // LOWER for a reader, with the accent as a character of its own

const SLOW = { timeout: 20_000 }; // some thirty Git processes each

const dirs = temporaryDirectories("accented-letter-case");
const probe = temporaryDirectories("accented-letter-case-probe");

afterEach(() => dirs.removeAll());
afterAll(() => probe.removeAll());

const setUp = copiedClones(dirs, { name: "repo", branch: BRANCH, change: "add-x" });

const ignoresAccentedCase = existsSync(probe.make(LOWER).replace(LOWER, UPPER));

// The branch in a clean worktree of `here`, which ignores `ignored`.
function held(clones: Clones, ignored: string): string {
    takeBranch(clones, BRANCH);
    const worktree = join(dirs.make("worktrees"), "task");
    gitSync(["-C", clones.here, "worktree", "add", worktree, BRANCH]);
    writeFileSync(join(clones.here, ".git", "info", "exclude"), `${ignored}\n`);
    return worktree;
}

function put(file: string): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "mine\n");
}

const reading = ({ here }: Clones) =>
    readBranch(isolatedGit, {
        repository: here,
        task: { id: "DOT-9", title: "Old title" },
        recorded: null,
    });

const inOneSpelling = (text: string) => text.normalize("NFC").toLowerCase();

// Refused as a task to skip, not as one that could not be read, with the file in either spelling.
function expectRefusal(found: Awaited<ReturnType<typeof reading>>, file: string): void {
    expect(found).toMatchObject({ ok: false });
    expect(found).not.toHaveProperty("unreadable", true);
    expect(inOneSpelling(found.ok ? "" : found.reason)).toContain(inOneSpelling(file));
}

describe("An ignored file whose name differs in the case of an accented letter", SLOW, () => {
    it.runIf(ignoresAccentedCase).each([
        ["the file itself", `${LOWER}.log`, `${UPPER}.log`],
        ["the file itself, in Cyrillic", "\u{436}.log", "\u{416}.log"],
        ["the file itself, its accent decomposed", `${DECOMPOSED}.log`, `${UPPER}.log`],
        ["its directory", `${LOWER}/a.log`, `${UPPER}/a.log`],
    ])("is named, and the task refused: %s", async (_which, mine, theirs) => {
        const clones = setUp();
        put(join(held(clones, "*.log"), mine));
        pushFiles(clones, [theirs]);

        expectRefusal(await reading(clones), mine);
    });

    it.runIf(ignoresAccentedCase)(
        "is kept, and the task refused, in an ignored repository of a sparse checkout",
        async () => {
            const clones = setUp();
            const worktree = held(clones, `/${LOWER}`);
            gitSync(["-C", worktree, "sparse-checkout", "set", "--no-cone", "/*"]);
            gitSync(["init", join(worktree, LOWER)]);
            const file = join(worktree, LOWER, "a");
            put(file);
            pushFiles(clones, [`${UPPER}/a`]);

            const found = await reading(clones);
            if (found.ok) {
                await applyPlan(isolatedGit, clones.here, BRANCH, found.plan);
            }

            expect(readFileSync(file, "utf8")).toBe("mine\n");
            expectRefusal(found, `${LOWER}/a`);
        },
    );
});

describe("A name with another letter case that is not in the way", SLOW, () => {
    async function expectForwarded(clones: Clones, worktree: string): Promise<void> {
        const found = await reading(clones);
        expect(found).toMatchObject({ ok: true, plan: { action: "fast-forward" } });
        if (found.ok) {
            const applied = await applyPlan(isolatedGit, clones.here, BRANCH, found.plan);
            expect(applied).toMatchObject({ ok: true });
        }
        expect(await commitAt(worktree, "HEAD")).toBe(await commitAt(clones.elsewhere, "HEAD"));
    }

    it("an ignored file with an accent, beside the one that the missing commits add", async () => {
        const clones = setUp();
        const worktree = held(clones, "*.log");
        const file = join(worktree, `${LOWER}.log`);
        put(file);
        pushFiles(clones, [`${UPPER}S.log`]);

        await expectForwarded(clones, worktree);
        expect(readFileSync(file, "utf8")).toBe("mine\n");
    });

    it("a committed file that the missing commits rename in the case of its letters", async () => {
        const clones = setUp();
        commitFiles(clones.elsewhere, ["notes.md"]);
        gitSync(["-C", clones.elsewhere, "push"]);
        const worktree = held(clones, "*.log");
        gitSync(["-C", clones.elsewhere, "mv", "notes.md", "NOTES.md"]);
        gitSync(["-C", clones.elsewhere, "commit", "-m", "rename"]);
        gitSync(["-C", clones.elsewhere, "push"]);

        await expectForwarded(clones, worktree);
    });
});
