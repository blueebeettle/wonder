# Wonder — Development Roadmap

Stages 1–2 and 3F.1–3F.3 below are implemented (see each heading for its commit state); every other stage is **pending**. Details are in [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md).

---

## 1. Independent Browser QA Corrections — **IMPLEMENTED (committed as `10bde87`)**
All six findings were corrected and covered by deterministic tests; see [PENDING_TASKS.md](PENDING_TASKS.md) for root causes, behaviour changes, and remaining limitations.
- ✅ Real-World / In-Universe perspective filtering is consistent across canvas, counts, `Connected in Graph`, and edge inspection (unknown never silently real-world).
- ✅ Equivalent creator claims are deduplicated at the source and grouped for display, with every original claim kept as evidence.
- ✅ Cautious mode has reviewed-safe entry points (`reviewed-safe` status, review note required) without weakening protection for unknown/sensitive items.
- ✅ No-result recovery distinguishes confirmed no-match / suggestions / disambiguation from temporary failures; `Edit search` is primary and Retry appears only for temporary failures.
- ✅ Node-aware edge routing and label placement (residual crossings remain in crowded layouts).
- ✅ Semantic zoom bands (<50% / 50–80% / >80%) with hysteresis; keyboard- and tap-accessible.
- **Still open for the owner**: the independent Cloud Browser re-test (see [PENDING_TASKS.md](PENDING_TASKS.md)).

---

## 2. Stage 3E — Persistent Knowledge Caching *(Complete — 3E.1 to 3E.7 done; committed as `d218b8a`)*
- ✅ **3E.1 — IndexedDB foundation** (committed): standalone `knowledgeCache.ts` — typed records, init/read/write/delete/clear, graceful failure handling, in-memory fallback. **Not yet used by any provider.**
- ✅ **3E.2 — Cache lifecycle** (committed): fresh/stale/missing lookups (stale records preserved), incompatible schemas rejected, 50 MiB persistent / 10 MiB memory budgets with approximate sizes and LRU eviction (no full scans), oversized-record rejection, transaction timeouts, and delete/clear that cannot resurrect older records. **Still not used by any provider.**
- ✅ **3E.3–3E.4 — Persistent provider integration** (committed): Wikipedia search results (24 h) and topic summaries (7 d), and Wikidata entities, raw entity batches and labels (7 d) now go memory → persistent cache → live API, with stale fallback on transient failures, partial batch hits, preserved batching/concurrency limits, de-duplication and cancellation, and no persistence of failed or derived data.
- ✅ **3E.5–3E.6 — Offline recovery and cache management** (committed): knowledge is tagged live / saved / expired-saved, with quiet dated notes for older saved copies, explicit notes for expired ones and for partial Wikidata results; saved topics and relationships stay explorable when a source cannot be reached; uncached topics get a retryable recovery screen that keeps the query; `navigator.onLine` is no longer consulted. Profile → **Knowledge Storage** shows real size / limit / item count / storage mode and clears everything (provider memory, derived caches, persistent store, in-flight writes) with a confirmation, reporting `hidden` or `failed` rather than claiming success when the store cannot be cleared.
- ✅ **3E.7 — Caching milestone QA** (committed): enrichment memo bounded by the freshness of what it was built from; expired saved suggestions announced; stale labels / type data reflected in enrichment delivery; cancelled Wikidata callers start nothing; Wikipedia search requests shared with independent cancellation. Verified in a real browser against actual IndexedDB (failures simulated, **not** a genuine offline session); full suite 274/274 (including the F1 spoiler-panel follow-up), `tsc -b`, lint and build clean.
- ⏳ **Not part of 3E (future, only on an explicit new stage)**: background refresh of expiring records; a service worker / fully offline application launch; cross-tab coordination; asking the browser for persistent storage; reconnect detection without a user action. See the caching limitations in [PENDING_TASKS.md](PENDING_TASKS.md).
- Delivered scope of 3E:
- IndexedDB-based knowledge caching for Wikipedia summaries, Wikidata entities/enrichments, and resolved bundles.
- Cache expiration (TTL) and schema versioning.
- Access to previously retrieved knowledge when a source cannot be reached (saved topics only; the app itself still needs to be loaded).
- Storage limits and bounded LRU/size eviction.
- Graceful network failure handling and cache management controls (clear/inspect cache).

---

## 3. Stage 3F.1 — Mobile Navigation and Responsive Shell *(Committed as `3cf52c1`)*
- ✅ Bottom navigation below 768 px (Home, Explore, My Trails, Saved, Profile) in the layout's own flex column, so it never covers content; Challenges stays in the menu drawer. The desktop sidebar and its collapse behaviour are unchanged.
- ✅ Safe-area handling (`viewport-fit=cover`, `env(safe-area-inset-*)`) and `100dvh` shell; 44×44 touch targets on the navigation, drawer, view switch, filter controls and Journey controls below 768 px; no horizontal overflow at 320 px.
- ✅ Compact mobile filter controls: a "Filters" disclosure holds the perspective, spoiler-policy and category groups below 768 px (always visible from 768 px).
- Not done (belongs to 3F.3): touch-specific graph redesign, bottom sheets, focus mode, full-screen graph. Tablets at 768 px and wider use the desktop density.

---

## 4. Stage 3F.2 — Journey View *(Committed as `3cf52c1`)*
- ✅ Topic-first exploration alternative to the graph: selected topic with classification, summary, licensed image, source attribution and freshness; related-topic cards (grouped per topic, with direction and every relationship label); loading / empty / partial / error / filtered states; Expand Connections with the existing limits.
- ✅ Session path: Back, breadcrumbs, Return to start, discovered-topic count. Selecting a card navigates inside the same workspace; visited topics are not auto-expanded and nothing discovered is lost by going back.
- ✅ Graph/Journey switch; Journey is the default below 768 px and Graph from 768 px; the explicit choice is remembered separately for each in `wonder.explorationView`.
- ✅ **Shared state, not a second engine**: one workspace owns nodes, edges, selection, expansion, filters, spoiler policy and reveals, lazy details and freshness; switching views keeps all of it (the graph canvas is parked, not unmounted, so positions and camera survive). See [ARCHITECTURE.md](ARCHITECTURE.md) §5.
- Not done: relationship-evidence inspection in Journey (the graph panel has it), persistence of the path across reloads (session only), a physical-touch test.

---

## 5. Stage 3F.3 & 3F.4 — Touch-Friendly Graph & Mobile Stabilization *(Implemented — uncommitted, physical-device QA failed)*
- ✅ Touch-friendly controls, collapsible mobile bottom sheet, Full-Screen Graph, Focus Mode, Journey evidence inspection, and tablet toolbar wrapping implemented.
- ❌ **Physical-device acceptance failed** on Android via Cloudflare Quick Tunnel (lag, route-switch reset, crowded UI, small default nodes, large toolbar, redundant mobile nav).

## 5B. Stage 3G.1 & 3G.2 — Exploration Continuity & Performance Recovery *(Committed as `d2f287b`)*
- ✅ **3G.1 Exploration continuity**: `ExplorationSessionContext` preserves root/selected topic, discovered nodes/edges, Journey trail, expanded topics, node positions, camera viewport, filters, spoiler reveals, and Focus Mode across all in-app routes while unmounting React Flow on unrelated routes.
- ✅ **3G.2 Performance recovery**: `React.memo` on nodes/edges, stabilized edge obstacle keys, parked-graph `setNodes`/`setEdges` skip, lighter node shadows/transitions, and dev-vs-prod benchmarking.

## 5C. Stage 3G.3 & 3G.4 — Mobile UX Simplification & Relationship Presentation *(Committed as `35775cf`)*
- ✅ Compact `48 px` mobile shell header (no tagline, quick Search, compact secondary menu replacing redundant drawer) and streamlined mobile Explore header (no duplicate title or curated-topic strip).
- ✅ Redesigned `JourneyView` (145-char summary preview + `Read full summary`, earlier connected topics, WCAG AA card contrast, single consolidated `Sources & evidence` disclosure per card).
- ✅ Deterministic `relationshipPresentation.ts` (forward/inverse templates, material qualifier preservation, conservative unknown-property fallback, contextual grouping, strict spoiler redaction) and continuity edge-case hardening (Browser Back/Forward, interrupted loads/expansions).

## 5D. Stage 3G.5 — Mobile Graph Experience Redesign *(Committed as `d79d4b2`)*
- ✅ Readable initial mobile camera (`90%` centered on root/selected node via `graphCamera.ts`), focus-first new mobile sessions with `View full network`, single-row compact mobile toolbar + `More graph controls` menu (`-70.8%` area), `bottom-48` clearance above the compact `157.67 px` collapsed sheet, short `presentRelationship().label` edge labels, and endpoint-safe `Reveal this relationship`.

## 5E. Stage 3G.7 & 3G.7.1 — Network Clarity & Final Readability Polish *(3G.7 committed as `bd85d71`; 3G.7.1 uncommitted, awaiting owner review & physical-device acceptance)*
- ✅ Root (`Start`, `244×92`, `border-2`, `21px` title) & `Visited` badges, Full-Network readable contrast (dimming reserved for explicit edge inspection), dashed exploration-path edges (`trail.length > 1`), explicit `Organize network` deterministic sector layout with AABB overlap resolution (`0` node-node overlaps) + accented `<GroupRegionsLayer />` (`groupedGraphLayout.ts`), semantic zoom node/edge decluttering (`zoomLabelPolicy.ts`), non-category edge labels (`Has part`/`Subclass of`/`Instance of`), responsive `320px` mobile header count, and compact `Locate new (N)` + `×` dismiss off-screen branch pill.
- ✅ Larger touch targets (`≥ 44×44` CSS px for mobile & tablet controls without increasing desktop `≥ 1024 px` density), single-tap selection, explicit expansion controls, and drag/pan click suppression.
- ✅ Collapsible mobile bottom sheet (`TopicInfoPanel` adapted for `< 768 px` with collapsed/expanded states, safe-area padding, and accessible internal scrolling; desktop panel preserved).
- ✅ Full-screen graph mode (`fixed inset-0 z-40` without unmounting React Flow) with an obvious `Exit Full Screen` control and `Escape` support.
- ✅ Presentation-only Focus Mode (`computeFocusGraph`) emphasizing the selected topic and immediate visible neighbours while preserving positions, filters, spoilers, and in-mode expansion.
- ✅ Camera controls: `Zoom in`, `Zoom out`, `Fit to view`, `Center on selected topic`, `Return to root topic`.
- ✅ Graph usability: single keyboard focus stop per edge (`edgesFocusable={false}` / `focusable: false`), touch-friendly edge label hit areas, and parked-graph `fitView` guards.
- ✅ Journey View inline relationship evidence inspection reusing `RelationshipEvidenceList` and `getRelationshipEvidence` with full spoiler redaction.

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
