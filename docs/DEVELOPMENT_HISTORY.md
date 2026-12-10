# Wonder — Development History

This log summarizes every completed stage up to **Independent Audit Batch 2**.
*Note: Historical browser/test results are marked as recorded at the time of each stage; Audit Batch 2 results reflect the most recent execution before this handover.*

---

## Stage 1 — Frontend Foundation *(Committed)*
- **Objective**: Build the dark-first "Quiet Exploration" UI shell, routes, local sample topics, and responsive layout with React, TypeScript, Vite, and Tailwind CSS.
- **Implemented**: `AppLayout.tsx`, `Sidebar.tsx`, `HomePage.tsx`, `ExplorePage.tsx` (placeholder canvas), `TrailsPage.tsx`, `SavedPage.tsx`, `ChallengesPage.tsx`, `ProfilePage.tsx`, `TopicCard.tsx`, `TopicVisual.tsx`, `topics.ts`.
- **Audit**: Followed by a functional QA audit confirming sidebar collapse, search submission, filters, Take Me Somewhere, and responsive behavior.

## Stage 2 — Interactive Knowledge Graph *(Committed)*
- **Objective**: Replace the placeholder Explore canvas with an interactive React Flow + ELK graph.
- **Implemented**: `KnowledgeGraphCanvas.tsx`, `TopicGraphNode.tsx`, `TopicGraphEdge.tsx`, `TopicInfoPanel.tsx`, `elkLayout.ts`, curated multi-level sample graphs in `graphs.ts` (`Black Holes`, `One Piece`), node selection, edge labels, and responsive panel/drawer layouts.
- **Refinements**: Fixed `nodesInitialized`-based initial `fitView` and safe-area layout spacing on desktop, tablet (`768px`), and mobile (`375px`).

## Stage 3A — Knowledge Engine Foundation & Wikipedia Integration *(Committed)*
- **Objective**: Transition Real World search and topic retrieval to live Wikimedia APIs at ₹0 cost.
- **Implemented**: `KnowledgeProvider.ts`, `wikipediaProvider.ts`, `SearchSuggestions.tsx` (debounced accessible suggestions, `AbortController`, keyboard navigation), disambiguation & missing-article handling, bounded in-memory caching, and Wikipedia attribution/license display.

## Stage 3B — Wikidata Integration & Relationship Engine *(Committed)*
- **Objective**: Add structured Wikidata retrieval, conservative classification, and deterministic relationship ranking.
- **Implemented**: `wikidataProvider.ts`, `wikidataEnrichment.ts`, `classificationEngine.ts`, `relationshipExtractor.ts`, per-image Wikimedia license verification, and `Structured Knowledge` display in `TopicInfoPanel.tsx`.

## Stage 3C & 3C.1 — Dynamic Graph Generation & Refinements *(Committed)*
- **Objective**: Connect Wikidata relationships to the interactive graph with multi-level expansion, lazy node details, and spatial stability.
- **Implemented**: `graphAdapter.ts`, `graphIdentity.ts`, `incrementalLayout.ts`, graph size limits (`8` initial, `5`/expansion, `30` soft warning, `60` hard max), edge inspection, parallel edge curves, boundary-aware edge geometry, separate `summarySource`/`entitySource` provenance, `TopicInfoPanel` per-topic scroll preservation, and `Fit to View` / `Reorganize Graph` / `Reset Exploration` controls.

## Stage 3D.1 — Fictional Knowledge Foundation *(Committed)*
- **Objective**: Enable live Fictional Worlds search, universe resolution, perspective filtering, and spoiler warning foundation.
- **Implemented**: `universeResolver.ts`, `FictionalEntityMetadata` & `FictionalUniverse` types, perspective separation (`all`, `in-universe`, `real-world`, `mythological`), myth vs. fiction distinction, and general spoiler banner.
- **Tests**: Added `tests/fictionalKnowledge.test.ts` and `tests/graphEngine.test.ts`.

## Stage 3D.2 — Modular Lore Knowledge Engine *(Committed)*
- **Objective**: Support structured, source-backed local lore packs alongside Wikimedia providers.
- **Implemented**: `lorePack.ts`, `lorePackValidator.ts`, `localLoreProvider.ts`, `knowledgeMerger.ts`, `onePiecePack.ts`, `greekMythologyPack.ts`, `docs/LORE_PACKS.md`.
- **Tests**: Added `tests/loreEngine.test.ts`.

## Stage 3D.3 — Fictional Exploration Experience & Rebranding *(Committed)*
- **Objective**: Rebrand Rabbit Hole → **Wonder**, add category filters, spoiler policies (`cautious`, `balanced`, `unrestricted`), and audit lore pack canonical mappings.
- **Implemented**: `BrandMark.tsx`, `graphFilters.ts`, `spoilerPolicy.ts`, `useLocalStorage.ts`, updated HTML/UI branding, and verified offline warm-load lore exploration.
- **Tests**: Added `tests/wonderRefinement.test.ts`.

## Independent Audit Batch 1 — Spoiler Protection *(Committed in `57d8d88`)*
- **Fixes**: Preserved `spoilerStatus` across `localLoreProvider.ts`, `knowledgeMerger.ts`, `graphAdapter.ts`, and `ExplorePage.tsx`; redacted `Connected in Graph` (`TopicInfoPanel.tsx`), search suggestion titles/thumbnails/aria-labels (`SearchSuggestions.tsx`), and central/root topics (`ExplorePage.tsx`).
- **Tests**: Added `tests/spoilerAudit.test.ts` (including SSR component-level checks via `vite` `ssrLoadModule`).

## Stage 3D.4 — Unified Dynamic Exploration Engine *(Committed in `57d8d88`)*
- **Objective**: Eliminate static-only curated graphs so curated topics, live search, and lore packs use one unified resolution and expansion engine.
- **Implemented**: `topicResolver.ts`, `exploreEngine.ts`, verified curated-to-Wikidata Q-ID aliases in `graphIdentity.ts` + `graphs.ts`, in-place enrichment merging without remounting `ExploreWorkspace`, universal node detail loading & expansion, `disambiguation`/`unresolved` node states, and concurrent expansion / `workspaceGenerationRef` stale-async guards.
- **Tests**: Added `tests/unifiedEngine.test.ts`.

---

## Independent Audit Batch 2 — Knowledge Accuracy & Stabilization *(Uncommitted on `main`)*
- **Verified & Corrected Canonical Mappings**:
  - Replaced mollusc Q-ID `Q106200319` with **`Q16682047`** (`One Piece universe`) in `universeResolver.ts` & `onePiecePack.ts`.
  - Replaced `Q474717` (`religious military order`) with **`Q673`** (`One Piece` franchise) and **`Q710324`** (`One Piece` anime) alongside **`Q28667972`** (`One Piece` manga).
  - Replaced `Q19786` (`Old Testament`) with **`Q81738`** (`Tolkien’s legendarium`) and **`Q79734`** (`Middle-earth`); replaced `Q21694923` with **`Q5410773`** (`Harry Potter universe`); removed invalid/unrelated `Q19822974`, `Q169846` (`Rubens Barrichello`), and `Q244293` (`Kogia`).
  - Kept `Nami` local-only (no verified Wikidata item) and documented physical `Mount Olympus` (`Q80344`) vs mythological `Olympus` (`Q70054479`).
- **Classification & Canon Status**: Mythological checks (`Q34726`, `P1080:Q34726`, `Q22989102`) now run before `FICTIONAL_ENTITY_QIDS` in `classificationEngine.ts`; physical `Q80344` stays `real-world`; `resolveCanonStatus()` no longer infers `adaptation-specific` from `P144` alone and returns `not-applicable` for real-world/mythology.
- **Curated Cleanup**: Removed arbitrary prototype cross-links in `topics.ts` (`Artificial Intelligence -> Black Holes`, etc.) and replaced misleading fallback node summaries in `graphs.ts`.
- **Conflict & Continuity Handling**: Removed heuristic prose conflict checks in `areDescriptionsConflicting()`; added context-aware `detectStructuredClaimConflicts()`; scoped `buildRelationshipEdgeId()` with optional `continuity`.
- **Root Topic Expansion**: Added `enrichmentCache` (`{ limit: 20 }`) in `wikidataEnrichment.ts` and enabled `Expand Connections` / `+` on central/root nodes in `ExplorePage.tsx`, `KnowledgeGraphCanvas.tsx`, and `TopicGraphNode.tsx`.
- **Responsive & Branding Cleanup**: Fixed tablet (`768px`) and mobile (`375px`) Explore overflow via `min-w-0 max-w-full overflow-x-hidden` in `ExplorePage.tsx`; updated `package.json` `name` to `"wonder"`.
- **Recorded Batch 2 Verification**:
  - `node --test` across all 7 test files (including new `tests/batch2Audit.test.ts`): **39/39 passing**.
  - `npm run build` (`tsc -b && vite build`) & `npm run lint` (`oxlint`): **passed** (0 errors/warnings).
  - Internal browser verification across 9 journeys (`1280x800`, `768x1024`, `375x812`): passed with 0 uncaught JS errors *(see [PENDING_TASKS.md](PENDING_TASKS.md) for the independent Cloud Browser QA items queued next)*.

---

## Independent Browser QA Corrections *(Uncommitted on `main`)*
- **Method**: each of the six independent-review findings was re-verified against the post-Batch-2 code and its root cause reproduced with the live Wikidata pipeline before any fix.
- **Perspective filtering**: `perspectiveResolver.ts` is now the single resolver for nodes and edges; edges without a property no longer match Real-World/In-Universe; curated One Piece nodes/edges are classified; the connected list and selected edge read the filtered view.
- **Duplicate relationships**: root cause was the same Wikidata statements merged under both the curated and Wikidata root ids (24 → 16 edges). Fixed with claim-key dedupe plus a display-only grouping layer (`relationshipGrouping.ts`) that keeps every original claim as evidence.
- **Cautious mode**: new `reviewed-safe` spoiler status (validator-enforced review note), applied to a deliberately narrow One Piece set; reviewed wording replaces unreviewed live text in Cautious; an edge is hidden when either endpoint is hidden; edge `aria-label`s no longer leak ids.
- **Search recovery**: `topicLookup.ts` + `TopicLookupRecovery.tsx` separate confirmed no-match, suggestions, disambiguation and four temporary-failure kinds; Edit search is primary except for temporary failures.
- **Edge routing & semantic zoom**: `edgeRouting.ts` (node-aware detours, least-intrusion fallback, label sliding) and `zoomLabelPolicy.ts` (three bands, hysteresis, keyboard/tap accessible).
- **Documentation fixes**: stale Q-ID example in LORE_PACKS, error codes, `/profile` and `/challenges` descriptions, localStorage keys, `graphAdapter.ts`, and bundle size in ARCHITECTURE.
- **Recorded verification**: `tsc -b` clean; `node --test tests/*.test.ts` **77/77** (39 pre-existing + 38 new, none of the 39 modified); `npm run lint` 0 warnings/errors; `npm run build` passed; ten live-browser scenarios exercised (see [HANDOVER.md](HANDOVER.md) and [PENDING_TASKS.md](PENDING_TASKS.md) for caveats).
- **Not done (by design)**: mobile Journey View/redesign, persistent caching, Wonder Reader, bookmarks/trails, AI.
