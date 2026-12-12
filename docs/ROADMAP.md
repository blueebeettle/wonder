# Wonder — Development Roadmap

All stages below are **pending** unless noted otherwise in [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md).

---

## 1. Independent Browser QA Corrections — **IMPLEMENTED (awaiting owner review, uncommitted)**
All six findings were corrected and covered by deterministic tests; see [PENDING_TASKS.md](PENDING_TASKS.md) for root causes, behaviour changes, and remaining limitations.
- ✅ Real-World / In-Universe perspective filtering is consistent across canvas, counts, `Connected in Graph`, and edge inspection (unknown never silently real-world).
- ✅ Equivalent creator claims are deduplicated at the source and grouped for display, with every original claim kept as evidence.
- ✅ Cautious mode has reviewed-safe entry points (`reviewed-safe` status, review note required) without weakening protection for unknown/sensitive items.
- ✅ No-result recovery distinguishes confirmed no-match / suggestions / disambiguation from temporary failures; `Edit search` is primary and Retry appears only for temporary failures.
- ✅ Node-aware edge routing and label placement (residual crossings remain in crowded layouts).
- ✅ Semantic zoom bands (<50% / 50–80% / >80%) with hysteresis; keyboard- and tap-accessible.
- **Next step for the owner**: review, decide on commits, and run the independent browser re-test.

---

## 2. Stage 3E — Persistent Knowledge Caching *(Complete — 3E.1 to 3E.7 done; uncommitted, awaiting owner review)*
- ✅ **3E.1 — IndexedDB foundation** (uncommitted): standalone `knowledgeCache.ts` — typed records, init/read/write/delete/clear, graceful failure handling, in-memory fallback. **Not yet used by any provider.**
- ✅ **3E.2 — Cache lifecycle** (uncommitted): fresh/stale/missing lookups (stale records preserved), incompatible schemas rejected, 50 MiB persistent / 10 MiB memory budgets with approximate sizes and LRU eviction (no full scans), oversized-record rejection, transaction timeouts, and delete/clear that cannot resurrect older records. **Still not used by any provider.**
- ✅ **3E.3–3E.4 — Persistent provider integration** (uncommitted): Wikipedia search results (24 h) and topic summaries (7 d), and Wikidata entities, raw entity batches and labels (7 d) now go memory → persistent cache → live API, with stale fallback on transient failures, partial batch hits, preserved batching/concurrency limits, de-duplication and cancellation, and no persistence of failed or derived data.
- ✅ **3E.5–3E.6 — Offline recovery and cache management** (uncommitted): knowledge is tagged live / saved / expired-saved, with quiet dated notes for older saved copies, explicit notes for expired ones and for partial Wikidata results; saved topics and relationships stay explorable when a source cannot be reached; uncached topics get a retryable recovery screen that keeps the query; `navigator.onLine` is no longer consulted. Profile → **Knowledge Storage** shows real size / limit / item count / storage mode and clears everything (provider memory, derived caches, persistent store, in-flight writes) with a confirmation, reporting `hidden` or `failed` rather than claiming success when the store cannot be cleared.
- ✅ **3E.7 — Caching milestone QA** (uncommitted): enrichment memo bounded by the freshness of what it was built from; expired saved suggestions announced; stale labels / type data reflected in enrichment delivery; cancelled Wikidata callers start nothing; Wikipedia search requests shared with independent cancellation. Verified in a real browser against actual IndexedDB (failures simulated, **not** a genuine offline session); full suite 274/274 (including the F1 spoiler-panel follow-up), `tsc -b`, lint and build clean.
- ⏳ **Not part of 3E (future, only on an explicit new stage)**: background refresh of expiring records; a service worker / fully offline application launch; cross-tab coordination; asking the browser for persistent storage; reconnect detection without a user action. See the caching limitations in [PENDING_TASKS.md](PENDING_TASKS.md).
- Delivered scope of 3E:
- IndexedDB-based knowledge caching for Wikipedia summaries, Wikidata entities/enrichments, and resolved bundles.
- Cache expiration (TTL) and schema versioning.
- Access to previously retrieved knowledge when a source cannot be reached (saved topics only; the app itself still needs to be loaded).
- Storage limits and bounded LRU/size eviction.
- Graceful network failure handling and cache management controls (clear/inspect cache).

---

## 3. Stage 3F.1 — Mobile Navigation and Responsive Shell *(Pending)*
- Mobile-first navigation patterns and touch-friendly controls.
- Responsive layouts, information panels, and compact mobile filter controls.

---

## 4. Stage 3F.2 — Journey View *(Pending)*
- Topic-first exploration alternative to the graph (default mobile exploration experience; optional on desktop).
- Related topic cards, exploration breadcrumbs, and back navigation.
- Shared state between Journey View and Graph View, preserving discovered topics when switching views.

---

## 5. Stage 3F.3 — Touch-Friendly Graph *(Pending)*
- Larger touch targets, single-tap selection, and explicit expansion controls.
- Collapsible bottom sheets, full-screen graph mode, and focus mode for immediate neighbours.
- Improved camera controls, semantic zoom refinements, and simplified touch navigation.

---

## 6. Stage 4.1 — Detailed Article Retrieval *(Pending)*
- Full structured article section retrieval from Wikipedia beyond lead summaries, respecting rate limits and attribution.

---

## 7. Stage 4.2 — Wonder Reader *(Pending)*
- Immersive in-app reading workspace with detailed articles, table of contents, source attribution, reading progress, and responsive layout.
- Preserve graph state when entering and leaving the reader.

---

## 8. Stage 4.3 — Connected Reading *(Pending)*
- Explore linked concepts directly from articles, view quick explanations, add related concepts to the graph, and navigate between related articles.

---

## 9. Stage 4.4 — Timelines and Structured Knowledge *(Pending)*
- Chronological timelines and richer structured fact views derived from verified Wikidata qualifiers/dates.

---

## 10. Stage 5 — Trails, Bookmarks and Personal Knowledge *(Pending)*
- Replace placeholder empty states in `TrailsPage.tsx` and `SavedPage.tsx` with functional local exploration trails, saved discoveries, and personal knowledge organization.

---

## 11. Stage 6 — Optional AI Enhancement *(Pending)*
- Must remain strictly optional; Wonder must function fully without AI.
- No exposed API keys, no mandatory paid services, and graceful fallback when free quotas are exhausted.

---

## 12. Stage 7 — Testing, Optimization and Deployment *(Pending)*
- Bundle code-splitting (addressing Vite >500 kB chunk warning), end-to-end test automation, performance optimization, and zero-cost static deployment.
