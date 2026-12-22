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

function listedFrom(entries: unknown[]) {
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
            .mockResolvedValueOnce({ ok: true, stdout: "[]" });
        const work = beadsWorkReader(exec, config);
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const task = listed.value[1]!;
        expect([task.url, task.parent]).toEqual([null, { id: "demo-a", url: null }]);
        expect(await readOne(work, task)).toEqual({ ok: true, value: { ...task, childCount: 0 } });
    });
    it("sets a null url and a null parent for a task without a parent", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const task = listed.value[0]!;
        exec.mockResolvedValueOnce({ ok: true, stdout: "[]" });
        expect(await readOne(work, task)).toEqual({
            ok: true,
            value: { ...task, url: null, parent: null, children: [], childCount: 0 },
        });
    });
    it("leaves the child count unread in the listing", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value.map((task) => task.childCount)).toEqual([null, null]);
    });
    it("counts closed children through a listing of the task's children of every status", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const open = listing.filter((entry) => entry.parent === "demo-a");
        exec.mockResolvedValueOnce({
            ok: true,
            stdout: JSON.stringify([...open, ...closedChildren]),
        });
        const result = await readOne(work, listed.value[0]!);
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([
            ["demo-c", "demo-d"],
            4,
        ]);
        expect(exec.mock.calls[3]).toEqual([
            [
                "-C",
                config.directory,
                "list",
                "--json",
                "--limit",
                "0",
                "--all",
                "--parent",
                "demo-a",
            ],
        ]);
    });
    it("reads a child reopened since the listing as open", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const [first, ...rest] = closedChildren;
        exec.mockResolvedValueOnce({
            ok: true,
            stdout: JSON.stringify([{ ...first, status: "open" }, ...rest]),
        });
        const result = await readOne(work, listed.value[1]!);
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([
            [first!.id],
            closedChildren.length,
        ]);
    });
    it("counts no children for a task that was never a parent", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockResolvedValueOnce({ ok: true, stdout: "[]" });
        const result = await readOne(work, listed.value[1]!);
        expect(result.ok && result.value.childCount).toBe(0);
    });
    it("names bd list when the children listing fails", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockResolvedValueOnce({ ok: false, error: "bd failed" });
        expect(await readOne(work, listed.value[0]!)).toEqual({
            ok: false,
            error: "bd list --parent demo-a --all --json: bd failed",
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
            .mockResolvedValueOnce({ ok: true, stdout: "[]" });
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
