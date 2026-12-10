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

## 2. Stage 3E — Persistent Knowledge Caching *(Pending)*
- IndexedDB-based knowledge caching for Wikipedia summaries, Wikidata entities/enrichments, and resolved bundles.
- Cache expiration (TTL) and schema versioning.
- Offline access to previously retrieved knowledge.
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
