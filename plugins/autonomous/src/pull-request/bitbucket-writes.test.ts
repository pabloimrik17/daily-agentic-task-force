import { describe, expect, it } from "vitest";

import type { ExecResult } from "../exec.ts";
import { createForges } from "./forges.ts";
import type { PullRequests } from "./port.ts";
import { fakeForgeExecs } from "./test-fixtures.ts";

// What `twg` prints for a write is not known: these answers are invented, on purpose of any shape.
const printing = (stdout: string): PullRequests => {
    const answer = async (args: string[]): Promise<ExecResult> =>
        Promise.resolve({ ok: true, stdout: args[0] === "--version" ? "1.6.2\n" : stdout });
    const origins = { "/work/widgets": "https://bitbucket.org/acme/widgets.git" };
    return createForges(fakeForgeExecs({ origins, twg: () => answer })).pullRequests(
        "/work/widgets",
    );
};

const bodyFile = import.meta.filename; // any file that is there

const written = async (port: PullRequests): Promise<boolean[]> => {
    const results = await Promise.all([
        port.edit(7, { bodyFile }),
        port.ready(7),
        port.comment(7, bodyFile),
    ]);
    return results.map(({ ok }) => ok);
};

describe("a write that exits with 0", () => {
    it.each(["{}", '{"id":7}', "[]", "null", "", "Done."])(
        "is done when it prints %j",
        async (text) => {
            expect(await written(printing(text))).toEqual([true, true, true]);
        },
    );

    it.each(['{"ok":false}', '{"id":7,"partial":true}'])(
        "failed when it prints %j",
        async (text) => {
            expect(await written(printing(text))).toEqual([false, false, false]);
        },
    );

    it("gives no pull request without the number, the URL and the title of the one it opened", async () => {
        const port = printing('{"id":7,"title":"T"}');
        expect(
            await port.open({ base: "main", branch: "feature/x-1", title: "T", bodyFile }),
        ).toEqual({
            ok: false,
            error: expect.stringContaining("output.links must be an object") as string,
        });
    });
});
