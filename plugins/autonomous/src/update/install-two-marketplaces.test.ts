import { describe, expect, it } from "vitest";

import { fakeClaude, LIST, stdout, updateLine } from "./fixtures/fake-cache.ts";
import { readVersions, type UserInstall } from "./install.ts";

const HOME = "/home/user/.claude/plugins";
const A = "market-a";
const B = "market-b";

function entry(marketplace: string, version: string) {
    return {
        id: `autonomous@${marketplace}`,
        version,
        scope: "user",
        enabled: true,
        installPath: `${HOME}/cache/${marketplace}/autonomous/${version}`,
    };
}

describe("Two user-scope installs of autonomous from different marketplaces", () => {
    it("reads back the install it updated, whatever the list order", async () => {
        const install: UserInstall = {
            id: `autonomous@${A}`,
            version: "2.7.0",
            installPath: entry(A, "2.7.0").installPath,
        };
        const claude = fakeClaude({
            [`plugin marketplace update ${A} --json`]: stdout(
                JSON.stringify({ command: "marketplace-update", outcome: "ok", marketplace: A }),
            ),
            [`plugin update autonomous@${A} --scope user --json`]: stdout(updateLine("ok")),
            [LIST]: stdout(JSON.stringify([entry(B, "1.0.0"), entry(A, "2.8.0")])),
        });

        const versions = await readVersions(claude.exec, install, true);

        expect(versions).toEqual({
            ok: true,
            value: {
                installed: { version: "2.8.0", directory: entry(A, "2.8.0").installPath },
                offered: null,
            },
        });
    });
});
