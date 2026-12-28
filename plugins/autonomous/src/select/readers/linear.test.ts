import { describe, expect, it, vi } from "vitest";
import type { Exec } from "../../exec.ts";
import listing from "./fixtures/linear-query.json";
import subtask from "./fixtures/linear-view-subtask.json";
import detail from "./fixtures/linear-view.json";
import { linearWorkReader } from "./linear.ts";
import { workTask } from "../test-fixtures.ts";
import type { WorkReader, WorkTask } from "../types.ts";

async function readOne(work: WorkReader, task: WorkTask) {
    const read = await work.details([task]);
    return read.ok ? { ...read, value: read.value[0]! } : read;
}

function reader() {
    const exec = vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(listing) })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(detail) });
    return { exec, work: linearWorkReader(exec, { enabled: true }) };
}

function readerWith(queryOutput: unknown, viewOutput: unknown = detail) {
    const exec = vi
        .fn<Exec>()
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(queryOutput) })
        .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(viewOutput) });
    return linearWorkReader(exec, { enabled: true });
}

function withRelations(count: number, index = 0) {
    const related = { type: "related", issue: { identifier: "DEMO-500" } };
    const inverseRelations = Array.from({ length: count }, () => related);
    return listing.map((node, at) => (at === index ? { ...node, inverseRelations } : node));
}

function withChildren(count: number) {
    const filler = Array.from({ length: count - detail.children.length }, (_, index) => ({
        ...detail.children[1],
        identifier: `DEMO-${1000 + index}`,
    }));
    return { ...detail, children: [...detail.children, ...filler] };
}

async function detailOf(view: { identifier: string; [field: string]: unknown }) {
    const work = readerWith(listing, view);
    const listed = await work.list();
    if (!listed.ok) throw new Error(listed.error);
    return readOne(
        work,
        listed.value.find((task) => task.id === view.identifier)!,
    );
}

function numbered(count: number) {
    return Array.from({ length: count }, (_, index) => workTask("linear", `DEMO-${index + 1}`));
}

function viewOf(identifier: string) {
    return { ...detail, identifier, description: `Description of ${identifier}` };
}

// Answers each call with the issues it names, as issue view does: an object for one issue and an
// array for several.
function viewer(arrange = (views: ReturnType<typeof viewOf>[]) => views) {
    return vi.fn<Exec>(async (args) => {
        const views = args.slice(2, -2).map(viewOf);
        const printed = views.length === 1 ? views[0] : arrange(views);
        return Promise.resolve({ ok: true, stdout: JSON.stringify(printed) });
    });
}

async function descriptionsOf(exec: Exec, tasks: WorkTask[]) {
    const read = await linearWorkReader(exec, { enabled: true }).details(tasks);
    if (!read.ok) throw new Error(read.error);
    return read.value.map(({ id, description }) => [id, description]);
}

const described = (tasks: WorkTask[]) => tasks.map(({ id }) => [id, `Description of ${id}`]);

const batchSizes = (exec: ReturnType<typeof viewer>) =>
    exec.mock.calls.map(([args]) => args.slice(2, -2).length);

describe("linearWorkReader", () => {
    it("reads the open blocker and its inverse with tracker priority", async () => {
        const { exec, work } = reader();
        const result = await work.list();
        expect(
            result.ok &&
                result.value.map(({ id, blocks, priority, children }) => ({
                    id,
                    blocks,
                    priority,
                    children,
                })),
        ).toEqual([
            { id: "DEMO-108", blocks: ["DEMO-111"], priority: "High", children: null },
            { id: "DEMO-111", blocks: [], priority: "High", children: null },
            { id: "DEMO-82", blocks: [], priority: null, children: null },
        ]);
        expect(exec.mock.calls[0]).toEqual([
            ["issue", "query", "--all-teams", "--limit", "all", "--json"],
        ]);
    });

    it("ignores a completed blocker", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value[1]?.blockedBy).toEqual(["DEMO-108"]);
    });

    it("reads description and open children using query state types", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const result = await readOne(work, listed.value[2]!);
        expect(result.ok && result.value.children).toEqual(["DEMO-108", "DEMO-999"]);
        expect(result.ok && result.value.description).toBe(detail.description);
        expect(exec.mock.calls[1]).toEqual([
            ["issue", "view", "DEMO-82", "--no-comments", "--json"],
        ]);
    });

    it("counts the children in all beside the open ones", async () => {
        const result = await detailOf(detail);
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([
            ["DEMO-108", "DEMO-999"],
            4,
        ]);
    });

    it("counts three completed sub-issues as three children and no open child", async () => {
        const done = { ...listing[3]!, identifier: "DEMO-202" };
        const query = [...listing, done];
        const children = ["DEMO-200", "DEMO-201", "DEMO-202"].map((identifier) => ({
            identifier,
            title: "Synthetic child",
            state: { name: "Done", color: "#000000" },
        }));
        const work = readerWith(
            query.map((node) =>
                node.identifier === "DEMO-201"
                    ? { ...node, state: { ...node.state, name: "Done", type: "completed" } }
                    : node,
            ),
            { ...detail, children },
        );
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const result = await readOne(
            work,
            listed.value.find((task) => task.id === "DEMO-82")!,
        );
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([[], 3]);
    });

    it("reads a child whose state name changed since the listing as open", async () => {
        const reopened = detail.children.map((child) =>
            child.identifier === "DEMO-200"
                ? { ...child, state: { ...child.state, name: "Backlog" } }
                : child,
        );
        const result = await detailOf({ ...detail, children: reopened });
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([
            ["DEMO-108", "DEMO-200", "DEMO-999"],
            4,
        ]);
    });

    it("counts no children for an issue without sub-issues", async () => {
        const result = await detailOf({ ...detail, children: [] });
        expect(result.ok && [result.value.children, result.value.childCount]).toEqual([[], 0]);
    });

    it("leaves the child count unread in the listing", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value.map((task) => task.childCount)).toEqual([
            null,
            null,
            null,
        ]);
    });

    it("reads the project name from the issue view, and none from the listing", async () => {
        const { work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        expect(listed.value.map(({ project, repository }) => [project, repository])).toEqual([
            [null, null],
            [null, null],
            [null, null],
        ]);
        const result = await readOne(work, listed.value[2]!);
        expect(result.ok && result.value.project).toBe("Dotfiles");
        expect(result.ok && result.value.repository).toBeNull();
    });

    it.each([
        ["absent", undefined],
        ["null", null],
    ])("reads a null project when the view's project is %s", async (_label, project) => {
        const { project: _recorded, ...withoutProject } = detail;
        const result = await detailOf(
            project === undefined ? withoutProject : { ...withoutProject, project },
        );
        expect(result.ok && result.value.project).toBeNull();
    });

    it("fails naming the path when the project is not an object", async () => {
        expect(await detailOf({ ...detail, project: "Dotfiles" })).toEqual({
            ok: false,
            error: "linear issue view: output does not match the expected shape: $.project must be an object",
        });
    });

    it("fails naming the path when the project has no string name", async () => {
        expect(await detailOf({ ...detail, project: { name: 7 } })).toEqual({
            ok: false,
            error: "linear issue view: output does not match the expected shape: $.project.name must be a string",
        });
    });

    it("reads the url and the parent of a subtask, the parent having no url of its own", async () => {
        const result = await detailOf(subtask);
        expect(result.ok && [result.value.url, result.value.parent]).toEqual([
            "https://linear.app/example/issue/DEMO-108",
            { id: "DEMO-82", url: null },
        ]);
    });

    it("takes the parent's url when the CLI returns one", async () => {
        const parent = { ...subtask.parent, url: "https://linear.app/example/issue/DEMO-82" };
        const result = await detailOf({ ...subtask, parent });
        expect(result.ok && result.value.parent).toEqual({
            id: "DEMO-82",
            url: "https://linear.app/example/issue/DEMO-82",
        });
    });

    it("sets a null url and a null parent for a task with neither", async () => {
        const result = await detailOf(detail);
        expect(result.ok && [result.value.url, result.value.parent]).toEqual([null, null]);
    });

    it("reads a null parent when the view's parent is null", async () => {
        const result = await detailOf({ ...subtask, parent: null });
        expect(result.ok && result.value.parent).toBeNull();
    });

    it("fails naming the path when the parent has no identifier", async () => {
        expect(await detailOf({ ...subtask, parent: { title: "x" } })).toEqual({
            ok: false,
            error: "linear issue view: output does not match the expected shape: $.parent.identifier must be a string",
        });
    });

    it("leaves url and parent unset in the listing", async () => {
        const result = await reader().work.list();
        expect(result.ok && result.value.map((task) => [task.url, task.parent])).toEqual([
            [undefined, undefined],
            [undefined, undefined],
            [undefined, undefined],
        ]);
    });

    it("Linear issue labelled bug: an issue carrying bug is a bug task", async () => {
        const labelled = listing.map((node) =>
            node.identifier === "DEMO-108"
                ? { ...node, labels: [...node.labels, { name: "bug" }] }
                : node,
        );
        const result = await readerWith(labelled).list();
        expect(result.ok && result.value.map(({ id, bug }) => ({ id, bug }))).toEqual([
            { id: "DEMO-108", bug: true },
            { id: "DEMO-111", bug: false },
            { id: "DEMO-82", bug: false },
        ]);
    });

    it("reads an issue carrying Bug and not bug as no bug task", async () => {
        const variant = listing.map((node) =>
            node.identifier === "DEMO-108"
                ? { ...node, labels: [...node.labels, { name: "Bug" }] }
                : node,
        );
        const result = await readerWith(variant).list();
        expect(result.ok && result.value[0]?.bug).toBe(false);
    });

    it("keeps whether the issue is a bug through detail", async () => {
        const labelled = listing.map((node) =>
            node.identifier === "DEMO-82" ? { ...node, labels: [{ name: "bug" }] } : node,
        );
        const work = readerWith(labelled);
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        const result = await readOne(work, listed.value[2]!);
        expect(result.ok && result.value.bug).toBe(true);
    });

    it("names linear auth login for an unauthenticated CLI", async () => {
        const { exec, work } = reader();
        const listed = await work.list();
        if (!listed.ok) throw new Error(listed.error);
        exec.mockReset().mockResolvedValue({ ok: false, error: "No API key configured" });
        expect(await readOne(work, listed.value[0]!)).toEqual({
            ok: false,
            error: "linear issue view: Linear CLI is not authenticated, run `linear auth login`",
        });
        expect(await work.list()).toEqual({
            ok: false,
            error: "linear issue query --all-teams: Linear CLI is not authenticated, run `linear auth login`",
        });
    });

    it("parses 99 inverse relations", async () => {
        const result = await readerWith(withRelations(99)).list();
        expect(result.ok && result.value[0]?.blockedBy).toEqual([]);
    });

    it("fails closed at 100 inverse relations, the most linear-cli returns", async () => {
        expect(await readerWith(withRelations(100)).list()).toEqual({
            ok: false,
            error:
                "linear issue query --all-teams: output does not match the expected shape: $[0].inverseRelations has 100 entries, " +
                "the most linear-cli returns; blockers may be missing",
        });
    });

    it("does not cap the relations of a completed issue, which selection never reads", async () => {
        const completed = listing.findIndex((node) => node.state.type === "completed");
        const result = await readerWith(withRelations(100, completed)).list();
        expect(result.ok && result.value.map(({ id }) => id)).toEqual([
            "DEMO-108",
            "DEMO-111",
            "DEMO-82",
        ]);
    });

    it("reads 250 children and more, since linear issue view returns every child", async () => {
        const result = await detailOf(withChildren(300));
        expect(result.ok && [result.value.children?.length, result.value.childCount]).toEqual([
            300 - 2,
            300,
        ]);
    });

    it("fails naming the path when the listing is the old { nodes } object", async () => {
        expect(await readerWith({ nodes: listing }).list()).toEqual({
            ok: false,
            error: "linear issue query --all-teams: output does not match the expected shape: $ must be an array",
        });
    });

    it("fails naming the path when the children are the old { nodes } object", async () => {
        expect(await detailOf({ ...detail, children: { nodes: detail.children } })).toEqual({
            ok: false,
            error: "linear issue view: output does not match the expected shape: $.children must be an array",
        });
    });

    it("views 86 issues in calls of 40, 40 and 6", async () => {
        const exec = viewer();
        const tasks = numbered(86);
        expect(await descriptionsOf(exec, tasks)).toEqual(described(tasks));
        expect(batchSizes(exec)).toEqual([40, 40, 6]);
        expect(exec.mock.calls[2]).toEqual([
            ["issue", "view", ...tasks.slice(80).map(({ id }) => id), "--no-comments", "--json"],
        ]);
    });

    it("reads the object that answers a batch of one, after a batch of 40", async () => {
        const exec = viewer();
        const tasks = numbered(41);
        expect(await descriptionsOf(exec, tasks)).toEqual(described(tasks));
        expect(batchSizes(exec)).toEqual([40, 1]);
    });

    it("matches each entry to its task by identifier, whatever the order", async () => {
        const tasks = numbered(3);
        const exec = viewer((views) => views.toReversed());
        expect(await descriptionsOf(exec, tasks)).toEqual(described(tasks));
    });

    it("fails naming the issue that has no entry in the answer", async () => {
        const exec = viewer((views) => views.filter((view) => view.identifier !== "DEMO-2"));
        const work = linearWorkReader(exec, { enabled: true });
        expect(await work.details(numbered(3))).toEqual({
            ok: false,
            error: "linear issue view: output does not match the expected shape: $ has no issue DEMO-2",
        });
    });

    it.each([
        [{ identifier: 2 }, "$[1].identifier must be a string"],
        [{ project: "Dotfiles" }, "$[1].project must be an object"],
    ])("fails on a malformed entry of an answer, naming its index: %j", async (field, error) => {
        const views = [viewOf("DEMO-1"), { ...viewOf("DEMO-2"), ...field }];
        const exec = vi.fn<Exec>().mockResolvedValue({ ok: true, stdout: JSON.stringify(views) });
        const work = linearWorkReader(exec, { enabled: true });
        expect(await work.details(numbered(2))).toEqual({
            ok: false,
            error: `linear issue view: output does not match the expected shape: ${error}`,
        });
    });

    it("ends the read at a failing batch, naming the command and the CLI's reason", async () => {
        const reason = "linear failed: Failed to fetch issue DEMO-50: Issue not found: DEMO-50";
        const answers = viewer();
        const exec = vi
            .fn<Exec>()
            .mockImplementationOnce(answers)
            .mockResolvedValueOnce({ ok: false, error: reason });
        const work = linearWorkReader(exec, { enabled: true });
        expect(await work.details(numbered(86))).toEqual({
            ok: false,
            error: `linear issue view: ${reason}`,
        });
        expect(exec).toHaveBeenCalledTimes(2);
    });
});
