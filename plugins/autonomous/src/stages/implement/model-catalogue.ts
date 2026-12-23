import { ADVICE_EFFORTS, ADVICE_MODELS } from "../../sessions/advice.ts";
import type { CatalogueRow } from "../teammates.ts";
import { isRecord, parseJson } from "./loose-json.ts";

// Claude Code's cache layout is undocumented and can change between versions.
export const CLAUDE_CATALOGUE_DIR = ".claude/cache/model-catalog";

function stringsOf(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string" && item !== "");
}

export function codexRowsFromModelsCache(
    text: string | undefined,
): { rows: CatalogueRow[] } | { error: string } {
    if (text === undefined) return { error: "models cache missing" };
    const cache = parseJson(text);
    if (!isRecord(cache)) return { error: "models cache unreadable" };
    const models = cache["models"];
    if (!Array.isArray(models)) return { error: "models cache has no model list" };

    const rows: CatalogueRow[] = [];
    for (const model of models as unknown[]) {
        if (!isRecord(model) || model["visibility"] !== "list") continue;
        const slug = model["slug"];
        if (typeof slug !== "string" || slug === "") continue;
        const levels = model["supported_reasoning_levels"];
        const efforts = Array.isArray(levels)
            ? levels.flatMap((level: unknown) => {
                  const effort = isRecord(level) ? level["effort"] : undefined;
                  return typeof effort === "string" && effort !== "" ? [effort] : [];
              })
            : [];
        if (efforts.length === 0) continue;
        rows.push({ model: slug, efforts });
    }
    if (rows.length === 0) return { error: "models cache lists no model" };
    return { rows };
}

function fallbackRows(): CatalogueRow[] {
    return ADVICE_MODELS.map((model) => ({ model, efforts: [...ADVICE_EFFORTS] }));
}

export function isCatalogueFile(name: string): boolean {
    return name.endsWith("-cc.json") && !name.startsWith("published-");
}

function catalogueModels(catalogue: Record<string, unknown>): unknown[] {
    const catalog = catalogue["catalog"];
    const config = isRecord(catalog) ? catalog["config"] : undefined;
    const models = isRecord(config) ? config["models"] : undefined;
    return Array.isArray(models) ? models : [];
}

// Claude teammates accept the family alias, so several model IDs can share one row.
function mainRow(model: unknown): CatalogueRow | undefined {
    if (!isRecord(model) || model["section"] !== "main") return undefined;
    const runtime = model["runtime"];
    if (!isRecord(runtime)) return undefined;
    const family = runtime["family"];
    const efforts = stringsOf(runtime["effort_levels"]);
    if (typeof family !== "string" || family === "" || efforts.length === 0) return undefined;
    return { model: family, efforts };
}

function mergeRow(rows: CatalogueRow[], row: CatalogueRow): void {
    const known = rows.find(({ model }) => model === row.model);
    if (known === undefined) {
        rows.push(row);
        return;
    }
    for (const effort of row.efforts) {
        if (!known.efforts.includes(effort)) known.efforts.push(effort);
    }
}

function rowsFromCatalogue(catalogue: Record<string, unknown>): CatalogueRow[] {
    const rows: CatalogueRow[] = [];
    for (const model of catalogueModels(catalogue)) {
        const row = mainRow(model);
        if (row !== undefined) mergeRow(rows, row);
    }
    return rows;
}

export function claudeRows(files: { name: string; text: string }[] | undefined): CatalogueRow[] {
    if (files === undefined) return fallbackRows();

    let newest: { fetchedAt: number; catalogue: Record<string, unknown> } | undefined;
    for (const file of files) {
        if (!isCatalogueFile(file.name)) continue;
        const catalogue = parseJson(file.text);
        if (!isRecord(catalogue)) continue;
        const fetchedAt = catalogue["fetchedAt"];
        if (typeof fetchedAt !== "number" || !Number.isFinite(fetchedAt)) continue;
        if (newest === undefined || fetchedAt > newest.fetchedAt) {
            newest = { fetchedAt, catalogue };
        }
    }
    if (newest === undefined) return fallbackRows();

    const rows = rowsFromCatalogue(newest.catalogue);
    return rows.length === 0 ? fallbackRows() : rows;
}
