// What the implementation stage's prerequisites decide about teammates (design D1 of the change
// offer-codex-teammates): whether Codex teammates are offered, why, and the model catalogue the
// prompt lists. The prerequisites write it as JSON under the context key `teammates`; the prompt
// parses it back.

export const TEAMMATES_CONTEXT_KEY = "teammates";

// One row of the model catalogue: a model a teammate harness accepts, and the efforts it supports.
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
