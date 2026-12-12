# Wonder — Technical Architecture

This document reflects the **actual current codebase** on `main` (Stage 3G.3–3G.4 committed as `35775cf`; Stage 3G.5 mobile graph experience redesign implemented and uncommitted). Planned features are excluded or explicitly marked as not yet implemented.

---

## 1. Directory Structure
```text
src/
├── components/
│   ├── BrandMark.tsx               # Original SVG 4-point discovery star + orbital logo
│   ├── EmptyState.tsx              # Reusable empty-state card (Trails / Saved)
│   ├── ExplorationViewSwitch.tsx   # Graph / Journey switch (aria-pressed buttons, 44 px targets below 768 px)
│   ├── KnowledgeStorageSection.tsx # Profile → Knowledge Storage: real size/limit/items/mode, confirmed Clear
│   ├── MobileBottomNav.tsx         # Bottom navigation below 768 px (in the layout's flex column, safe-area padded)
│   ├── SearchSuggestions.tsx       # Debounced accessible listbox with spoiler redaction + reviewed-safe badge + expired-saved-copy note
│   ├── navItems.ts                 # Shared nav item list (Challenges is secondary: drawer only on mobile)
│   ├── Sidebar.tsx                 # Collapsible navigation + mobile drawer
│   ├── TopicCard.tsx               # Homepage curated discovery card
│   ├── TopicLookupRecovery.tsx     # Failed-lookup screen: editable query, Edit search / Retry, suggestions, curated alternatives
│   ├── TopicVisual.tsx             # Geometric SVG motifs for curated cards
│   ├── journey/
│   │   └── JourneyView.tsx         # Journey view: one topic, grouped related-topic cards, inline evidence inspection, path/breadcrumbs. Presentational; no knowledge state
│   └── graph/
│       ├── KnowledgeGraphCanvas.tsx # React Flow canvas, ELK/incremental layout, safe-area fit, camera/focus/fullscreen controls, zoom-band tracking
│       ├── RelationshipEvidence.tsx # EvidenceDetails & RelationshipEvidenceList (shared by TopicInfoPanel and JourneyView)
│       ├── SourceAttribution.tsx    # Source & Attribution block (shared by the panel and Journey)
│       ├── TopicDetailParts.tsx     # TopicThumbnail, LazyDetailsStatus, ExpandConnectionsControl (shared)
│       ├── TopicGraphEdge.tsx       # Node-aware routed edges + arrows + touch-friendly zoom-aware labels (single keyboard focus stop)
│       ├── TopicGraphNode.tsx       # Custom node card + touch-friendly expansion button + reviewed-safe marker
│       ├── TopicInfoPanel.tsx       # Responsive topic/edge inspector: collapsible bottom sheet (<768px), drawer (768–1023px), docked panel (1024px+)
│       ├── graphViewContext.ts      # React context: current zoom band + hovered edge (no prop drilling through React Flow)
│       └── modeBadge.ts             # getModeBadge() (shared by the panel and Journey)
├── contexts/
│   └── ExplorationSessionContext.tsx # Ref-backed in-app session owner across routes (unmounts Explore/React Flow on other routes)
├── data/
│   ├── graphs.ts                   # Curated datasets (Black Holes, One Piece) + fallback builder
│   ├── topics.ts                   # 6 SAMPLE_TOPICS, recent explorations, sample challenges
│   └── lorePacks/                  # Lazy-loaded bundled packs (onePiecePack.ts, greekMythologyPack.ts)
├── hooks/
│   ├── useExplorationSession.ts    # Hook & snapshot types for ExplorationSessionContext
│   ├── useExplorationView.ts       # Active view (Journey/Graph) from viewport class + stored explicit choice
│   └── useLocalStorage.ts          # Graceful localStorage state hook
├── layouts/
│   └── AppLayout.tsx               # Sidebar + mobile top bar + <Outlet /> + bottom nav; 100dvh, safe-area aware
├── pages/                          # HomePage, ExplorePage, TrailsPage, SavedPage, ChallengesPage, ProfilePage
├── services/knowledge/             # Core knowledge & graph engine (see Section 3)
├── types/                          # discovery.ts, explore.ts (panel/lazy-detail state shapes), graph.ts, knowledge.ts, lorePack.ts
└── utils/
    ├── edgeRouting.ts              # Pure geometry: boundary points, node-aware detours, label placement, arrowheads
    ├── elkLayout.ts                # ELK radial layout for initial graph & Reorganize Graph
    ├── graphAccessibility.ts       # Spoiler-safe aria-labels for nodes and edges (never ids or hidden titles)
    ├── explorationView.ts          # Pure view-preference logic: defaults, validated storage, per-viewport-class choice
    ├── graphCamera.ts              # Pure readable initial mobile camera zoom helpers (< 768px)
    ├── graphFocus.ts               # Pure Focus Mode filter: selected topic + immediate visible neighbours
    ├── incrementalLayout.ts        # Outward sector placement & collision avoidance
    ├── journeyTrail.ts             # Pure Journey path operations: visit, back, jump, return to root, resolve
    └── zoomLabelPolicy.ts          # Pure semantic-zoom policy: bands, hysteresis, per-edge label visibility
```

---

## 2. Routes & State Management
Routes configured in `src/App.tsx` via `react-router-dom`:
- `/` → `HomePage` (search with debounced suggestions, Real World / Fictional Worlds mode selector, curated cards, Take Me Somewhere)
- `/explore` → `ExplorePage` (supports `?topic=<curated-id|wiki:...|lore:...>`, `?q=<query>&mode=<real-world|fictional>`)
- `/trails`, `/saved` → empty-state placeholder pages for future stages.
- `/challenges` → static sample data (no progress tracking).
- `/profile` → **functional** settings page (default exploration mode and spoiler policy, persisted to localStorage).

**State Management**: Local React state (`useState`, `useRef`, `useMemo`, `useCallback`) inside `ExplorePage` and `ExploreWorkspace`, URL search params (`useSearchParams`), and `useLocalStorage` for four keys: `rh.spoilerPolicy` (`'balanced'` default), `rh.explorationMode`, `rh.recentExplorations`, `rh.sidebarCollapsed`. The Graph/Journey choice adds one more key, `wonder.explorationView` (versioned, validated, one entry per viewport class), written only when the person picks a view. No Redux/Zustand, no backend. Retrieved knowledge is cached in IndexedDB (see "Persistent knowledge cache" in Section 3); the cache writes one localStorage key, `wonder.knowledgeCache.clearPending`, only while a clear is pending.

---

## 3. Knowledge Engine (`src/services/knowledge/`)
- **`KnowledgeProvider.ts`**: Lightweight provider contract (`searchTopics`, `getTopicById`, `getTopicByTitle`) + typed `KnowledgeProviderError` with codes `OFFLINE`, `TIMEOUT`, `RATE_LIMITED`, `HTTP_ERROR`, `INVALID_RESPONSE`, `NOT_FOUND`, `ABORTED`, `UNSUPPORTED_CAPABILITY`.
- **`wikipediaProvider.ts`**: Queries Wikimedia Action API (`action=query&list=search`, `prop=extracts|pageprops|info|revisions|pageimages`) and REST summary metadata with `origin=*`, redirect handling, disambiguation detection, memory → IndexedDB → live reads (search results 24 h, topic summaries 7 d, stale fallback on transient failures), shared in-flight searches with independent caller cancellation, and `AbortSignal` support. Verifies Commons image license metadata before exposing thumbnails.
- **`wikidataProvider.ts`**: Queries Wikidata `wbgetentities` (`action=wbgetentities`) with batched label/description resolution, `claims`/`sitelinks` extraction, memory → IndexedDB → live reads for entities, raw entity batches and labels (7 d, stale fallback, partial batch hits), request deduplication, timeouts, and no work for callers whose signal is already aborted.
- **`wikidataEnrichment.ts`**: Coordinates `wikidataProvider.getEntity`, `classifyWikidataEntity`, `extractRelationships` (`{ limit: 20 }`), and `resolveFictionalUniverseAndMetadata`, remembered in a bounded in-memory `enrichmentCache` (max 80 entries). An entry stores `freshUntil` (the earliest expiry of the entity, labels and type data it was built from, gathered through a `FreshnessTrace`), is dropped once that passes, and is never stored when the result is partial or any part was an expired saved copy. Derived data (relationships, classification, universe) is never persisted.
- **`classificationEngine.ts`**: Conservative classification using `P31`, bounded 2-hop `P279` closure (`expandSubclassTypes`), and `P1080`. Checks disambiguation first, then mythology (`Q34726`, `P1080:Q34726`, `Q22989102`, `Q23955658`) before modern fiction, then Narrative Universes (`Q559618`), Creative Works (`Q21198342`, `Q63952888`, `Q196600`, etc.), Fictional Entities, Real-World (`Q5`, `Q8502`, etc.), or `unknown`, returning supporting `evidence[]`.
- **`relationshipExtractor.ts`**: Filters out deprecated claims and Wikimedia noise Q-IDs, deprioritizes generic ontology targets (`Q5`, `Q151885`), ranks with entity-type-aware property priorities, preserves qualifiers/references, and applies `selectDiverseRelationships` (soft cap of 2 per property).
- **`graphIdentity.ts`**: `CURATED_TO_WIKIDATA_ALIAS` (verified Q-IDs for curated topics/concepts), `getVerifiedWikidataId()`, `resolveCanonicalNodeId()`, continuity-aware `buildRelationshipEdgeId({ sourceId, propertyId, targetId, continuity })`, and `buildEdgeClaimKey({ source, target, propertyId?, label, continuity? })` — the identity of a *claim* (what is asserted), used to drop the same statement arriving by two routes even when the edge ids differ.
- **`topicResolver.ts`**: `resolveNodeIdentityAndDetails()` resolves canonical Wikidata IDs and Wikipedia summaries for **any** graph node (`curated-local`, `lore-pack`, or `wikidata`), returning `ready`, `wikidata-only`, `disambiguation`, or `unresolved` without guessing from disambiguation pages.
- **`graphAdapter.ts`**: `buildCentralTopicNode`, `buildInitialDynamicGraphDataset`, and `mergeRelationshipsIntoGraph` (size limits via `DEFAULT_GRAPH_LIMITS`) turn Wikidata relationships into graph nodes/edges for dynamically resolved topics.
- **`exploreEngine.ts`**:
  - `buildUnifiedTopicDataset()` — Unifies curated seeds, lore packs, Wikipedia summaries, and Wikidata relationships. Edges are deduplicated by id **and** claim key; the curated root merge and the lore remap preserve `reviewedSummary` / `spoilerReviewNote`.
  - `mergeDatasetEnrichmentIntoWorkspaceState()` — Merges async root enrichment into `ExploreWorkspace` in place without unmounting or losing dragged positions/selections; claim-key dedupes edges and merges spoiler status without downgrading.
  - `applyAsyncExpansionResult()` — Atomically merges static curated expansions, lore pack relationships, and Wikidata relationships against the latest refs, preserving curated categories and deduplicating by Q-ID, `loreEntityId`, and curated local ID.
- **`localLoreProvider.ts` & `lorePackValidator.ts`**: Lazy-loads bundled packs (`onePiecePack.ts`, `greekMythologyPack.ts`), validates schema/entities/relationships/licenses/provenance deterministically (including that `reviewed-safe` carries a review note), and resolves offline bundles with `spoilerStatus`.
- **`knowledgeMerger.ts`**: `mergeLoreAndWikimediaKnowledge()` merges verified Q-IDs across providers while preserving separate `summarySource`, `entitySource`, `loreSource`, and `spoilerStatus` (`mergeSpoilerStatus`, severity `unknown < reviewed-safe < contains-spoilers < explicitly-marked`). `preserveReviewedSummary` / `mergeLoreSpoilerReviewIntoNode` keep reviewed wording when live Wikipedia text replaces a node's summary. `areDescriptionsConflicting()` returns `false` for prose; `detectStructuredClaimConflicts()` flags conflicts only for matching single-value structured claims in the same continuity/qualifier scope.
- **`universeResolver.ts`**: Verified `VERIFIED_UNIVERSES` (`Q16682047` One Piece universe, `Q81738` Tolkien's legendarium, `Q462`/`Q19786052` Star Wars, `Q5410773` Harry Potter universe, `Q34726` Greek mythology), `WORK_TO_UNIVERSE_QID`, `resolveFictionalCategory`, `resolveCanonStatus`, and `matchesExplorationPerspective` (the property-level rule used by `perspectiveResolver`).
- **`perspectiveResolver.ts`**: Single source of truth for Real-World / In-Universe / Mythological. `resolveNodePerspective` and `resolveEdgePerspective` (explicit `edge.perspective` wins; otherwise Wikidata property context checked against endpoint sanity; otherwise endpoints). **Unknown stays unknown** and is never silently real-world. `edgeMatchesPerspective` is what the filters use.
- **`graphFilters.ts`**: `filterGraphByPerspectiveAndCategory()`, `getAvailableCategoryFilters()`, and `buildConnectedEntries()` (the `Connected in Graph` list is derived from the *same* filtered nodes/edges as the canvas). Preserves the central node, removes dangling edges without mutating underlying nodes/positions.
- **`relationshipGrouping.ts`**: `groupEquivalentRelationships()` — a display layer only. Claims merge only when they share source, target, a declared-equivalent property set (`creator`: `lore:created_by`, `P50`, `P170`) and continuity partition; the combined edge carries every original claim in `groupedEdges` and the strictest spoiler status. `getRelationshipEvidence()` returns the originals for inspection. Direction, different continuities, and different properties are never merged.
- **`topicLookup.ts`**: `lookupTopicWithRecovery()` — exact-title lookup, then (on a 404 only) a search to separate a *confirmed* no-match from *related suggestions*; disambiguation pages yield their real candidates. Provider failures map to temporary kinds (`offline`, `timeout`, `rate-limited`, `upstream-error`) and are **never** reported as "the topic does not exist". `classifyLookupError` handles id lookups; `findCuratedAlternatives` ranks offline topics by title/category/tag overlap with an honest fallback.
- **Persistent knowledge cache (Stage 3E)**:
  - **`knowledgeCache.ts`**: standalone native-IndexedDB store (database `wonder-knowledge-cache`, one `records` store plus an accounting record). Typed records with `schemaVersion`, `createdAt`/`expiresAt`/`lastAccessedAt`, approximate `sizeBytes`; fresh / stale / missing lookups (stale records are kept); 50 MiB persistent and 10 MiB in-memory budgets with LRU eviction and no scans; transaction timeouts; connection loss degrades to memory-only; `clear()` resolves `true` only when applied. Injectable factory and clock; the app uses the lazy shared `getKnowledgeCache()`.
  - **`providerCache.ts`**: the layer the providers share — bounded reads (500 ms; a slow cache is bypassed for 30 s), fire-and-forget writes with an ordering guard, `ExpiringMemoryCache` (`get` / `getWithExpiry`), key builder (language, payload format and parameters in the key), and the transient-error test. Any cache failure reads as a miss, so online retrieval never depends on storage. TTLs: search 24 h, summaries 7 d, Wikidata entities/labels/raw 7 d.
  - **`knowledgeFreshness.ts`**: delivery policy and wording. `KnowledgeDelivery { origin: live | cache | stale-cache, retrievedAt }` (never persisted; cache hits keep their original date), `describeKnowledgeFreshness`, `describeKnowledgeNotice`, `describeIncompleteness`, and the `FreshnessTrace` helpers (`observeFreshKnowledge` / `observeStaleKnowledge` keep the earliest fresh expiry / oldest stale date).
  - **`knowledgeStorage.ts`** + `KnowledgeStorageSection.tsx`: real stats from the accounting record; `clearKnowledgeStorage()` invalidates provider memory, the enrichment memo and the type-hierarchy cache, then clears the store, after a durable `clearPending` marker (outcomes `cleared` / `hidden` / `failed`). Preferences, spoiler policy and exploration history are untouched.
  - **Limits**: no service worker, no background refresh, per-tab ordering only, best-effort browser storage — see the caching limitations in `PENDING_TASKS.md`.
- **`spoilerPolicy.ts`**: `shouldHideSpoiler()` (`cautious`, `balanced`, `unrestricted`) with `isMythological` and `isIndividuallyRevealed` isolation. `SpoilerStatus` is `reviewed-safe | unknown | contains-spoilers | explicitly-marked`; `reviewed-safe` is visible under every policy, `unknown` is hidden only in Cautious (non-mythological). `computeHiddenSpoilerIds()` returns hidden node and edge ids (an edge is hidden when it, **or either endpoint**, is hidden). `resolveStructuredRelationshipRedaction()` applies the same protection to the info panel's Structured Knowledge list (raw enrichment relationships): in-graph targets follow the graph's hidden node/edge sets (so a Reveal carries over), enrichment-only targets are treated as unreviewed; it returns `{ hideTarget, hideRelation }` and hidden rows omit the property id. `describeSpoilerStatus()` and `selectSpoilerSafeSummary()` drive the UI labels and the Cautious reviewed-summary substitution.

---

## 4. Graph Rendering, Layout & Concurrency
- **Initial Layout (`elkLayout.ts`)**: Computes ELK radial layout on initial load and explicit `Reorganize Graph`, respecting viewport safe areas (`KnowledgeGraphCanvas.tsx`) and React Flow `nodesInitialized` measurement before `fitView`.
- **Incremental Expansion (`incrementalLayout.ts`)**: `placeIncrementalNodes()` places newly discovered nodes outward from their parent away from root using angular sectors and bounding-box collision checks, leaving existing/dragged node positions untouched.
- **Edges (`TopicGraphEdge.tsx` + `edgeRouting.ts`)**: `computeEdgeGeometry` computes node-boundary intersections from measured sizes. Parallel/bidirectional edges keep their 58px fan-out. A lone edge stays straight unless it would cross an unrelated node; then the smallest bend that clears every node (10px, then 2px clearance) is used, bounded to the larger of 132px or 40% of the edge length. In a crowded layout where nothing is fully clear it takes the route with the fewest samples inside node bodies, but only if strictly better than straight. Labels slide along the route to avoid unrelated nodes. Obstacles come from `useNodes()` (changes on node change, not on pan/zoom) — there is no continuous relayout.
- **Semantic zoom (`zoomLabelPolicy.ts` + `KnowledgeGraphCanvas.tsx`)**: zoom is tracked in React state as a *band* only (`low` < 50%, `mid` 50–80%, `high` ≥ 80%) with ±2% hysteresis so hovering at a threshold never flickers, and is provided to edges through `GraphViewContext`. Per-edge visibility is `full | muted | hidden`: selected, hovered and keyboard-focused labels are always full; spoiler placeholders drop out in the low band. Hidden labels stay in the DOM (opacity only), so keyboard focus reveals them and touch can tap them.
- **Accessibility (`graphAccessibility.ts`)**: nodes and edges get explicit `aria-label`s. React Flow's default (`Edge from <id> to <id>`) leaked internal ids; hidden items read only `Spoiler hidden topic` / `Hidden relationship (spoiler protected)`.
- **Concurrency & Stale Request Guards (`ExplorePage.tsx`)**:
  - `inFlightExpansionsRef` blocks duplicate clicks on the same node while allowing distinct nodes to expand concurrently; post-`await` commits read/update `nodesRef.current` & `edgesRef.current` synchronously.
  - `workspaceGenerationRef` increments on `handleResetGraph` and unmount to discard stale async expansions; `lazyAbortRef` aborts superseded node detail fetches.
- **Failed lookups (`ExplorePage.tsx` + `TopicLookupRecovery.tsx`)**: the fetch effect stores a structured `TopicLookupFailure` (not a flattened string). Confirmed no-match / suggestions / disambiguation make **Edit search** the primary action and offer no Retry; only temporary failures show Retry (primary). The query is preserved and editable.

---

## 5. Exploration Views (Graph and Journey)
Graph and Journey are two presentations of **one** workspace. `ExploreWorkspace` (inside `ExplorePage.tsx`) remains the only owner of exploration state; nothing is duplicated, and there is no second retrieval or graph engine.
- **Shared by both views**: nodes and relationships, the selected topic, expanded nodes, per-node expansion status and in-flight requests, perspective and category filters, spoiler policy and individual reveals, lazy topic details and their cache, cached-knowledge freshness, and the loading / error / recovery states. The loading pill and error card come from one function (`renderStatusOverlays`), positioned for whichever view is active.
- **Journey data & Relationship Presentation (`journeyModel.ts`, `relationshipPresentation.ts`, pure)**: `buildJourneyConnections` starts from `buildConnectedEntries` over the already-filtered ("visible") nodes and edges, so a relationship removed by the perspective or category filter can never become a card, then groups cards per connected topic. Spoiler redaction is applied once here (hidden title, category, snippet, relationship label, and `claims` are replaced/withheld; `revealIds` says what a Reveal control reveals), so the view cannot leak what the model withheld. `presentRelationship` deterministically maps verified Wikidata property IDs (`P69`, `P50`, `P170`, `P527`, `P279`, `P463`, `P800`, etc.), direction, and material qualifiers into readable labels and short contextual sentences (with a conservative fallback for unknown properties). `groupJourneyConnections` organizes connected-topic cards into supported contextual sections (`Education and background`, `Structure and components`, `Creators and real-world connections`, `Protected topics`, or neutral `Related topics`) without empty groups or card duplication. `JourneyView` shows a 145-char summary preview with an explicit `Read full summary` toggle and **one** consolidated `Sources & evidence` disclosure per card using `RelationshipEvidenceList`. `describeJourneyConnections` says what an empty or incomplete list means; `buildJourneyBreadcrumbs` redacts hidden steps.
- **Shared presentation rules**: `resolveTopicPresentation` (`topicPresentation.ts`) decides summary (including Cautious's reviewed-wording substitute), live-image suppression, sources, licences, freshness and classification note for the selected topic. `TopicInfoPanel` and `JourneyView` both call it and share `SourceAttribution`, `TopicThumbnail`, `LazyDetailsStatus`, `ExpandConnectionsControl`, and `RelationshipEvidenceList`.
- **Mobile Graph Experience Redesign (Stage 3G.5)**:
  - **Readable initial camera (`graphCamera.ts`)**: Below `768 px`, new sessions center on the root/selected node at `computeReadableInitialZoom` (`90%` for `14 px` titles -> `12.6 px` screen-space, vs `38%` / `5.0 px` before), while preserving `initialViewport` on restored sessions and keeping `Fit graph` as an explicit action.
  - **Mobile focus-first**: New mobile sessions (`< 768 px`, `!initialSnapshot`) start in Focus Mode with an obvious `View full network` control; restored sessions preserve the user's Focus Mode choice.
  - **Compact single-row toolbar & sheet**: Below `768 px`, the toolbar shows 4 primary `44×44` actions (`Zoom out`, `Zoom in`, `Center on selected`, `More graph controls` menu with `View full network`, `Fit graph`, `Return to root`, `Reset layout`, `Full screen`, `Reset exploration`) and shifts to `bottom-48` (`34 px` above the `157.67 px` collapsed sheet) when the sheet is open. Edge labels use short `presentRelationship().label` strings and hide non-highlighted labels in `mid` zoom on compact viewports.
  - `ExplorationSessionProvider` (`App.tsx`) holds a ref-backed snapshot of the active exploration (`sessionKey`, `generation`, `search`, `conceptNodes`, `relationshipEdges`, `trail`, `selectedNodeId`/`selectedEdgeId`, `expandedNodeIds`, `perspective`/`categoryFilter`, `revealedSpoilerIds`, `focusMode`, `nodePositionsEntries`, `cameraViewport`, and provider fetch results) across route transitions (`Explore ↔ Home/Trails/Saved/Challenges/Profile`).
  - `ExplorePage` and `KnowledgeGraphCanvas` unmount cleanly on unrelated routes (zero hidden React Flow canvas). Navigating back to bare `/explore` resumes the active session (skipping ELK layout via `initialNodePositions` and restoring `initialViewport` via `setViewport`), while explicit new-topic URLs increment `generation` and start a fresh session without stale async contamination.
  - `TopicGraphNode` and `TopicGraphEdge` use `React.memo`, lighter shadows/transitions, and rounded obstacle geometry keys in `TopicGraphEdge` to avoid redundant edge-routing work during drag/pan; `KnowledgeGraphCanvas` skips `setNodes`/`setEdges` visual sync while parked in Journey View.
  - `TopicInfoPanel` adapts to `< 768 px` as a collapsible bottom sheet (`data-mobile-sheet="collapsed" | "expanded"`, `max-h-[min(75dvh,100%)]`) with explicit expand/collapse controls and accessible internal scrolling, while preserving the `768–1023 px` side drawer and `≥ 1024 px` docked desktop panel.
  - `KnowledgeGraphCanvas` adds touch-friendly 44×44 px controls (`< 1024 px`), Center on Selected Topic, Return to Root, Focus Mode toggle, and Full-Screen Graph (`fixed inset-0 z-40` on the workspace container without unmounting React Flow), drag/pan click-suppression, `edgesFocusable={false}` / `focusable: false` (eliminating duplicate edge keyboard focus stops), and `isParked` guards to defer `fitView` while Journey is active.
  - `computeFocusGraph` (`graphFocus.ts`) filters visible nodes/edges down to the selected topic and its immediate visible neighbours without mutating underlying nodes, positions, or active filters.
- **Path**: `journeyTrail.ts` keeps an array of node ids (root first, capped at 30) in `useState`. Choosing a card or a graph node appends; Back and breadcrumbs only shorten the trail, never touch discovered nodes; `resolveTrail` drops ids whose node no longer exists. Visited topics are never auto-expanded.
- **View selection**: `useExplorationView` returns `{ view, setView, viewport }`. "Mobile" is `< 768px` (`DESKTOP_MEDIA_QUERY`, the Tailwind `md` breakpoint where the static sidebar takes over), read through `matchMedia` and `useSyncExternalStore` (server snapshot: desktop). Defaults are Journey on mobile and Graph on desktop; an explicit choice is stored per class in `wonder.explorationView` (`{version:1, mobile?, desktop?}`; malformed, foreign or wrong-version data is ignored; storage errors are swallowed).
- **Keeping the graph alive**: the canvas wrapper is rendered once Graph has been shown (`renderGraph = graphMounted || view === 'graph'`, derived during render) and thereafter only parked while Journey is active — `invisible pointer-events-none absolute inset-0`, `aria-hidden`, and `inert` (React Flow sets `visibility: visible` on its nodes, which would otherwise leave them keyboard-focusable). It is never unmounted by a switch, so node positions, the camera and the layout survive, and the ELK layout is not re-run. A session that only ever uses Journey never mounts it. The info panel is Graph-only; Journey shows the same facts inline.
- **Mobile shell**: `MobileBottomNav` sits in `AppLayout`'s flex column (not floating), so content is never covered; `AppLayout` uses `100dvh` and `env(safe-area-inset-*)`; `Sidebar` is a drawer below 768 px and is not focusable while closed. A "Filters" disclosure (`aria-expanded`, `aria-controls`) collapses the perspective / spoiler / category groups below 768 px.
- **Known limits**: see M1–M10 in [PENDING_TASKS.md](PENDING_TASKS.md).

---

## 6. Testing & Dependencies
- **Tests (`tests/*.test.ts`)**: Run via `node --test` (Node v26 native ESM + TS type-stripping; not type-checked by `tsc -b`). `tests/spoilerAudit.test.ts` and `tests/browserQaCorrections.test.ts` use `vite` `createServer` + `ssrLoadModule` with `react-dom/server` (`renderToStaticMarkup`) for component-level rendering tests. `knowledgeCache.test.ts` runs against a deterministic fake IndexedDB (`tests/helpers/fakeIndexedDb.ts`, with failure injection), and the provider tests (`wikipediaCache`, `wikidataCache`, `knowledgeDelivery`, `knowledgeStorage`, `cachingMilestone`) share `tests/helpers/providerHarness.ts` (scripted `fetch`, controllable clock, fake-IndexedDB-backed cache). `explorationViewState.test.ts` (view preference, trail, one structural guard) and `journeyView.test.ts` (Journey model and server-rendered view, including parity with the info panel) cover Stage 3F; there is no DOM in `node --test`, so live state preservation while switching views is verified in a browser, not by tests. `browserQaCorrections.test.ts` builds the One Piece dataset **offline** (bundled lore pack + a fixture standing in for the Wikidata enrichment), so it is deterministic and needs no network.
- **Dependencies**: `@xyflow/react`, `elkjs`, `lucide-react`, `react`, `react-dom`, `react-router-dom`. Dev: `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `typescript`, `oxlint`, `@types/*`. Zero paid APIs or external SDKs. No dependency was added by the Browser QA Corrections.
- **Bundle**: one ~2.14 MB JS chunk (lore packs are lazy chunks); Vite's 500 kB warning is expected and unaddressed.
