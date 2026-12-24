import { describe, expect, it } from "vitest";

import { UPDATE_SCHEMA, type UpdateCheck, type UpdateOutcome } from "../update/types.ts";
import { targetVersion } from "./target-version.ts";

function check(outcome: UpdateOutcome, installed: string | null): UpdateCheck {
    return {
        schema: UPDATE_SCHEMA,
        outcome,
        running: { version: "3.8.0", directory: "/copy/3.8.0" },
        installed: installed === null ? null : { version: installed, directory: "/copy/other" },
        offered: null,
        holds: [],
        line: outcome,
        root: "/copy/3.8.0",
    };
}

describe("targetVersion", () => {
    it("is the running version at the loop's start, before any check", () => {
        expect(targetVersion(null, "3.8.0")).toBe("3.8.0");
    });

    it("is the installed version after a check that installed a new release", () => {
        expect(targetVersion(check("installed", "3.9.0"), "3.8.0")).toBe("3.9.0");
    });

    it("is the installed version after a current check", () => {
        expect(targetVersion(check("current", "3.8.0"), "3.8.0")).toBe("3.8.0");
    });

    it("is the running version after a held release, not the installed one", () => {
        expect(targetVersion(check("held", "3.9.0"), "3.8.0")).toBe("3.8.0");
    });

    it("is the running version after a restart that accepted the hold", () => {
        expect(targetVersion(null, "3.9.0")).toBe("3.9.0");
    });

    it.each(["current", "installed"] as const)(
        "is the running version after a %s check that read no install",
        (outcome) => {
            expect(targetVersion(check(outcome, null), "3.8.0")).toBe("3.8.0");
        },
    );

    it.each(["skipped", "failed", "off"] as const)(
        "is the running version after a %s check that read no install",
        (outcome) => {
            expect(targetVersion(check(outcome, null), "3.8.0")).toBe("3.8.0");
        },
    );

    it.each(["skipped", "failed", "off"] as const)(
        "is the running version after a %s check that read another install",
        (outcome) => {
            expect(targetVersion(check(outcome, "3.9.0"), "3.8.0")).toBe("3.8.0");
        },
    );
});
