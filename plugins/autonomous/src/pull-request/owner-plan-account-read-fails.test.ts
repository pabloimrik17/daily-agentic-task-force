import { expect, it, vi } from "vitest";

import type { Exec } from "../exec.ts";
import ownerOrganization from "./fixtures/repo-owner-organization.json";
import ownerUser from "./fixtures/repo-owner-user.json";
import { gitHubPullRequests } from "./github.ts";

// The repository is read, the owner's account is not: the plan is unknown, which the port's
// contract answers with plan null (port.ts: "plan is null when unreadable").
function portReading(owner: unknown, accountError: string) {
    const gh = vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(owner) })
        .mockResolvedValueOnce({ ok: false, error: accountError });
    const other = vi.fn<Exec>().mockResolvedValue({ ok: true, stdout: "" });
    return { gh, port: gitHubPullRequests({ gh, git: other, hooked: other }, "/work/tree") };
}

it("knows no plan when the organization's account read fails", async () => {
    const { gh, port } = portReading(
        ownerOrganization,
        "HTTP 403: Resource protected by organization SAML enforcement",
    );
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "acme", plan: null } });
    expect(gh).toHaveBeenNthCalledWith(2, ["api", "orgs/acme"]);
});

it("knows no plan when the token cannot read its own user account", async () => {
    const { gh, port } = portReading(ownerUser, "HTTP 403: Resource not accessible by integration");
    expect(await port.ownerPlan()).toEqual({ ok: true, value: { owner: "demo", plan: null } });
    expect(gh).toHaveBeenNthCalledWith(2, ["api", "user"]);
});
