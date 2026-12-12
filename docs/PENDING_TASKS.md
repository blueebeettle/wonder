# Pending Tasks & Known Limitations

## Status: Stage 3E (Persistent Knowledge Caching) — **complete through 3E.7, uncommitted, awaiting owner review**

Stages 3E.1–3E.7 are implemented and verified (274/274 tests, `tsc -b`, lint and build clean; real-browser check against actual IndexedDB). **Nothing from Stage 3E is committed or pushed.** See [HANDOVER.md](HANDOVER.md) for the verification record and [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md) for the stage summaries. Next: owner review → commit decision; then Stage 3F per [ROADMAP.md](ROADMAP.md). Do not start a new stage unprompted.

### Caching limitations (Stage 3E, honest list)
- **C1.** **No service worker and no fully offline application launch.** Saved *knowledge* survives failed Wikipedia/Wikidata requests, but the app's own HTML/JS must still be loadable. Image thumbnails are not cached by Wonder.
- **C2.** **Failure scenarios were simulated.** The 3E.7 browser verification overrode `fetch` to reject (Wikipedia, Wikidata or both); no real network outage, no rate-limit (429) or 5xx response against the live services was tested in the browser (those paths are unit-tested only).
- **C3.** **Cross-tab behaviour is best-effort.** The write-ordering guard and the memory caches are per tab. Two tabs can overwrite each other's records (last writer wins), a clear in one tab does not empty another tab's provider memory (it lasts until that tab reloads), and if another tab deletes or upgrades the database the connection degrades to memory-only for this tab (`CONNECTION_LOST`). Not tested with two real tabs.
- **C4.** **Browser storage eviction.** IndexedDB is best-effort storage: the browser may evict it under storage pressure, and Wonder does not request persistent storage. Everything then silently reverts to live retrieval. The 50 MiB limit shown in Profile is Wonder's own budget, not a browser guarantee.
- **C5.** **Batch reads do not refresh recency.** Wikidata batch lookups (labels, raw entities) read with `touch: false` to avoid a write per id, so a record used only through batches keeps its original `lastAccessedAt` and can be evicted by LRU while still in regular use. Single-record reads do refresh recency.
- **C6.** **Degraded-mode reconnection needs a user action or a new request.** There are no `online`/`offline` listeners and no automatic retry: after a failure the app keeps showing saved data (with a notice) until the user presses Retry or opens something else. A slow cache is bypassed for 30 s after an over-budget read, and a Wikidata batch stops trying the network after one transient failure within that batch.
- **C7.** **No background refresh.** Records are refreshed only when requested after they expire (24 h search results, 7 d summaries / entities / labels); expired records are kept as a fallback and served, with a notice, when the source cannot be reached.
- **C8.** **Entities without an English label are never cached** (a label record requires a non-empty English label), so they are requested again on every cold load — one Wikidata request for Alan Turing. When that request fails, the result is reported as partial even though none of the displayed relationships were affected.
- **C9.** **Durable clear depends on localStorage** (the `wonder.knowledgeCache.clearPending` marker). If localStorage is unavailable a failed clear is reported as `failed`, not `cleared`. `KnowledgeCache.clear()` now resolves `true` only when the clear was applied.
- **C10.** **Offline classification can be less specific.** When type-hierarchy data cannot be fetched and is not saved, an entity can be classified from fewer claims; it is flagged partial, never guessed.

### Findings from the 3E.7 browser check
- **F1 (fixed after 3E.7; uncommitted).** The info panel's "Structured Knowledge" list ignored the spoiler policy: under Cautious the graph redacted unreviewed characters but the panel still named them (unchanged since `10bde87`, not caused by caching). It now follows the same protection as the graph and "Connected in Graph" (`resolveStructuredRelationshipRedaction`, `tests/structuredKnowledgeSpoilers.test.ts`). Known limits of the fix: a target that is not in the graph is judged as unreviewed (hidden in Cautious) and has no Reveal control; revealing a node names it here but its relationship stays "Hidden relationship" until that edge is revealed, exactly as in "Connected in Graph".

---

## Earlier status: Independent Browser QA Corrections — implemented and committed as `10bde87`

All six findings from the independent ChatGPT Cloud Browser review (`1363 × 936`) were re-verified against the code and corrected. Each root cause below was **reproduced with the live Wikidata pipeline before fixing**.

| # | Finding | Status | Root cause (verified) | Fix |
|---|---|---|---|---|
| 1 | Real-World perspective leaked in-universe lore | **Fixed** | `matchesExplorationPerspective` returned `true` for edges with no `propertyId` (all curated edges), and `connectedEntries` / the selected edge read unfiltered data. Curated One Piece nodes also carried no classification. | `perspectiveResolver.ts` (one resolver for nodes and edges; unknown stays unknown); curated One Piece nodes/edges classified; `graphFilters.buildConnectedEntries`; `ExplorePage` derives everything from the filtered view. |
| 2 | Three edges to Eiichiro Oda | **Fixed** | The curated path merged the same Wikidata statements twice — once under the curated root id, once under the Wikidata root id — and re-mapped the source afterwards, so ID-only dedupe let both through (24 edges, every `P674` character doubled). | Claim-key dedupe (`buildEdgeClaimKey`) in `exploreEngine`; display-layer grouping of equivalent claims (`relationshipGrouping.ts`) with every original claim kept as evidence. 24 → 16 edges. |
| 3 | Cautious mode hid every node | **Fixed** | No way to mark content as *reviewed* safe, so everything was `unknown`. | New `reviewed-safe` status (requires a review note), applied to a narrow set of One Piece entries; unknown/spoiler content stays protected. |
| 4 | Generic "Topic could not be loaded" + useless Retry | **Fixed** | Error codes were flattened to a string; every failure shared one screen with a primary Retry. | `topicLookup.ts` classifies no-match / suggestions / disambiguation / offline / timeout / rate-limited / upstream-error; `TopicLookupRecovery.tsx`. |
| 5 | Edge labels behind unrelated nodes | **Fixed (with limits)** | Labels were pinned to the curve midpoint; routing ignored other nodes. | `edgeRouting.ts` — node-aware detours and label sliding. See limitation below. |
| 6 | Dense graphs unreadable at low zoom | **Fixed** | Every label rendered at every zoom level. | `zoomLabelPolicy.ts` — three bands with hysteresis. |

### Behaviour changes to be aware of
- **Void Century** (curated) is now `contains-spoilers`, matching the lore pack — it is hidden under **Balanced** as well as Cautious.
- A relationship is hidden whenever **either** endpoint is hidden (previously only the target).
- The relationship inspector redacts a hidden *source* title.
- `mergeSpoilerStatus` severity is now `unknown < reviewed-safe < contains-spoilers < explicitly-marked`: a review outranks silence but never outranks a spoiler flag.
- Edges with no property and no explicit perspective no longer match **Real-World** or **In-Universe** (they remain visible under **All**).
- Default React Flow edge `aria-label`s (`Edge from <id> to <id>`) leaked internal ids and hidden titles; they are replaced with explicit labels.

---

## Remaining Limitations (honest list)

1. **Edge routing in crowded layouts.** On the live 27-node AI graph at ~105% zoom, **3 of 30 edges still cross a node body** (down from 4); each crosses fewer nodes than before and none got worse. Clearing them needs node movement, which was out of scope ("no expensive relayout"). The seeded property test guarantees routing never *adds* a crossing a straight line did not have.
2. **Search suggestion quality is Wikipedia's.** A misspelling such as `one pice` returns related-but-noisy results (e.g. Indian rupee articles). The curated "One Piece" alternative is shown alongside, but relevance of the live list is not ours to control.
3. **`reviewed-safe` coverage is deliberately tiny.** Only `one-piece-manga`, `eiichiro-oda`, `grand-line`, `devil-fruits` (premise-level) and relationship `op-rel-12` are reviewed. Reviewing more is editorial work, not a code task. Greek Mythology is unaffected (mythology never hid `unknown`).
4. **Live Wikipedia text is never treated as reviewed.** In Cautious, a reviewed node shows the reviewed summary instead and its live thumbnail is hidden; this is intentional but means those nodes look sparser.
5. **Wikidata-derived people are unclassified.** `Eiichiro Oda` still displays category `Unknown` (the classifier has no verified signal for him). Perspective filtering handles this through the `P50`/`lore:created_by` relationship context rather than guessing.
6. **Edge groups are focusable too.** Keyboard users reach each relationship twice (the React Flow edge group, then its label button). Both inspect the same relationship; consolidating them is future polish.
7. **Offline / timeout screens were verified by simulated failure**, not by a real network outage (the in-page `fetch` was made to reject, then restored; Retry recovered). Rate-limit and 5xx classification are covered by unit tests only.
8. **Not verified in a real touch browser.** Mobile (`375×812`) and tablet (`768×1024`) were checked with the built-in browser's emulation; touch inspection relies on labels being plain buttons (no hover dependence) and was not tested on a physical device.
9. **Caching**: persistent IndexedDB caching is implemented (Stage 3E); see the caching limitations (C1–C10) at the top of this file.
10. **One Piece manga vs anime Q-IDs**: Wikidata `P1441` on `Q477948` references both manga (`Q28667972`) and anime (`Q710324`); curated `one-piece` aliases `Q28667972`.
11. **ResizeObserver warning**: Chromium occasionally logs a harmless `ResizeObserver loop completed with undelivered notifications.` during synchronous React Flow node updates.
12. **Spoiler protection boundary**: client-side best-effort display control only; no chapter/episode-level filtering.
13. **Bundle size**: ~2.14 MB single JS chunk (Vite warns above 500 kB). Code-splitting is not part of this stage.

---

## Pending Verification (owner / independent reviewer)
- Re-run the independent Cloud Browser review at `1363 × 936` against these corrections, particularly: One Piece Real-World vs In-Universe, Cautious entry points, and the `zzqvnovalidwondertopic9417` search.
- Physical-device check of the semantic-zoom behaviour on touch (inspecting an edge with no hover).
- Decide whether additional One Piece / Greek Mythology entries should be reviewed as spoiler-safe.

---

## Deferred Scope (do not implement without a new stage)
- **Mobile Journey View, mobile navigation, focus mode, touch-friendly graph controls, collapsible panels** — approved long-term direction (Stages **3F.1–3F.3**); explicitly *not* part of Browser QA corrections.
- Wonder Reader, bookmarks/trails, AI features, background refresh and a service worker — see [ROADMAP.md](ROADMAP.md).
