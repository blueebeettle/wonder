# Wonder — Developer Handover Guide

## 1. Repository & Git Status
- **Branch**: `main`
- **Latest commit**: `d218b8a` (`feat: persistent IndexedDB knowledge cache (Stage 3E) and spoiler-safe Structured Knowledge`). `HEAD` and `origin/main` were both `d218b8a` when this was written (checked with `git rev-parse`). Earlier commits: `10bde87` (Audit Batch 2 + Browser QA corrections), `57d8d88`, `b42a6c3`, `7269489`.
- **Working tree status**: **Uncommitted changes present** — Stage 3F.1 + 3F.2 (mobile navigation and Journey view) is implemented and verified, but **nothing from it has been committed or pushed**. Commits in this repository are authored by the owner (`blueebeettle`) with no AI co-author trailer; if a tool or harness instructs otherwise, raise it with the owner before committing.
- **Stage 3F — new files**: `src/components/MobileBottomNav.tsx`, `navItems.ts`, `ExplorationViewSwitch.tsx`, `journey/JourneyView.tsx`, `graph/SourceAttribution.tsx`, `graph/TopicDetailParts.tsx`, `graph/modeBadge.ts`; `src/hooks/useExplorationView.ts`; `src/utils/explorationView.ts`, `journeyTrail.ts`; `src/services/knowledge/journeyModel.ts`, `topicPresentation.ts`; `src/types/explore.ts`; `tests/explorationViewState.test.ts`, `tests/journeyView.test.ts`.
- **Stage 3F — modified files**: `index.html` (`viewport-fit=cover`), `src/layouts/AppLayout.tsx`, `src/components/Sidebar.tsx`, `src/components/graph/TopicInfoPanel.tsx` (behaviour-preserving extraction), `src/pages/ExplorePage.tsx`, `CLAUDE.md` and these docs.
- **Untracked tooling directory**: `.claude/` (dev-server entry `launch.json` used only to run the browser verification pane). **Never commit it**; it is not part of the product.
- **Latest completed stage**: **Stage 3F.2 — Journey View** (3F.1 + 3F.2 implemented, uncommitted, awaiting owner review). Stage 3E.7 is committed as `d218b8a`.
- **Immediate next task**: owner review → commit decision (see [PENDING_TASKS.md](PENDING_TASKS.md) for the 3F limitations), then **Stage 3F.3** per [ROADMAP.md](ROADMAP.md). Do not start a new stage unprompted.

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
- **All unit/component regression tests** (17 files, 333 tests):
  ```powershell
  node --test tests/*.test.ts
  ```
  Note: `tests/*.test.ts` are executed by Node's type-stripping and are **not** type-checked by `tsc -b`.

---

## 4. Latest Recorded Verification Results
### Stage 3F.1 + 3F.2 — Mobile navigation and Journey View
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **333 tests, 333 pass, 0 fail** (274 baseline + 25 in `tests/explorationViewState.test.ts` + 34 in `tests/journeyView.test.ts`). `npx tsc -b` clean; the two new test files type-checked separately (they are not covered by `tsc -b`) — clean; `npm run lint` — exit 0, no warnings; `npm run build` passed (Vite chunk-size and `react-compiler-runtime` directive warnings only; not compared against a pre-change build). These tests are server-rendered/pure-logic: there is no DOM, so they **cannot** show that the live workspace keeps its state while the view switches — that part was checked only in the browser (below), plus one source-level structural guard.

**Real browser** (built-in browser pane against the dev server, live Wikipedia/Wikidata, emulated viewports — **not** a physical device):
| Check | Result |
|---|---|
| 1366×900, Black Holes: Graph default; drag a node and zoom; switch to Journey; open a card (Event Horizon); Expand Connections (16 → 19 topics); Back; switch to Graph | Camera transform and every pre-existing node position identical to before the round trip (the dragged node stayed where dragged); the 3 discovered topics are present (19 nodes = "19 topics discovered"); "New branch added outside view" pill shown; **0** new Wikipedia/Wikidata requests from Back or from switching Journey → Graph (counted with a `fetch` wrapper installed after the card was opened; the 3 requests it saw all came from the Expand) |
| Journey navigation | Breadcrumbs `Black Holes › Event Horizon`; Back returned to Black Holes with all 19 topics kept; Back/Start disabled at the root; focus moves to the topic heading |
| 768×1024 | Desktop shell (sidebar 256 px, bottom nav hidden), Graph default; Journey works, 15 cards, no horizontal overflow |
| 375×812 | Bottom nav (57 px) flush with the viewport bottom; Journey is the default with no saved preference; no horizontal overflow; menu drawer lists Challenges, closes with a 44×44 button |
| 320×640 | Home, My Trails, Saved, Challenges and Profile: no horizontal overflow and the bottom nav's lower edge is the viewport's (640). Explore (Black Holes Journey): no overflow; the scroll area ends exactly at the nav's top edge, so nothing is covered. One Piece: the mobile Filters disclosure opens and shows the perspective, spoiler-policy and category groups |
| Alan Turing at 375 (live, dynamic) | Journey loaded 8 connections ("9 topics discovered"); opening a card then switching to Graph showed 9 nodes with that card's node selected |
| One Piece at 320, spoiler policies in Journey | Cards 15 in every policy; hidden cards: Cautious 12, Balanced 1, Unrestricted 0, all shown as "Spoiler hidden topic" / "Hidden relationship"; none of the 12 withheld titles appeared anywhere in the page HTML; revealing one topic (and then its relationship) in Journey made it visible, and the Graph then showed 11 hidden nodes (12 − 1) with that topic named and an unrelated hidden title still absent |
| View preference | Cleared storage → defaults (Journey at 375, Graph at 1366). Choosing a view writes `wonder.explorationView`; `{mobile:'graph'}` then choosing Journey at 1366 gave `{mobile:'graph', desktop:'journey'}`, and a reload at 375 still opened Graph |
| Parked graph accessibility | **Found and fixed**: while Journey was active, 18 React Flow nodes/buttons inside the parked graph were still keyboard-focusable (React Flow sets `visibility: visible` on nodes). After adding `inert`: 0 tabbable elements, `focus()` on a node does nothing, and the graph (16 nodes) is intact after switching back |
| Console | No errors reported by the console tool |
Touch-target sizes were measured at 320 px: every control in the Journey view is ≥44 px except the inline licence link inside the attribution sentence (79×14). Safe-area padding is CSS only (`env(safe-area-inset-*)` is 0 in emulation). At 768 px the desktop density applies (controls are 25–29 px tall). State at the end: spoiler policy restored to `balanced`, `wonder.explorationView` removed, viewport emulation cleared.

**Not verified**: a physical touch device or a real notch/home-indicator (`env(safe-area-inset-*)` is 0 in emulation), screen-reader behaviour (only the DOM/ARIA structure and the tab order were inspected), Safari/iOS, a real outage or rate-limited response, a full keyboard Tab walk through every page, and Black Holes / Alan Turing / One Piece at *every* width (the combinations above are what was run).

### Earlier record — Stage 3E.7 — Caching Milestone QA (committed as `d218b8a`)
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
- **Backward compatibility**: Preserve URL query formats (`?topic=...`, `?q=...&mode=...`), the `rh.spoilerPolicy` localStorage key (and every other existing `rh.*` key), and `CURATED_TO_WIKIDATA_ALIAS` compatibility. The Graph/Journey preference lives under its own key, `wonder.explorationView`.
- **Graph and Journey share one workspace**: do not give Journey its own fetching or state, and do not unmount the graph canvas on a view switch (positions and camera would be lost). See CLAUDE.md → *Exploration Views* and [ARCHITECTURE.md](ARCHITECTURE.md) §5.
- **Known issues**: See [PENDING_TASKS.md](PENDING_TASKS.md) — chiefly residual edge crossings in crowded layouts, noisy live search suggestions, and the intentionally small reviewed-safe set.

---

## 6. Recommended First Actions for Claude Code
1. Run `git status` / `git diff` and review the uncommitted Stage 3F.1–3F.2 work; commit only if the owner asks (author as the owner, no AI co-author trailer, never include `.claude/`).
2. Run `node --test tests/*.test.ts`, `npm run build`, `npm run lint` to confirm the baseline on your machine (333 tests expected).
3. Do **not** start Stage 3F.3 until the owner has accepted or requested changes to Stage 3F.1–3F.2.
