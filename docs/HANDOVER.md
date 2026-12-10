# Wonder — Developer Handover Guide

## 1. Repository & Git Status
- **Branch**: `main`
- **Latest commit**: `57d8d88` (`feat: unify dynamic exploration and fix spoiler leaks`)
- **Working tree status**: **Uncommitted changes present** — two stages are stacked, **nothing has been committed or pushed**:
  1. **Independent Audit Batch 2** (knowledge accuracy & stabilization).
  2. **Independent Browser QA Corrections** (this stage; builds on Batch 2 and does not revert it).
- **Browser QA Corrections — new files**: `src/services/knowledge/perspectiveResolver.ts`, `relationshipGrouping.ts`, `topicLookup.ts`, `src/components/TopicLookupRecovery.tsx`, `src/components/graph/graphViewContext.ts`, `src/utils/edgeRouting.ts`, `src/utils/zoomLabelPolicy.ts`, `src/utils/graphAccessibility.ts`, `tests/browserQaCorrections.test.ts`.
- **Browser QA Corrections — modified files**: `ExplorePage.tsx`, `KnowledgeGraphCanvas.tsx`, `TopicGraphEdge.tsx`, `TopicGraphNode.tsx`, `TopicInfoPanel.tsx`, `SearchSuggestions.tsx`, `data/graphs.ts`, `data/lorePacks/onePiecePack.ts`, `exploreEngine.ts`, `graphFilters.ts`, `graphIdentity.ts`, `knowledgeMerger.ts`, `lorePackValidator.ts`, `spoilerPolicy.ts`, `universeResolver.ts`, `types/graph.ts`, `types/knowledge.ts`, `types/lorePack.ts`, plus these docs.
- **Untracked tooling file**: `.claude/launch.json` (dev-server entry used only to run the browser verification pane). Safe to delete; it is not part of the product.
- **Latest completed stage**: **Independent Browser QA Corrections** (implemented, awaiting owner review).
- **Immediate next task**: owner review → commit decision → independent re-test (see [PENDING_TASKS.md](PENDING_TASKS.md)), then **Stage 3E** per [ROADMAP.md](ROADMAP.md).

---

## 2. Recommended Documentation Reading Order
1. [CLAUDE.md](../CLAUDE.md) — Permanent constraints, architecture rules, and commands
2. [PENDING_TASKS.md](PENDING_TASKS.md) — Status of the QA corrections, behaviour changes, remaining limitations
3. [ROADMAP.md](ROADMAP.md) — Remaining development stages in priority order
4. [ARCHITECTURE.md](ARCHITECTURE.md) — Current technical implementation details
5. [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) — Product design & scope boundaries
6. [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md) — Completed stages and audit history

---

## 3. Local Setup & Commands
- **Required runtime**: Node.js `v26.x` (developed/tested with `v26.15.0`; uses native TypeScript stripping for `node --test`).
- **Environment variables**: None required. Zero API keys, zero backend, zero paid services.
- **Install**: `npm install`
- **Dev server**: `npm run dev` (default `http://localhost:5173`)
- **Build**: `npm run build` (`tsc -b && vite build`)
- **Lint**: `npm run lint` (`oxlint`)
- **All unit/component regression tests** (8 files):
  ```powershell
  node --test tests/*.test.ts
  ```
  Note: `tests/*.test.ts` are executed by Node's type-stripping and are **not** type-checked by `tsc -b`.

---

## 4. Latest Recorded Verification Results (Browser QA Corrections)
Executed after the final code edit unless noted.
- **Type-check**: `npx tsc -b` — clean.
- **Regression tests**: `node --test tests/*.test.ts` — **77 tests, 77 pass, 0 fail** (39 pre-existing + 38 new in `tests/browserQaCorrections.test.ts`). No pre-existing test needed changing.
- **Lint**: `npm run lint` — 0 warnings, 0 errors.
- **Build**: `npm run build` — passed (only the existing chunk-size and `react-compiler-runtime` directive warnings).
- **Live-browser verification** (built-in browser pane against the dev server, live Wikipedia/Wikidata): all 10 requested scenarios were exercised; results and caveats are recorded in the QA report. Highlights: One Piece Real-World = 2 of 16 nodes (One Piece, Eiichiro Oda); In-Universe = 15 of 16; Cautious shows 3 usable entry points and zero unreviewed titles in text or `aria-label`s; live creator edge shows "supported by 2 claims"; AI expanded to 27 nodes; semantic-zoom thresholds and hysteresis observed at 35%/50%/60%/87%/105%; simulated-offline lookup shows Retry and recovers.
- **Not run**: a physical-device touch test, a real network outage, and a rate-limited/5xx live failure (unit-tested only).

---

## 5. Non-Reversible Decisions & Known Issues
- **Zero-cost constraint**: Do not introduce paid APIs, LLMs, or backend servers without explicit owner approval.
- **Do not infer truth/canon from heuristics**: Never merge entities by name alone, never infer `adaptation-specific` from `P144`, never flag prose descriptions as conflicts via word-overlap/year heuristics, and never treat *unknown* as *safe* or as *real-world* for convenience.
- **Grouping is a display layer.** `groupEquivalentRelationships` never mutates stored edges; original claims (property IDs, statement IDs, qualifiers, references, continuity, spoiler status) are always retained in `groupedEdges`.
- **`reviewed-safe` requires a human review note** (`scopeNote`, ≥ 20 chars, enforced by `lorePackValidator`). Do not add it to make a demo look better.
- **Backward compatibility**: Preserve URL query formats (`?topic=...`, `?q=...&mode=...`), the `rh.spoilerPolicy` localStorage key, and `CURATED_TO_WIKIDATA_ALIAS` compatibility.
- **Known issues**: See [PENDING_TASKS.md](PENDING_TASKS.md) — chiefly residual edge crossings in crowded layouts, noisy live search suggestions, and the intentionally small reviewed-safe set.

---

## 6. Recommended First Actions for Claude Code
1. Run `git status` / `git diff` and review both uncommitted stages; commit only if the owner asks (suggest two commits: Batch 2, then Browser QA Corrections).
2. Run `node --test tests/*.test.ts`, `npm run build`, `npm run lint` to confirm the baseline on your machine.
3. Do **not** start Stage 3E / 3F until the owner has accepted or requested changes to the QA corrections.
