import { describe, expect, it, vi } from "vitest";
import type { Exec } from "../../exec.ts";
import blocked from "./fixtures/beads-blocked.json";
import closedChildren from "./fixtures/beads-children-all.json";
import listing from "./fixtures/beads-list.json";
import { beadsWorkReader } from "./beads.ts";
import type { WorkReader, WorkTask } from "../types.ts";

const config = { enabled: true, directory: "/demo/.beads" };

async function readOne(work: WorkReader, task: WorkTask) {
    const read = await work.details([task]);
    return read.ok ? { ...read, value: read.value[0]! } : read;
}

function reader() {
    const exec = vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(listing) })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(blocked) })
        .mockResolvedValueOnce({ ok: true, stdout: "[]" });
    return { exec, work: beadsWorkReader(exec, config) };
}

async function listedFrom(entries: unknown[]) {
    const exec = vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(entries) })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(blocked) })
        .mockResolvedValueOnce({ ok: true, stdout: "[]" });
    return beadsWorkReader(exec, config).list();
}

describe("beadsWorkReader", () => {
    it("reads Beads blockers, their inverse and priority with exact argv", async () => {
        const { work, exec } = reader();
        const result = await work.list();
        expect(
            result.ok &&
                result.value.map(({ id, blockedBy, blocks, priority }) => ({
                    id,
                    blockedBy,
                    blocks,
                    priority,
                })),
        ).toEqual([
            { id: "demo-a", blockedBy: [], blocks: ["demo-b"], priority: "P2" },
            { id: "demo-b", blockedBy: ["demo-a"], blocks: [], priority: "P2" },
        ]);
        expect(exec.mock.calls).toEqual([
            [
                [
                    "-C",
                    config.directory,
                    "list",
                    "--json",
                    "--limit",
                    "0",
                    "--status",
                    "open,in_progress,blocked,deferred",
                ],
            ],
            [["-C", config.directory, "blocked", "--json"]],
            [
                [
                    "-C",
                    config.directory,
                    "list",
                    "--json",
                    "--limit",
                    "0",
                    "--status",
                    "closed",
                    "--label",
                    "ready-to-merge",
                ],
            ],
        ]);
    });

    it("Mapped to blocked", async () => {
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({
                ok: true,
                stdout: JSON.stringify([
                    { ...listing[0], id: "demo-x", status: "blocked" },
                    { ...listing[0], id: "demo-y", status: "deferred" },
                ]),
            })
            .mockResolvedValueOnce({ ok: true, stdout: "[]" })
            .mockResolvedValueOnce({ ok: true, stdout: "[]" });
        const mapped = { ...config, states: { "external-review": "blocked" } };
        const result = await beadsWorkReader(exec, mapped).list();
        expect(exec.mock.calls[0]?.[0].at(-1)).toBe("open,in_progress,blocked,deferred");
        expect(result.ok && result.value.map(({ id }) => id)).toEqual(["demo-x"]);
    });

    it("Unmapped status", async () => {
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({
                ok: true,
                stdout: JSON.stringify([{ ...listing[0], id: "demo-y", status: "deferred" }]),
            })
            .mockResolvedValueOnce({ ok: true, stdout: "[]" })
            .mockResolvedValueOnce({ ok: true, stdout: "[]" });
        const result = await beadsWorkReader(exec, {
            ...config,
            states: { "code-review": "blocked" },
        }).list();
        expect(result.ok && result.value).toEqual([]);
    });

    it("lists a closed task only while it carries ready-to-merge", async () => {
        const [first] = listing;
        const closed = [
            { ...first, id: "demo-m", status: "closed", labels: ["personal", "ready-to-merge"] },
            { ...first, id: "demo-n", status: "closed", labels: ["personal"] },
        ];
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(listing) })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(blocked) })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(closed) });
        const result = await beadsWorkReader(exec, config).list();
        expect(result.ok && result.value.map(({ id, closed }) => ({ id, closed }))).toEqual([
            { id: "demo-a", closed: false },
            { id: "demo-b", closed: false },
            { id: "demo-m", closed: true },
        ]);
    });

    it("includes blocked and deferred children of an open parent", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value[0]?.children).toEqual(["demo-c", "demo-d"]);
    });

    it("ignores a closed child", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value[1]?.children).toEqual([]);
    });

    it("reads the parent id from the listing and has no url", async () => {
        const subtask = listing.map((entry) =>
            entry.id === "demo-b" ? { ...entry, parent: "demo-a" } : entry,
        );
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(subtask) })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(blocked) })
            .mockResolvedValueOnce({ ok: true, stdout: "[]" })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(subtask) });
        const work = beadsWorkReader(exec, config);
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const task = listed.value[1]!;
        expect([task.url, task.parent]).toEqual([null, { id: "demo-a", url: null }]);
        expect(await readOne(work, task)).toEqual({ ok: true, value: { ...task, childCount: 1 } });
    });

    it("sets a null url and a null parent for a task without a parent", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const task = listed.value[0]!;
        exec.mockResolvedValueOnce({ ok: true, stdout: JSON.stringify([listing[0]]) });
        expect(await readOne(work, task)).toEqual({
            ok: true,
            value: { ...task, url: null, parent: null, children: [], childCount: 0 },
        });
    });

    it("leaves the child count unread in the listing", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value.map((task) => task.childCount)).toEqual([null, null]);
    });

    it("counts the open and closed children of several tasks from one listing", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockResolvedValueOnce({
            ok: true,
            stdout: JSON.stringify([...listing, ...closedChildren]),
        });
        const result = await work.details(listed.value);
        expect(
            result.ok &&
                result.value.map(({ id, children, childCount }) => ({ id, children, childCount })),
        ).toEqual([
            { id: "demo-a", children: ["demo-c", "demo-d"], childCount: 4 },
            { id: "demo-b", children: [], childCount: 1 },
        ]);
        expect(exec.mock.calls.slice(3)).toEqual([
            [["-C", config.directory, "list", "--json", "--limit", "0", "--all"]],
        ]);
        expect(exec.mock.calls.flatMap(([args]) => args)).not.toContain("--parent");
    });

    it("reads a child reopened since the listing as open", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const [first, ...rest] = closedChildren;
        exec.mockResolvedValueOnce({
            ok: true,
            stdout: JSON.stringify([listing[0], { ...first, status: "open" }, ...rest]),
        });
        const result = await readOne(work, listed.value[0]!);
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([
            [first!.id],
            closedChildren.length,
        ]);
    });

    it("counts no children for a task that was never a parent", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockResolvedValueOnce({ ok: true, stdout: JSON.stringify([listing[1]]) });
        const result = await readOne(work, listed.value[1]!);
        expect(result.ok && result.value.childCount).toBe(0);
    });

    it("counts a closed child whose other fields are unexpected", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const odd = { id: "demo-z", status: "closed", parent: "demo-a", title: 7, labels: "none" };
        exec.mockResolvedValueOnce({ ok: true, stdout: JSON.stringify([listing[0], odd]) });
        const result = await readOne(work, listed.value[0]!);
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([[], 1]);
    });

    it("fails naming the task that the listing of every task lacks", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockResolvedValueOnce({ ok: true, stdout: JSON.stringify([listing[0]]) });
        expect(await work.details(listed.value)).toEqual({
            ok: false,
            error: "bd list --all --json: demo-b is missing from the listing",
        });
    });

    it("fails on a malformed entry of the listing of every task, naming its index", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const noStatus = { id: "demo-z", parent: "demo-a" };
        exec.mockResolvedValueOnce({ ok: true, stdout: JSON.stringify([listing[0], noStatus]) });
        expect(await readOne(work, listed.value[0]!)).toEqual({
            ok: false,
            error: "bd list --all --json: output does not match the expected shape: $[1].status must be a string",
        });
    });

    it("makes no call for an empty list", async () => {
        const exec = vi.fn<Exec>();
        expect(await beadsWorkReader(exec, config).details([])).toEqual({ ok: true, value: [] });
        expect(exec).not.toHaveBeenCalled();
    });

    it("names bd list when the children listing fails", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockResolvedValueOnce({ ok: false, error: "bd failed" });
        expect(await readOne(work, listed.value[0]!)).toEqual({
            ok: false,
            error: "bd list --all --json: bd failed",
        });
    });

    it("Beads task typed bug: a task of type bug without the bug label is a bug task", async () => {
        const typed = listing.map((entry) =>
            entry.id === "demo-a" ? { ...entry, issue_type: "bug" } : entry,
        );
        const result = await listedFrom(typed);
        expect(result.ok && result.value.map(({ id, bug }) => ({ id, bug }))).toEqual([
            { id: "demo-a", bug: true },
            { id: "demo-b", bug: false },
        ]);
    });

    it("Beads task labelled bug: a task of type task carrying bug is not a bug task", async () => {
        const labelled = listing.map((entry) =>
            entry.id === "demo-a" ? { ...entry, labels: [...entry.labels, "bug"] } : entry,
        );
        const result = await listedFrom(labelled);
        expect(result.ok && result.value.map(({ id, bug }) => ({ id, bug }))).toEqual([
            { id: "demo-a", bug: false },
            { id: "demo-b", bug: false },
        ]);
    });

    it("keeps whether the task is a bug through detail", async () => {
        const typed = listing.map((entry) =>
            entry.id === "demo-a" ? { ...entry, issue_type: "bug" } : entry,
        );
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(typed) })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(blocked) })
            .mockResolvedValueOnce({ ok: true, stdout: "[]" })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(typed) });
        const work = beadsWorkReader(exec, config);
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const result = await readOne(work, listed.value[0]!);
        expect(result.ok && result.value.bug).toBe(true);
    });

    it("names bd blocked when that command fails", async () => {
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(listing) })
            .mockResolvedValueOnce({ ok: false, error: "bd failed" });
        expect(await beadsWorkReader(exec, config).list()).toEqual({
            ok: false,
            error: "bd blocked --json: bd failed",
        });
    });
});
