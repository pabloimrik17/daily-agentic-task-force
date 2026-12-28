import { describe, expect, it } from "vitest";

import { ADVICE_EFFORTS, ADVICE_MODELS } from "../../sessions/advice.ts";
import { claudeRows, codexRowsFromModelsCache } from "./model-catalogue.ts";

const FALLBACK = ADVICE_MODELS.map((model) => ({ model, efforts: [...ADVICE_EFFORTS] }));

function levels(...efforts: string[]): { effort: string; description: string }[] {
    return efforts.map((effort) => ({ effort, description: `${effort} thinking` }));
}

describe("codexRowsFromModelsCache", () => {
    it("lists the listed models in file order and skips the hidden ones", () => {
        const text = JSON.stringify({
            models: [
                {
                    slug: "model-b",
                    visibility: "list",
                    supported_reasoning_levels: levels("low", "high"),
                },
                {
                    slug: "model-hidden",
                    visibility: "hide",
                    supported_reasoning_levels: levels("low"),
                },
                {
                    slug: "model-a",
                    visibility: "list",
                    supported_reasoning_levels: levels("medium"),
                },
            ],
        });
        expect(codexRowsFromModelsCache(text)).toEqual({
            rows: [
                { model: "model-b", efforts: ["low", "high"] },
                { model: "model-a", efforts: ["medium"] },
            ],
        });
    });

    it("skips a model with no efforts", () => {
        const text = JSON.stringify({
            models: [
                { slug: "model-bare", visibility: "list", supported_reasoning_levels: [] },
                { slug: "model-absent", visibility: "list" },
                { slug: "model-ok", visibility: "list", supported_reasoning_levels: levels("low") },
            ],
        });
        expect(codexRowsFromModelsCache(text)).toEqual({
            rows: [{ model: "model-ok", efforts: ["low"] }],
        });
    });

    it("gives an error for a missing cache", () => {
        expect(codexRowsFromModelsCache(undefined)).toEqual({ error: "models cache missing" });
    });

    it("gives an error for invalid JSON and for a cache that is not an object", () => {
        expect(codexRowsFromModelsCache("{ nope")).toEqual({ error: "models cache unreadable" });
        expect(codexRowsFromModelsCache(JSON.stringify([]))).toEqual({
            error: "models cache unreadable",
        });
    });

    it("gives an error for a models field that is not an array", () => {
        expect(codexRowsFromModelsCache(JSON.stringify({ models: {} }))).toEqual({
            error: "models cache has no model list",
        });
    });

    it("gives an error when no listed model remains", () => {
        expect(codexRowsFromModelsCache(JSON.stringify({ models: [] }))).toEqual({
            error: "models cache lists no model",
        });
        const hiddenOnly = JSON.stringify({
            models: [
                { slug: "model-x", visibility: "hide", supported_reasoning_levels: levels("low") },
            ],
        });
        expect(codexRowsFromModelsCache(hiddenOnly)).toEqual({
            error: "models cache lists no model",
        });
    });
});

interface FakeModel {
    id: string;
    section: string;
    family?: string;
    efforts?: string[];
}

function catalogueFile(fetchedAt: unknown, models: FakeModel[]): string {
    return JSON.stringify({
        version: 1,
        fetchedAt,
        staleAt: 0,
        catalog: {
            config: {
                models: models.map((model) => ({
                    id: model.id,
                    section: model.section,
                    runtime: { family: model.family, effort_levels: model.efforts },
                })),
            },
        },
    });
}

function mainModel(id: string, family: string, ...efforts: string[]): FakeModel {
    return { id, section: "main", family, efforts };
}

describe("claudeRows", () => {
    it("reads the newest *-cc.json file", () => {
        const rows = claudeRows([
            { name: "aaa-cc.json", text: catalogueFile(100, [mainModel("m1", "old", "low")]) },
            {
                name: "bbb-cc.json",
                text: catalogueFile(300, [mainModel("m2", "new", "low", "high")]),
            },
            { name: "ccc-cc.json", text: catalogueFile(200, [mainModel("m3", "mid", "low")]) },
        ]);
        expect(rows).toEqual([{ model: "new", efforts: ["low", "high"] }]);
    });

    it("ignores badges and published files", () => {
        const newer = catalogueFile(900, [mainModel("x", "ignored", "low")]);
        const rows = claudeRows([
            { name: "aaa-cc.json", text: catalogueFile(100, [mainModel("m1", "kept", "low")]) },
            { name: "aaa-cc.badges.json", text: newer },
            { name: "published-cc.json", text: newer },
            { name: "notes.json", text: newer },
        ]);
        expect(rows).toEqual([{ model: "kept", efforts: ["low"] }]);
    });

    it("keeps the main models only, merged by family, skipping models with no efforts", () => {
        const rows = claudeRows([
            {
                name: "aaa-cc.json",
                text: catalogueFile(1, [
                    mainModel("m1", "alpha", "low", "medium"),
                    { id: "m2", section: "overflow", family: "beta", efforts: ["low"] },
                    mainModel("m3", "alpha", "medium", "high"),
                    mainModel("m4", "gamma"),
                    { id: "m5", section: "main", family: "delta" },
                    mainModel("m6", "epsilon", "max"),
                ]),
            },
        ]);
        expect(rows).toEqual([
            { model: "alpha", efforts: ["low", "medium", "high"] },
            { model: "epsilon", efforts: ["max"] },
        ]);
    });

    it("falls back when the folder is missing", () => {
        expect(claudeRows(undefined)).toEqual(FALLBACK);
    });

    it("falls back when no matching file exists", () => {
        expect(claudeRows([])).toEqual(FALLBACK);
        expect(claudeRows([{ name: "published-x.json", text: "{}" }])).toEqual(FALLBACK);
    });

    it("falls back on wrong JSON or shape", () => {
        const wrong = (text: string) => claudeRows([{ name: "a-cc.json", text }]);
        expect(wrong("{ nope")).toEqual(FALLBACK);
        expect(wrong(JSON.stringify({ fetchedAt: 1 }))).toEqual(FALLBACK);
        expect(
            wrong(JSON.stringify({ fetchedAt: 1, catalog: { config: { models: {} } } })),
        ).toEqual(FALLBACK);
        expect(wrong(catalogueFile("soon", [mainModel("m", "f", "low")]))).toEqual(FALLBACK);
    });

    it("falls back when no row remains", () => {
        const text = catalogueFile(1, [
            { id: "m", section: "overflow", family: "f", efforts: ["low"] },
        ]);
        expect(claudeRows([{ name: "a-cc.json", text }])).toEqual(FALLBACK);
    });
});
