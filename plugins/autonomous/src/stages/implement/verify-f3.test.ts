import { describe, expect, it } from "vitest";

import type { TeammatesConfig } from "../../config.ts";
import { stageEnv } from "../test-fixtures.ts";
import { TEAMMATES_CONTEXT_KEY, type Teammates } from "../teammates.ts";
import { codexTeammatesCheck } from "./codex-teammates.ts";
import { authFile, CODEX_DIR, FAKE_HOME, modelsCache, teammatesEnv } from "./teammates-fixtures.ts";

const MARKER = "MARKER-f3";

async function reasonFor(plan: string): Promise<string> {
    const config: Partial<TeammatesConfig["codex"]> = {};
    const teammates = teammatesEnv(
        {
            openusage: undefined,
            files: {
                [`${CODEX_DIR}/auth.json`]: authFile(plan, MARKER),
                [`${CODEX_DIR}/models_cache.json`]: modelsCache("gpt-a"),
            },
        },
        [],
        config,
    );
    const result = await codexTeammatesCheck(stageEnv({ home: FAKE_HOME, teammates }), {});
    if (!result.ok) throw new Error(result.error);
    return (JSON.parse(result.value[TEAMMATES_CONTEXT_KEY] ?? "null") as Teammates).codex.reason;
}

describe("F3: an auth file whose plan claim is an empty string", () => {
    it("says no plan was found, not that the plan is free (spec: Plan unreadable)", async () => {
        expect(await reasonFor("")).toMatch(/^not offered: no Codex plan was found/);
    });

    it("control: a plan claim of `free` still names the free plan", async () => {
        expect(await reasonFor("free")).toBe("not offered: the Codex plan is free");
    });
});
