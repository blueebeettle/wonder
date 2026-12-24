# Wonder — Developer Handover Guide

## 1. Repository & Git Status
- **Branch**: `main`
- **Latest commit**: `ba1372c` (`fix: harden visit lifecycle and session panel guard (Stage 3H.1.1)`). `HEAD` equals `origin/main`. Earlier commits: `69944ce` (Stage 3H.1), `b70670b` (README redesign), `36feeb8` (Stage 3G.7.1), `bd85d71` (Stage 3G.7).
- **Working tree status**: **Uncommitted changes present** — Stage 3H.2 (W03 ambiguous knowledge result integrity & W10 centralized external URL validation) is implemented and verified, uncommitted on `main`. Commits in this repository are authored by the owner (`blueebeettle`) with no AI co-author trailer; if a tool or harness instructs otherwise, raise it with the owner before committing.
- **Stage 3H.2 — new/modified files**: `src/services/knowledge/urlPolicy.ts`, `src/services/knowledge/topicResolver.ts`, `src/services/knowledge/wikipediaProvider.ts`, `src/services/knowledge/wikidataProvider.ts`, `src/pages/ExplorePage.tsx`, `src/components/SearchSuggestions.tsx`, `src/components/graph/RelationshipEvidence.tsx`, `src/components/graph/SourceAttribution.tsx`, `src/components/graph/TopicDetailParts.tsx`, `src/components/graph/TopicInfoPanel.tsx`, `tests/spoilerAudit.test.ts`, `tests/stage3h2Integrity.test.ts`, `CLAUDE.md`, and `docs/*.md`.
- **Untracked tooling directory**: `.claude/` (dev-server entry `launch.json` used only to run the browser verification pane). **Never commit it**; it is not part of the product.
- **Latest completed stage**: **Stage 3H.2 — Knowledge Integrity and External URL Validation** (implemented, uncommitted, awaiting owner review).
- **Immediate next task**: owner review → commit decision (see [PENDING_TASKS.md](PENDING_TASKS.md)). Do not start Wonder Reader unprompted.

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
- **All unit/component regression tests** (23 files, 371 tests):
  ```powershell
  node --test tests/*.test.ts
  ```
  Note: `tests/*.test.ts` are executed by Node's type-stripping and are **not** type-checked by `tsc -b`.

---

## 4. Latest Recorded Verification Results
### Stage 3H.2 — Knowledge Integrity & External URL Validation
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **371 tests, 371 pass, 0 fail** (`tests/stage3h2Integrity.test.ts` covers W03 discriminated resolution, disambiguation non-caching, `urlPolicy` checks, cached unsafe URL sanitization, and UI link/image hardening). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview, `1366×900` & `375×812` — **not** a physical device):
- **External links & thumbnails**: Every rendered `<a target="_blank">` used `https://` and `rel="noopener noreferrer"`; after adding `thumb.wikimedia.org` to `WIKIMEDIA_IMAGE_HOSTS`, thumbnails rendered cleanly with `referrerpolicy="no-referrer"` on `Event Horizon`, `Accretion Disk`, `General Relativity`, `Neutron Stars`, `Gravitational Waves`, and `Black hole` (via search).
- **Spoiler, expansion, continuity & mobile**: `One Piece` (`Cautious`) redacted `Void Century` (`0` DOM matches); `Black Holes` expanded `16 → 19`, preserved state across `Graph → Journey → Graph` and `Home → Explore`; mobile `375×812` had `0` horizontal overflow and `0` console errors.

### Stage 3H.1.1 — Lifecycle & Regression Hardening (committed as `ba1372c`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **366 tests, 366 pass, 0 fail** (`tests/stage3h1Reliability.test.ts` covers `activateVisit` idempotency, `A → B → A → B → A`, stale `updatePanelOpen` rejection, and W01 rules). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (production `:4173`, React `<StrictMode>` dev `:5173`, and `b70670b` baseline `:4174` — **not** a physical device):
- **`b70670b` baseline failure reproduced**: `One Piece → Black Holes (curated strip) → Back → Expand (16 → 20) → Home → Explore` restored **`Black Holes`** instead of `One Piece`.
- **Stage 3H.1.1 (`:4173` & `:5173`)**: Same `One Piece → Black Holes → Back → Expand → Home → Explore` restored **`One Piece`** (`20` nodes); `Black Holes → Ancient Egypt → Back → Expand (16 → 19) → Organize → Zoom 51% & Pan → Home → Explore` restored **`Black Holes`** (`19` nodes, `Organized` mode, exact camera transform); repeated `A → B → A → B → A` + Back/Forward + `<StrictMode>` dev checks passed with `0` unexpected console errors (1 benign `ResizeObserver loop` notice on `One Piece` at `:4173`). W01 `Cautious` check fired `0` new network requests when selecting a hidden node until `Reveal`.

### Stage 3H.1 — Spoiler Policy & Exploration Session Reliability (committed as `69944ce`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **366 tests, 366 pass, 0 fail** (`tests/stage3h1Reliability.test.ts` covers W01 & W02 regressions). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview, `1366×900` & `375×812` — **not** a physical device):
- **W01 (`One Piece` & `Black Holes`, `Cautious` / `Balanced` / `Unrestricted`)**: `Void Century` redacted in `Cautious`/`Balanced`, revealed in `Unrestricted`; clicking hidden node skips Wikipedia/image loading until `Reveal this topic` (`12 → 11` hidden); `Black Holes` unaffected by fictional spoiler rules.
- **W02 (`Black Holes → Ancient Egypt → Back → Expand/Organize/Drag → Home → Explore` & `A → B → A` mid-load)**: Restored **`Black Holes`** (`19` nodes, `Organized` mode, dragged `Singularity` position) with `0` console errors.

### Stage 3G.7.1 — Final Network Readability Polish (committed as `36feeb8`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **361 tests, 361 pass, 0 fail** (357 baseline + 4 new/updated in `tests/networkClarity.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview, emulated viewports `320×640`, `375×812`, `1366×900` — **not** a physical device):
- **Black Holes `375×812` & `1366×900` (Organized Full Network, before vs after `3G.7.1`)**:
  - `data-zoom-band="low"` (`35%` mobile, `40%` desktop) hid ordinary edge labels (`17/17` hidden at `40%` desktop; `1/17` or `0/17` at `35%` mobile depending on selection), ordinary node metadata, and unselected `+` buttons; zooming to `87%` (`data-zoom-band="high"`) restored node categories, expand controls, and `17/17` edge labels.
  - Contextual regions expanded from `3` (with broad `Related topics`) to `5` (`Astrophysics and cosmos`, `Broader concepts`, `Phenomena`, `Structure and components`, `Related theories`) via target-category delegation for `Core Topic` roots without hardcoding.
  - Deterministic AABB overlap resolution eliminated all node overlaps (`0` node-node overlaps, `0` heading-node overlaps, `0` visible edge-label overlaps, `0` center-to-center edge crossings on `375×812` and `1366×900`).
  - Root node rendered at `244×92` px (`border-2`, `21px` editorial title, `Start` badge). Expansion reached `25` nodes (`16 → 19 → 22 → 25`) and `Explore → Home → Explore` restored the graph session cleanly.
- **`320×640` (`One Piece`, `Cautious`)**: `One Piece · 16` + `Filters` fit cleanly at `320px` with zero topic-count clipping and `0` horizontal overflow; `12/16` nodes redacted as `Spoiler hidden` with `Protected topics` and `Hidden relationship` labels (`0` leaks).
- **`375×812` (`Alan Turing`, `Organize network`)**: `35%` zoom, `3` regions (`Contributions and achievements`, `Organizations`, `Important people`), `0` node-node overlaps, `0` heading-node overlaps, `0` visible edge-label overlaps, `0` edge crossings. Only benign Chromium `ResizeObserver loop` notice at desktop width.

### Stage 3G.7 — Network Clarity & Visual Organization (committed as `bd85d71`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **357 tests, 357 pass, 0 fail** (353 baseline + 4 in `tests/networkClarity.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview, emulated viewports `320×640`, `375×812`, `390×844`, `768×1024`, `1366×900` — **not** a physical device):
- **`375×812` (`Black Holes`)**: Mobile Graph header showed `Black Holes · 16 topics`; `Start` badge on `Black Holes`, `Visited` badge on `Event Horizon` after Journey visit, and all nodes at full contrast (`opacity-100`, no Full-Network dimming). `Organize network` rendered `3` `[data-graph-group-region]` regions (`Broader concepts`, `Related topics`, `Structure and components`). Dragged `Event Horizon` (`+40, +30 px`) kept exact position (`translate(278.857px, 346.143px)`) across selection, expansion (`16 → 19`), and `Explore → Home → Explore`.
- **`390×844` (`Alan Turing`, expanded `9 → 24` nodes)**: `Locate new (2)` / `Locate new (3)` (`104.57×36 px`) + `Dismiss` (`36×36 px`) worked cleanly; `Organize network` rendered `6` group regions (`Broader concepts`, `Contributions and achievements`, `Education and background`, `Organizations`, `Important people`, `Structure and components`); `0` horizontal overflow.
- **`320×640` (`One Piece`, `Cautious`)**: `Organize network` rendered `4` regions (`Creators and real-world connections`, `Locations`, `Powers and abilities`, `Protected topics`) with `12` hidden nodes & `12` hidden edges and `0` leaked titles/labels (`0` horizontal overflow; note: `· 16 topics` in the 320px top bar clipped as `· 16 topi` next to `Filters`).
- **`768×1024` (`Ancient Egypt`) & `1366×900` (`Marie Curie`, expanded `9 → 21` nodes)**: Tablet toolbar `Organize network` (`44×44`), `4` regions on `Marie Curie`, Wikidata `Evidence & Provenance` inspection, and `0` horizontal overflow verified. Only benign Chromium `ResizeObserver loop` notice on mobile viewports.

### Stage 3G.5 — Mobile Graph Experience Redesign (committed as `d79d4b2`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **353 tests, 353 pass, 0 fail** (349 baseline + 4 in `tests/mobileGraphRedesign.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview, emulated viewports `320×640`, `375×812`, `390×844`, `768×1024`, `1366×900` — **not** a physical device):
- **Before vs After (`375×812`, `Black Holes` Graph View)**:
  - Initial zoom: `38%` → **`90%`** (Focus Mode active by default on new mobile session; `View full network` expands to all `16` nodes while keeping `90%` zoom).
  - Effective node-title screen-space font size: connected `5.00 px` → **`12.60 px`** (`14 px` CSS × `0.9`); central `7.31 px` → **`17.10 px`** (`19 px` CSS × `0.9`).
  - Toolbar footprint: `351.33 × 99.33 px` (`34,899 px²`, 2 rows) → **`191.33 × 53.33 px` (`10,204 px²`, 1 row)** (`~70.8%` area reduction; 4 primary `44×44` buttons + `More graph controls` menu).
  - Collapsed bottom sheet height: `206.67 px` → **`157.67 px`**, with `toolbar.bottom` (`563.33 px`) `34.33 px` above `sheet.top` (`597.67 px`) (`0` overlap).
  - Canvas height: `645.33 px` (`0` horizontal overflow).
- **Persistence & Navigation (`375×812`)**: Manual zoom `108%` and `View full network` choice survived `Graph → Journey → Graph` and `Explore → Home → Explore` with exact node positions preserved.
- **Multi-viewport & Topics**: `320×640` (`One Piece` `Cautious` mode: `Reveal this relationship` revealed `characters` `P674` / `Portgas D. Rouge`, hidden edges `12 → 11`, 0 leaks), `390×844` (`Alan Turing`: `90%` initial zoom, short edge labels `Occupation`/`Member of`/`Notable work`, bottom sheet expand/scroll/collapse), `768×1024` (`Black Holes`: full 9-button tablet toolbar), `1366×900` (`Marie Curie`: Focus Mode off by default, docked right panel). `0` unexpected console errors (1 benign Chromium `ResizeObserver loop` notice at `390×844`).

### Stage 3G.3 & 3G.4 — Mobile UX Simplification & Relationship Presentation (committed as `35775cf`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **349 tests, 349 pass, 0 fail** (343 baseline + 6 in `tests/relationshipPresentation.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview, emulated viewports `1366×900`, `768×1024`, `375×812`, `320×640` — **not** a physical device):
- **Mobile header & fold (`375×812`)**: Mobile `<header>` reduced `56 px → 48 px` (no tagline, quick Search + compact secondary menu with `Challenges` and `New topic search`); exploration top bar `70 px → 62 px` (no duplicate title or curated-topic chip strip on `< 768 px`). Vertical distance from `main` top to first connected-topic card dropped `843.08 px → 504.42 px` on `Black Holes` (visible above `main.bottom` = `755.33 px`) and `1144.21 px → 748.67 px` on `Alan Turing`.
- **Journey redesign & relationship presentation**: `Read full summary` / `Show less` toggle verified on `Alan Turing`; contextual groups (`Education and background`, `Contributions and achievements`, `Organizations`, `Structure and components`, `Broader concepts`, etc.) and forward/inverse sentences (`Alan Turing was a member of Royal Society of London (start time: 1951-03-15).` / `Includes member`) verified; each card renders **1** consolidated `Sources & evidence` disclosure with full Wikidata P-codes, statement IDs, qualifiers, references, and source links.
- **Multi-topic & viewport coverage**: `Ancient Egypt` (`768×1024` Graph & Journey), `Marie Curie` (`1366×900` dynamic retrieval), and `One Piece` (`320×640`, `Cautious` `12` hidden cards in `Protected topics` with `0` `Sources & evidence` disclosures and `Reveal` reducing to `11`) all passed with `0` horizontal overflow and `0` console errors.
- **Continuity edge cases (`375×812`)**: `/explore?topic=black-holes → /profile → Browser Back` resumed `Black Holes`; interrupting `/explore?q=Marie%20Curie&mode=real-world` via `Home` mid-load and returning to `Explore` cleanly resolved `Marie Curie` (`8` connected topics).

### Stage 3G.1 & 3G.2 — Exploration Continuity & Performance Recovery (committed as `d2f287b`)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **343 tests, 343 pass, 0 fail** (341 baseline + 2 in `tests/explorationContinuity.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed.

**Real browser** (`http://localhost:4173` production preview vs `http://localhost:5173` dev, `375×812` emulated viewport — **not** a physical Android device):
- **Dev (`:5173`) vs Production (`:4173`) cold load**: Dev loaded `50+` unbundled ES modules (`domcontentloaded` `864 ms`, Journey interactive `1175 ms`, Journey→Graph `1391 ms`); Production loaded `5` requests (`domcontentloaded` `316 ms`, Journey interactive `422 ms`, Journey→Graph `884 ms` cold / `301 ms` warm). External Wikipedia (`3506 ms`) + Wikidata (`+1912 ms`) network requests accounted for the remaining load wait.
- **Route continuity (`One Piece`, `375×812`, `:4173`)**: `Explore → Home → Explore`, `Explore → Profile → Explore`, and `Explore → Saved → Explore` all unmounted `.react-flow` (`0` on other routes) and resumed `?topic=one-piece` with `In-Universe` + `Cautious` + `Haki` revealed, Focus Mode active, zoom `42%`, dragged `One Piece` position `(184.30, 506.49)`, and Journey trail `One Piece > Grand Line` (`19 topics discovered`). `Home → Black Holes` curated card started a fresh `Black Holes` session.
- **Interaction timings (`Black Holes`, `375×812`, `:4173`)**: Node drag `827 ms` → `503 ms`; Canvas pan `628 ms` → `523 ms`; Bottom-sheet expand `1145 ms` → `974 ms`; Graph→Journey `879 ms` → `686 ms`; `0` console errors.

### Stage 3F.4 — Final Mobile Stabilization (builds on Stage 3F.3)
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **341 tests, 341 pass, 0 fail** (333 baseline + 8 in `tests/touchGraphAndFocus.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed (existing Vite chunk-size and `react-compiler-runtime` warnings only).

**Real browser** (built-in browser pane against `http://localhost:5173`, emulated viewports — **not** a physical touch device):
| Check | Result |
|---|---|
| 768×1024, Black Holes: all 4 sidebar × drawer states | `toolbar.right = 448 <= drawer.left = 448` in both expanded (`256 px` sidebar) and collapsed (`72 px` sidebar) states; 9/9 toolbar buttons visible and clickable; `Home` link `44 px` tall; 0 horizontal overflow |
| 1366×900, Black Holes: desktop preservation | `lg:static` docked panel (`384 px`), compact controls (`Zoom in` `32×32`, `Home` `29.33 px` tall), 0 horizontal overflow |
| 320×640, One Piece: expanded bottom sheet & off-screen indicator | With spoiler notice visible, expanded bottom sheet `Collapse`/`Close` buttons measured `44×44` at `y=358.67` (unclipped, clickable); `"New branch added outside view — Focus"` appeared at `top-3` (`98 px` above toolbar, 0 overlap) |
| 375×812, Black Holes: zoom-independent expansion | Node `+` scales with zoom (`24.38×24.38` at 55%, `35.10×35.10` at 80%, `42.12×42.12` at 96%); screen-space `Expand Connections` in bottom sheet stays `173.95×44 px` at every zoom level |
| 375×812, Black Holes: mobile interactions | Single-tap opens collapsed sheet; canvas pan & node drag cause 0 accidental selections/expansions; wheel scroll inside expanded sheet moves graph `(0, 0) px`; Full-Screen, Focus Mode, and Graph↔Journey state (`19` nodes, `55%` zoom) preserved |
| Console | `0` console errors across all steps |

**Not verified / not emulable**: multi-touch pinch-zoom (`webview_browser` exposes single-pointer `page.mouse` only), physical touch device, Safari/iOS, Android Chrome, and real notch/home-indicator (`env(safe-area-inset-*)` is 0 in emulation).

### Stage 3F.3 — Touch-Friendly Graph and Mobile Experience QA
**Automated** (run after the final code edit): `node --test tests/*.test.ts` — **341 tests, 341 pass, 0 fail** (333 baseline + 8 in `tests/touchGraphAndFocus.test.ts`). `npx tsc -b` — clean; `npm run lint` (`oxlint`) — 0 warnings, 0 errors; `npm run build` — passed (existing Vite chunk-size and `react-compiler-runtime` warnings only).

**Real browser** (built-in browser pane against `http://localhost:5173`, emulated viewports — **not** a physical touch device):
| Check | Result |
|---|---|
| 1366×900, Black Holes: drag, zoom, Fit, Center on selected, Return to root | Dragged `Event Horizon` (+54, +45 px); Zoom in/out (`59%`→`71%`→`59%`); Fit (`80%`), Center on selected, Return to root (`105%`) all worked with 0 horizontal overflow |
| 1366×900, Black Holes: Focus Mode + expand + Exit Focus + Full-Screen | Focus Mode narrowed `17` topic nodes to `2` (`Black Holes`, `Event Horizon`); expanding `Event Horizon` inside Focus Mode added `3` nodes (`5` visible); Exit Focus restored all `19` nodes at exact pre-focus positions; Full-Screen hid header and showed `Exit Full Screen` (`139.10×44` px) |
| 1366×900, Black Holes: Journey ↔ Graph + Edge keyboard Tab | Inspected Evidence in Journey, switched back to Graph with `105%` zoom and exact positions preserved; `20` sequential Tab stops covered all `20` edges with 1 stop per edge (0 duplicate edge-group stops) |
| 768×1024, Black Holes: touch targets | Graph toolbar (`9` buttons) `44×44`; `ExplorationViewSwitch` `44` px tall; `TopicInfoPanel` close/back `44` px tall; node `+` button `46.2×46.2` at `105%` zoom; 0 horizontal overflow (note: header `Home` link was later updated to `min-h-11` after the initial measurement) |
| 375×812, Alan Turing: Journey Evidence + Graph Bottom Sheet + Focus + Full-Screen | Journey default (`8` connections, all `8` Evidence panels showed Wikidata P-codes, statement IDs, qualifiers, source links); Graph single-tap opened collapsed sheet (`187.17` px) → expanded (`540.41` px) with internal scroll → collapsed → closed; Focus Mode & Full-Screen worked cleanly |
| 320×640, One Piece: Cautious spoilers in Journey, Graph, Focus & Bottom Sheet | 0 horizontal overflow; Journey showed `11` hidden cards without Evidence controls and verified 2-step `Reveal`; Graph/Focus/Bottom Sheet masked all unrevealed items with 0 leaked titles/labels. Post-QA fix applied (`max-h-[min(75dvh,100%)]`) for `320×640` expanded sheet header clipping under the spoiler banner |
| Console | `0` console errors across all steps |

**Not verified**: physical touch device / real Safari iOS / Android Chrome pinch-zoom & safe-area notches (`env(safe-area-inset-*)` is 0 in emulation), and re-running the `320×640` expanded bottom-sheet check after the `max-h-[min(75dvh,100%)]` CSS fix (verified via `tsc -b`, `oxlint`, `build`, and SSR tests).

### Earlier record — Stage 3F.1 + 3F.2 — Mobile navigation and Journey View (committed as `3cf52c1`)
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

## 6. Recommended First Actions for Next Session
1. Run `git status` / `git diff` and review the uncommitted Stage 3F.3 work; commit only if the owner asks (author as the owner, no AI co-author trailer, never include `.claude/`).
2. Run `node --test tests/*.test.ts`, `npm run build`, `npm run lint` to confirm the baseline on your machine (341 tests expected).
3. Run the physical-device testing checklist in [PENDING_TASKS.md](PENDING_TASKS.md) if a touch device is available.
4. Do **not** start Stage 4.1 until the owner has accepted or requested changes to Stage 3F.3.
