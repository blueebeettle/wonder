# Pending Tasks & Known Limitations

## Status: Independent Browser QA Corrections — **implemented, awaiting owner review (uncommitted)**

All six findings from the independent ChatGPT Cloud Browser review (`1363 × 936`) were re-verified against the code and corrected. Each root cause below was **reproduced with the live Wikidata pipeline before fixing**. Nothing is committed; see [HANDOVER.md](HANDOVER.md) for the verification record and [DEVELOPMENT_HISTORY.md](DEVELOPMENT_HISTORY.md) for the stage summary.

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
9. **In-memory caching only**: no persistent IndexedDB cache yet (Stage 3E); refreshing clears retrieved Wikipedia/Wikidata data.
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
- **Persistent caching (3E)**, Wonder Reader, bookmarks/trails, AI features — see [ROADMAP.md](ROADMAP.md).
