// Stage context stores only strings, so this key holds the JSON encoding of Teammates.
export const TEAMMATES_CONTEXT_KEY = "teammates";

export interface CatalogueRow {
    model: string;
    efforts: string[];
}

export interface ModelCatalogue {
    claude: CatalogueRow[];
    codex: CatalogueRow[];
}

export interface Teammates {
    codex: { offered: boolean; reason: string };
    catalogue: ModelCatalogue;
}
