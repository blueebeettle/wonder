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

---

## Stage 3E.1 — IndexedDB Foundation *(Uncommitted on `main`)*
- **Implemented**: `src/services/knowledge/knowledgeCache.ts` — a standalone native-IndexedDB cache in its own database (`wonder-knowledge-cache`). Typed `KnowledgeCacheRecord` (key, provider, data type, payload, schema version, created/expires/last-access timestamps); `initialize`, `read`, `write`, `delete`, `clear`; no operation rejects.
- **Failure handling**: unavailable/blocked/timed-out/failed opens, lost connections, and per-transaction failures (quota, abort) degrade to a safe in-memory fallback, reported through return values and `getStatus()`. A failed write stays readable from memory and returns to IndexedDB on the next healthy write.
- **Design for later stages**: injectable factory/clock (`createKnowledgeCache`), lazy shared `getKnowledgeCache()`, `buildKnowledgeCacheKey`, indexes on `provider`/`expiresAt`/`lastAccessedAt`, and a separate record `schemaVersion` (mismatches read as a miss). Expiry is recorded and `isKnowledgeCacheRecordExpired` exists, but **nothing expires or evicts yet**.
- **Untouched by design**: localStorage and all preferences; no provider, UI or dependency changes.
- **Tests**: `tests/knowledgeCache.test.ts` (31) with a deterministic in-memory IndexedDB double (`tests/helpers/fakeIndexedDb.ts`) that supports failure injection and rollback. Full suite 108/108; `tsc -b` and `npm run lint` clean. Not exercised in a real browser (out of scope for this stage).

---

## Stage 3E.2 — Cache Lifecycle *(Uncommitted on `main`)*
- **Expiration**: `lookup()` returns `fresh` / `stale` / `missing` (`now >= expiresAt` is stale). Stale records are preserved and keep being served for a future offline fallback; `read()` is unchanged. Incompatible or malformed records are rejected (record schema is now v2, adding `sizeBytes`) and left in place until overwritten.
- **Bounded storage**: configurable budgets (default 50 MiB persistent, 10 MiB in-memory fallback) measured with approximate payload sizes (`estimateKnowledgeCacheSize`). A single accounting record, updated in the same transaction as each write/delete, avoids scanning; eviction walks the `lastAccessedAt` index from the oldest record and stops once the budget is met (the record just written is never evicted). Records above the per-record limit (default 5 MiB, never above either budget) are rejected with `RECORD_TOO_LARGE`. The memory fallback evicts least-recently-used entries the same way.
- **Reliability**: every transaction has a bounded timeout, aborts safely, ignores late completion, and degrades to memory like a lost connection. Operations run through a queue so a hung transaction cannot interleave or block what follows. A failed `delete()`/`clear()` is remembered, hides the affected keys from reads, and is retried before the next operation; a memory entry evicted while shadowing an older persisted copy is treated the same way, so older records cannot resurrect.
- **Tests**: `tests/knowledgeCache.test.ts` grew from 31 to 57 tests (the 3E.1 tests kept; three assertions adjusted for the new `sizeBytes` field and accounting record). The fake IndexedDB gained cursors, sticky/hanging failure injection and scan counters. Eight deliberate regressions of the service were each caught. Only the cache tests and TypeScript checks were run, by instruction; full regression is planned for 3E.7. No provider, UI or dependency changes.

---

## Stage 3E.3 & 3E.4 — Persistent Provider Integration *(Uncommitted on `main`)*
- **Flow**: the Wikipedia and Wikidata providers now read fresh memory → fresh `knowledgeCache` record → live API. Only validated successful responses are cached; failed, aborted, malformed, not-found and incomplete responses are never written and never replace a good record. Transient failures (offline, timeout, 429, 5xx) are answered from a stale persisted record; not-found, malformed and 4xx responses are not masked. A record promoted into memory keeps its original expiry. Reads are bounded (500 ms; a slow cache is bypassed for 30 s), writes are fire-and-forget, and any cache failure reads as a miss, so ordinary online retrieval never depends on storage. An older in-process request cannot overwrite a newer one's result.
- **Wikipedia** (`wikipediaProvider.ts`): search results 24 h; topic summaries 7 d, stored as the parsed `KnowledgeTopic` (canonical title/id, `wikidataId`, revision id, page and thumbnail licences, classification, original `retrievedAt`) under the requested and canonical keys. Keys carry language, payload format and parameters (e.g. `wikipedia:search-results:en:v1:limit=5:<query>`). Summary keys now normalise only the first letter (previously fully lower-cased) so `ATM`/`Atm` cannot share a week-long record. A summary whose thumbnail licence check could not complete is returned as before but kept only briefly in memory, never persisted.
- **Wikidata** (`wikidataProvider.ts`): parsed entities (`getEntity`), per-entity raw entities (`getEntitiesLightBatch`, keyed by normalised `props`) and per-entity labels (`getLabelsBatch`), all 7 d. Batches fetch only missing/expired ids, still in 50-id chunks through the two-request limiter, and stop trying the network after one transient failure. Relationships, classification and universe data are derived, so they are **not** persisted (`wikidataEnrichment` stays memory-only). Request de-duplication and cancellation behave as before.
- **Shared code**: `providerCache.ts` (cache layer with bounded reads/non-blocking writes/ordering guard, expiring memory cache, key builder, transient-error test). Providers take optional `{ cache, now }` constructor options; the exported singletons use the shared app cache. `wikipediaProvider.ts` now imports `./KnowledgeProvider.ts` so Node can load it.
- **Tests**: `tests/wikipediaCache.test.ts` (40) and `tests/wikidataCache.test.ts` (38) with a shared `tests/helpers/providerHarness.ts` cover reuse across provider instances, expiry boundaries, stale fallback, de-duplication, partial batch hits, cancellation, failed-response exclusion, storage failures and metadata preservation. Twenty-one deliberate regressions were each caught. Run: cache + provider tests + seven existing suites that exercise the providers (205/205), `tsc -b` and a test-file type-check clean, `oxlint` clean on the changed files. The full suite, build and browser verification are deferred to 3E.7. No UI or dependency changes.

## Stage 3E.5 & 3E.6 — Offline Recovery and Cache Management *(Uncommitted on `main`)*
- **Knowledge delivery** (`knowledgeFreshness.ts`, `types/knowledge.ts`): each topic, entity and enrichment result carries an optional `delivery { origin: live | cache | stale-cache, retrievedAt }`. It describes one hand-over and is never persisted; cache hits keep the *original* retrieval date, so a saved copy is never presented as freshly retrieved. Search-suggestion arrays carried no delivery at this point (changed in 3E.7: expired saved suggestions are now tagged). `WikidataEnrichmentResult.partial` now comes with `incompleteReasons` (`relationships`, `relationship-labels`, `classification`, `universe`).
- **What the interface says**: live data and fresh saved copies say nothing; a saved copy older than 24 h gets a quiet "Saved copy · retrieved <date>" line in Source & Attribution; an expired copy served after a failed request gets an explicit amber note with its date and the source that could not be reached; a partial Wikidata result says what is missing and that the list may be incomplete. The Explore notice bar uses one pure function (`describeKnowledgeNotice`) and offers Retry when retrying could help.
- **Offline recovery**: the providers no longer short-circuit on `navigator.onLine` (a request is always attempted; real failures are reported as they happen). Saved topics, entities, labels and type data keep working through failures, with stale records served and flagged. Partial Wikidata batches are tolerated and reported (`getLabelsBatchDetailed`, `getEntitiesLightBatchDetailed`, `extractRelationshipsDetailed`); an enrichment is memoized only when complete and built from a non-expired entity. Expanding a node from a partial result is never reported as "no further connections" (it stays retryable, or notes that more may exist). The recovery screen is reused for uncached topics (heading "Wikipedia can’t be reached", a note that no saved copy was available, Retry, query preserved — including for `wiki:` links). No service worker and no claim of full offline support.
- **Knowledge Storage** (Profile page; `knowledgeStorage.ts`, `KnowledgeStorageSection.tsx`): real figures from the cache's accounting record (one record read, no scans; the record itself is excluded from the item count), the enforced limit, and the storage mode (saved on this device / memory only, with the reason). **Clear knowledge cache** asks for confirmation, then invalidates provider memory caches, the enrichment and type-hierarchy caches and in-flight writes before clearing the persistent store, and leaves localStorage preferences, spoiler settings and exploration history alone.
- **Failed clears**: before a clear is attempted a durable marker (`wonder.knowledgeCache.clearPending`, the only localStorage key the cache writes, set only for the shared app cache) is stored, so a failed or interrupted clear can no longer resurrect old records after a reload; the marker is removed once the clear is applied. The outcome is `cleared`, `hidden` (hidden and kept hidden across reloads, storage not yet cleared) or `failed` (could not be remembered — old records may return); the UI never says "cleared" for the last two. `KnowledgeCache.clear()` now resolves `true` only when the clear was applied.
- **Tests**: `tests/knowledgeDelivery.test.ts` (17) and `tests/knowledgeStorage.test.ts` (17), plus updated cache/provider tests. Nineteen of twenty deliberate regressions were caught by the automated tests; the twentieth (the confirmation step in the stateful container) was checked in the browser. All 13 Node test files pass (246/246), `tsc -b` and a test-file type-check are clean, `oxlint` is clean on the changed files. A short browser smoke test of the Profile section (real stats matched IndexedDB exactly; confirm/cancel; clear emptied IndexedDB, preserved localStorage and re-fetched from the network) passed. Full build, full lint and comprehensive browser verification are deferred to 3E.7. No new dependencies; nothing committed.

## Stage 3E.7 — Caching Milestone QA *(Uncommitted on `main`)*
Closes Stage 3E. Five targeted corrections, a real-browser verification against actual IndexedDB, final regression checks and documentation. No new dependencies, no UI redesign, no service worker, no background refresh.

**Corrections**
1. **Enrichment memo expiry.** The in-memory enrichment memo (`wikidataEnrichment.ts`) previously lived until the app was reloaded or the cache was cleared, so it could outlive the 7-day freshness of the knowledge it was built from. A small `FreshnessTrace` (`knowledgeFreshness.ts`) now travels through the entity read, the relationship-label batch, the type-hierarchy batches and the universe lookup; each records the earliest expiry it relied on (memory hits via `ExpiringMemoryCache.getWithExpiry`, saved records, live fetches). The memo entry stores `freshUntil` = the earliest of those and is dropped once it passes. The type-hierarchy memo in `classificationEngine.ts` got the same bound.
2. **Expired-saved suggestions are announced.** `KnowledgeSearchResult.delivery` (present only for stale serves) is set when search suggestions come from an expired saved record after a transient failure; `SearchSuggestions.tsx` shows one amber note ("Showing a saved copy retrieved <date>. Wikipedia could not be reached to check for updates."). The tagged copy is never put in memory, so recovery is immediate; live and fresh results carry no tag.
3. **Stale labels and type data reach the enrichment's delivery.** Previously only the entity's age was reported, so an enrichment whose labels or type hierarchy came from expired records still looked fresh. `stale-cache` is now reported when any part was served expired, dated by the oldest expired part, and such a result is not memoized.
4. **Cancelled Wikidata callers start nothing.** `getEntity`, `getLabelsBatch(Detailed)` and `getEntitiesLightBatch(Detailed)` now throw `ABORTED` before any cache read or request when the caller's signal is already aborted, and batches stop between chunks.
5. **Wikipedia search de-duplication.** Identical searches (same trimmed, case-insensitive query and limit) share one request. Each caller still cancels independently: a caller that aborts is rejected with `ABORTED` on its own; the shared request is cancelled only when its last waiter has gone, and a cancelled request is never saved. A clear while a search is in flight neither joins nor saves it.

**Tests** — new `tests/cachingMilestone.test.ts` (17): shared requests and independent/last-caller/already-cancelled cancellation, differing queries/limits, shared failure then retry, clear during a search, stale-tag contract and the suggestions note (SSR), cancelled Wikidata callers (no cache read, no request), memo expiry (including labels reused from memory and the 7-day bound), expired labels / type data → `stale-cache` and not memoized, and the info-panel note. Four existing stale-search tests were updated for the tag, and the old "an older search never overwrites a newer one" test was replaced by the shared-request test (its premise — two concurrent identical requests — no longer exists). Eighteen deliberate regressions of the new code were all caught (two escaped at first; the tests were strengthened and rerun).

**Browser verification** (built-in browser, dev server, real IndexedDB, live Wikipedia/Wikidata; details and request counts are in the milestone report and `HANDOVER.md`). Failure scenarios were produced by overriding `fetch` inside a same-origin frame so the app starts with empty provider memory; **this simulates failed requests, it is not a genuine offline session.** Cache cleared → Alan Turing stored (35 records, ~275 KB) → same-session revisit 0 requests → full reload 1 request → both sources failing still opens the topic and expands cached relationships (0 requests) → uncached topics show the recovery screen and recover on Retry → expired summary / expired labels / missing labels give the expected notices and recover → One Piece perspective filters and spoiler policy identical from cache → Clear empties IndexedDB and a revisit costs the same as a cold load → `rh.*` preferences byte-identical → no console errors.

**Final checks** (after the last edit): `node --test tests/*.test.ts` 263/263 (14 files), `tsc -b` clean, test-file type-check clean, `npm run lint` clean, `npm run build` passed (existing chunk-size and `react-compiler-runtime` warnings only). No Stage 3E regression found.

**Findings recorded during the stage** — see `PENDING_TASKS.md`: the info panel's Structured Knowledge list ignored the spoiler policy (present at `10bde87`, unrelated to caching; fixed afterwards, see below); entities with no English label are never cached (left as a limitation).

## Follow-up to Stage 3E.7 — F1: spoiler policy in Structured Knowledge *(Uncommitted on `main`)*
Found during the 3E.7 browser check and fixed on request as its own change. Under Cautious, the graph and "Connected in Graph" redacted unreviewed characters, but the info panel's **Structured Knowledge** list (built from the Wikidata enrichment, not the graph) still named every relationship target and showed its property id.
- **Fix** (`spoilerPolicy.ts`, `TopicInfoPanel.tsx`): new pure `resolveStructuredRelationshipRedaction()` returns `{ hideTarget, hideRelation }` per relationship. When the target is in the graph it follows the graph's own hidden node/edge sets exactly as "Connected in Graph" does (target matched by node id or Wikidata id; the edge with the same label is preferred), so a Reveal carries over. A target that is not in the graph is an unreviewed enrichment-only entity, so the policy decides (hidden in Cautious, not in Balanced/Unrestricted; mythology never hides unreviewed content). Nothing is hidden outside a fictional context. Hidden rows show the existing wording ("Spoiler hidden", "Hidden relationship"), and the property id (`P674` would reveal the relationship type) is omitted.
- **Behaviour**: One Piece in Cautious now lists Eiichiro Oda (reviewed-safe) and 19 redacted rows instead of 20 names; Balanced and Unrestricted are unchanged. Revealing a node in "Connected in Graph" names it here too, with its relationship still "Hidden relationship" until that edge is revealed (same as the Connected list). Rows for targets outside the graph have no Reveal control.
- **Tests**: `tests/structuredKnowledgeSpoilers.test.ts` (11): the rule (policy matrix, reveal, outside-graph fallback, mythology, non-fictional, label-matched edge, Wikidata-id match) and the rendered panel (Cautious / Balanced / Unrestricted / non-fictional / revealed). Eleven deliberate regressions, including restoring the original rendering, were all caught (one escaped at first; the test was made discriminating).
- **Verification** (after the last edit): `node --test tests/*.test.ts` **274/274** (15 files), `tsc -b` and test-file type-check clean, `npm run lint` clean, `npm run build` passed. Real browser (One Piece): Cautious names none of the 7 redacted graph titles nor the 12 off-graph characters anywhere in the page text or `aria-label`/`title` attributes; Balanced and Unrestricted still list all 20; the Reveal case behaved as described; policy restored to `balanced`; no console errors.
