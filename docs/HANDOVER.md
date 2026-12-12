# Wonder — Developer Handover Guide

## 1. Repository & Git Status
- **Branch**: `main`
- **Latest commit**: `10bde87` (`feat: audit batch 2 stabilization and independent browser QA corrections`), pushed to `origin/main`.
- **Working tree status**: **Uncommitted changes present** — Stage 3E (persistent knowledge caching, 3E.1–3E.7) is complete but **nothing from it has been committed or pushed**. Commits in this repository are authored by the owner (`blueebeettle`) with no AI co-author trailer.
- **Stage 3E — new files**: `src/services/knowledge/knowledgeCache.ts`, `providerCache.ts`, `knowledgeFreshness.ts`, `knowledgeStorage.ts`, `src/components/KnowledgeStorageSection.tsx`, `tests/knowledgeCache.test.ts`, `wikipediaCache.test.ts`, `wikidataCache.test.ts`, `knowledgeDelivery.test.ts`, `knowledgeStorage.test.ts`, `cachingMilestone.test.ts`, `structuredKnowledgeSpoilers.test.ts`, `tests/helpers/providerHarness.ts`, `tests/helpers/fakeIndexedDb.ts`.
- **Stage 3E — modified files**: `wikipediaProvider.ts`, `wikidataProvider.ts`, `wikidataEnrichment.ts`, `spoilerPolicy.ts`, `classificationEngine.ts`, `relationshipExtractor.ts`, `universeResolver.ts`, `topicLookup.ts`, `types/knowledge.ts`, `components/SearchSuggestions.tsx`, `TopicLookupRecovery.tsx`, `graph/TopicInfoPanel.tsx`, `pages/ExplorePage.tsx`, `pages/ProfilePage.tsx`, `CLAUDE.md` and these docs.
- **Untracked tooling directory**: `.claude/` (dev-server entry `launch.json` used only to run the browser verification pane). **Never commit it**; it is not part of the product.
- **Latest completed stage**: **Stage 3E.7 — Caching Milestone QA** (Stage 3E complete, uncommitted, awaiting owner review).
- **Immediate next task**: owner review → commit decision (see [PENDING_TASKS.md](PENDING_TASKS.md) for the caching limitations and findings), then **Stage 3F** per [ROADMAP.md](ROADMAP.md). Do not start a new stage unprompted.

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
- **All unit/component regression tests** (15 files, 274 tests):
  ```powershell
  node --test tests/*.test.ts
  ```
  Note: `tests/*.test.ts` are executed by Node's type-stripping and are **not** type-checked by `tsc -b`.

---

## 4. Latest Recorded Verification Results
### Stage 3E.7 — Caching Milestone QA
Automated checks were run after the final edit:
- `node --test tests/*.test.ts` — **274 tests, 274 pass, 0 fail** (246 baseline + 17 in `tests/cachingMilestone.test.ts` + 11 in `tests/structuredKnowledgeSpoilers.test.ts` for the F1 follow-up). `tsc -b`, the test-file type-check, `npm run lint` and `npm run build` were rerun after the F1 fix and are clean.
- `npx tsc -b` — clean; test files type-checked separately (they are not covered by `tsc -b`) — clean.
- `npm run lint` — clean. `npm run build` — passed (existing chunk-size and `react-compiler-runtime` warnings only).

Real-browser verification (built-in browser, dev server, **actual IndexedDB**, live Wikipedia/Wikidata). Failures were simulated by overriding `fetch` inside a same-origin frame (so the app starts with empty provider memory); **this is not a genuine offline session**. Measured requests (`fetch` only; thumbnails are `<img>` loads):

| Scenario | Requests |
|---|---|
| Cache cleared, then Alan Turing (cold) | 7 — 1 Wikipedia summary, 2 Wikipedia image-licence checks, 4 Wikidata. Stored: 35 records (1 summary, 1 entity, 29 labels, 4 raw claims), 281,118 B |
| Same-session revisit (memory warm) | 0 |
| Full page reload (IndexedDB only) | 1 Wikidata (an entity with no English label, never cached — limitation C8); Wikipedia 0 |
| Fresh load, Wikipedia + Wikidata failing | 0 Wikipedia; 1 failed Wikidata (same entity). Topic and relationships shown; partial notice |
| Expand a saved node while failing (Max Newman) | 0; 9 → 14 nodes |
| Expand an unsaved node while failing | 1 failed; node shows "Expansion failed — click to retry"; graph unchanged |
| Network restored, retry that expansion | 5 (2 Wikidata, 2 image checks, 1 summary); 9 → 14 nodes |
| Unsaved topic (Marie Curie) while failing | 1 failed summary; recovery screen with Retry, Edit search, curated topics, "No saved copy…" |
| Network restored, Retry | 5; topic loads, no notice |
| Summary expired 30 d, Wikipedia failing | 1 failed; amber note "saved copy retrieved 12 Nov 2026" with the real date; restored → 4 requests, record refreshed, note gone |
| Labels expired, entity fresh, Wikidata failing (3E.7 fix) | 1 failed; **stale note** (saved copy retrieved 22 Nov 2026) plus partial note; restored → 1 request, notes gone |
| Two label records deleted, Wikidata failing | 1 failed (only the 3 missing ids); the two relationships are omitted and the partial note says so; restored → both back |
| One Piece cold / from saved knowledge while failing | 6 / 0; All 9, Real-World 2, In-Universe 8, Mythological 1 — identical online and from cache |
| Spoiler policy cycle (Cautious / Unrestricted / Balanced) on saved One Piece | 0 requests; Cautious redacts 7 character nodes ("Spoiler hidden topic", no titles in node text or `aria-label`s); policy restored to `balanced` |
| Clear knowledge cache, then revisit in the same session | IndexedDB 115 → 0 records, no clear marker; revisit 7 requests = identical to a cold load (provider memory, enrichment memo and type cache were invalidated); IndexedDB back to 35 |
| `rh.*` localStorage (mode, history, sidebar, spoiler policy) | byte-identical to the start of the session after clear and all scenarios |
| Search: 3 concurrent identical searches | 1 request, identical results; one of two callers cancelling → other served by the single request; an already-cancelled caller → 0 requests |
| Search suggestions from an expired saved copy, Wikipedia failing | amber note with the saved date; suggestions still usable; gone once Wikipedia is reachable |
| Console | no errors, no unhandled rejections (only React Flow's existing attribution-hiding warning) |

**Not verified**: a genuine offline session or real outage, a rate-limited/5xx response from the live services, two real browser tabs, real storage eviction, a physical touch device. The one finding outside the stage (F1: Structured Knowledge ignored the spoiler policy) was fixed afterwards and verified in the browser on One Piece (Cautious names no redacted title anywhere on the page; Balanced and Unrestricted unchanged) — see [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md) and [PENDING_TASKS.md](PENDING_TASKS.md).

### Earlier record — Browser QA Corrections (committed as `10bde87`)
Executed after the final code edit of that stage.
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
1. Run `git status` / `git diff` and review the uncommitted Stage 3E work; commit only if the owner asks (author as the owner, no AI co-author trailer, never include `.claude/`).
2. Run `node --test tests/*.test.ts`, `npm run build`, `npm run lint` to confirm the baseline on your machine.
3. Do **not** start Stage 3F until the owner has accepted or requested changes to Stage 3E.
