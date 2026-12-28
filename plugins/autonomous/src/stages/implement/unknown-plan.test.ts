import { describe, expect, it } from "vitest";

import { limits } from "../../quota-gate/test-fixtures.ts";
import { TEAMMATES_CONTEXT_KEY, type Teammates } from "../teammates.ts";
import { stageEnv } from "../test-fixtures.ts";
import { isPaidPlan } from "./codex-plan.ts";
import { codexTeammatesCheck } from "./codex-teammates.ts";
import {
    authFile,
    CODEX_DIR,
    codexAccount,
    FAKE_HOME,
    modelsCache,
    teammatesEnv,
    type TeammatesSetup,
} from "./teammates-fixtures.ts";

const MODELS = `${CODEX_DIR}/models_cache.json`;
const AUTH = `${CODEX_DIR}/auth.json`;

async function detect(setup: TeammatesSetup, minWeeklyRemainingPercent = 20) {
    const teammates = teammatesEnv(
        { ...setup, files: { [MODELS]: modelsCache("gpt-a"), ...setup.files } },
        [],
        { minWeeklyRemainingPercent },
    );
    const result = await codexTeammatesCheck(stageEnv({ home: FAKE_HOME, teammates }), {});
    if (!result.ok) throw new Error(result.error);
    return JSON.parse(result.value[TEAMMATES_CONTEXT_KEY] ?? "null") as Teammates;
}

describe("an unknown plan is no paid plan (spec: 'A missing, unknown or unparseable plan')", () => {
    it("isPaidPlan('unknown') is false", () => {
        expect(isPaidPlan("unknown")).toBe(false);
    });

    it("OpenUsage account plan 'Unknown' does not offer Codex", async () => {
        const openusage = limits({ "codex@0a0b0c0d": codexAccount("Unknown", 2) });
        expect((await detect({ openusage })).codex.offered).toBe(false);
    });

    it("auth-file chatgpt_plan_type 'unknown' does not offer Codex", async () => {
        const files = { [AUTH]: authFile("unknown", "MARKER") };
        expect((await detect({ files })).codex.offered).toBe(false);
    });
});
