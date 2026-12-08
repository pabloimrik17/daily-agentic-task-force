import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { pendingHolds, readAcceptedHolds, readDeclaredHolds, UNREADABLE_HOLD_ID } from "./holds.ts";

const PLUGIN_ROOT = fileURLToPath(new URL("../..", import.meta.url));

describe("the shipped update holds", () => {
    let state = "";

    beforeEach(async () => {
        state = await mkdtemp(join(tmpdir(), "holds-shipped-state-"));
    });

    afterEach(async () => {
        await rm(state, { recursive: true, force: true });
    });

    it("validates and declares the qa-stage hold with its reason", async () => {
        const declared = await readDeclaredHolds(PLUGIN_ROOT);
        expect(declared.map((hold) => hold.id)).not.toContain(UNREADABLE_HOLD_ID);
        expect(declared).toContainEqual({
            id: "qa-stage",
            reason: "QA runs what tasks deliver on this machine and publishes screenshots and videos on their pull requests",
        });
    });

    it("leaves the qa-stage hold pending on a fresh state directory", async () => {
        const pending = pendingHolds(
            await readDeclaredHolds(PLUGIN_ROOT),
            await readAcceptedHolds(state),
        );
        expect(pending.map((hold) => hold.id)).toContain("qa-stage");
    });

    it("declares the wrap-up-stage hold with its reason", async () => {
        const declared = await readDeclaredHolds(PLUGIN_ROOT);
        expect(declared.map((hold) => hold.id)).not.toContain(UNREADABLE_HOLD_ID);
        expect(declared).toContainEqual({
            id: "wrap-up-stage",
            reason: "Wrap-up starts on the tasks already labelled wrap-up: it merges the default branch into their branches, archives their changes and resolves their threads",
        });
    });

    it("leaves the wrap-up-stage hold pending on a fresh state directory", async () => {
        const pending = pendingHolds(
            await readDeclaredHolds(PLUGIN_ROOT),
            await readAcceptedHolds(state),
        );
        expect(pending.map((hold) => hold.id)).toContain("wrap-up-stage");
    });

    it("declares the rex-session-manager hold with its reason", async () => {
        const declared = await readDeclaredHolds(PLUGIN_ROOT);
        expect(declared.map((hold) => hold.id)).not.toContain(UNREADABLE_HOLD_ID);
        expect(declared).toContainEqual({
            id: "rex-session-manager",
            reason: "New sessions open in Rex instead of Agent of Empires: have rex installed with its server running and Claude Code trusting workspace.root, or, to keep Agent of Empires, stop every loop, set sessions.manager to aoe, then start each loop again with its flags and accept",
        });
    });

    it("leaves the rex-session-manager hold pending on a fresh state directory", async () => {
        const pending = pendingHolds(
            await readDeclaredHolds(PLUGIN_ROOT),
            await readAcceptedHolds(state),
        );
        expect(pending.map((hold) => hold.id)).toContain("rex-session-manager");
    });
});
