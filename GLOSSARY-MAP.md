# Glossary map

Each plugin keeps its own glossary, a bounded context with its own language.
The repository's own tooling has one more, at the root. A term is defined once,
in the glossary of the context it belongs to, and that context's README links
to it.

| Context            | Glossary                                                           | Covers                                                                                   |
| ------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `autonomous`       | [`plugins/autonomous/GLOSSARY.md`](plugins/autonomous/GLOSSARY.md) | The autonomous loop: stages, steps, selection, the label contract, the handoff, sessions |
| `stonks`           | [`plugins/stonks/GLOSSARY.md`](plugins/stonks/GLOSSARY.md)         | Swing-trading bookkeeping: IBKR as the source of truth, its mirrors and the watchlist    |
| Repository tooling | [`GLOSSARY.md`](GLOSSARY.md)                                       | The checks the repository runs on its own changes: the Secret scan and its exceptions    |

## Relationships

None today. The three contexts share no term and none reads another's
data; `datf-lab` is a staging area with no glossary of its own.
