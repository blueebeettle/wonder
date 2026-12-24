# CLAUDE.md — Engineering Guide for Wonder

## Identity & Vision
**Wonder** (*"Follow your curiosity."*) is a zero-budget, dark-first interactive knowledge discovery platform for exploring real-world knowledge and fictional/mythological universes through interconnected topics, interactive knowledge graphs, and source-attributed topic pages.

**Workflow Roles**: The project owner collaborates with ChatGPT as product planner, architect, and independent reviewer. **Claude Code** implements approved stages, verifies against real code/tests, and reports results honestly.

---

## Tech Stack & Commands
- **Stack**: React 19, TypeScript (~7.0), Vite 8, Tailwind CSS v4, `@xyflow/react` v13, `elkjs` v0.12, `react-router-dom` v7, `lucide-react`.
- **Node**: Tested on Node.js v26.15.0 (uses native ESM + TypeScript type-stripping for `node --test`).
- **Commands**:
  - `npm run dev` — Start Vite dev server
  - `npm run build` — Run `tsc -b && vite build`
  - `npm run lint` — Run `oxlint`
  - `node --test tests/*.test.ts` — Run all deterministic Node test suites

---

## Repository Structure
- `src/pages/` — Route pages (`HomePage.tsx`, `ExplorePage.tsx`, `TrailsPage.tsx`, `SavedPage.tsx`, `ChallengesPage.tsx`, `ProfilePage.tsx`)
- `src/layouts/AppLayout.tsx` — Responsive shell with collapsible `Sidebar.tsx`
- `src/components/graph/` — `KnowledgeGraphCanvas.tsx`, `TopicGraphNode.tsx`, `TopicGraphEdge.tsx`, `TopicInfoPanel.tsx`
- `src/components/TopicLookupRecovery.tsx` — Failed-lookup recovery screen (Edit search primary; Retry only for temporary failures)
- `src/components/MobileBottomNav.tsx`, `navItems.ts`, `ExplorationViewSwitch.tsx`, `src/components/journey/JourneyView.tsx` — mobile bottom navigation, the Graph/Journey switch and the Journey view (Stage 3F). Shared with the graph panel: `graph/SourceAttribution.tsx`, `graph/TopicDetailParts.tsx`, `graph/RelationshipEvidence.tsx`, `graph/modeBadge.ts`
- `src/hooks/useExplorationView.ts`, `useExplorationSession.ts`, `src/contexts/ExplorationSessionContext.tsx`, `src/utils/explorationView.ts`, `src/utils/graphCamera.ts`, `src/utils/groupedGraphLayout.ts`, `src/utils/journeyTrail.ts`, `src/utils/graphFocus.ts`, `src/services/knowledge/journeyModel.ts`, `relationshipPresentation.ts`, `topicPresentation.ts` — view preference, in-app session continuity, readable mobile camera, deterministic grouped network layout, Journey trail, Focus Mode, Journey data model, deterministic relationship presentation/grouping, and shared topic-presentation rules (pure and unit-tested)
- `src/services/knowledge/` — Unified knowledge engine (providers, resolver, classifier, relationship extractor, merger, filters, spoiler policy, lore validator)
- `src/data/` — Curated seed topics (`topics.ts`), curated graphs (`graphs.ts`), bundled lore packs (`lorePacks/onePiecePack.ts`, `lorePacks/greekMythologyPack.ts`)
- `src/utils/` — `elkLayout.ts` (initial radial layout), `incrementalLayout.ts` (branch expansion & collision avoidance), `edgeRouting.ts` (node-aware edge/label geometry), `zoomLabelPolicy.ts` (semantic zoom), `graphAccessibility.ts` (spoiler-safe aria-labels)
- `src/types/` — `discovery.ts`, `graph.ts`, `knowledge.ts`, `lorePack.ts`
- `tests/` — Deterministic unit & SSR component regression tests (`*.test.ts`)
- `docs/` — Project documentation (`LORE_PACKS.md` plus handover docs listed below)

---

## Architectural Conventions & Standards
- **Unified Resolution**: Curated topics, live Wikipedia/Wikidata searches, and lore pack entities all flow through `buildUnifiedTopicDataset`, `resolveNodeIdentityAndDetails`, and `applyAsyncExpansionResult`. Curated data is an offline-capable seed, not a closed sandbox.
- **Canonical Identity**: Never merge entities by title alone. Use verified Wikidata Q-IDs (`CURATED_TO_WIKIDATA_ALIAS` in `graphIdentity.ts`), `lore:` IDs, or `wiki:` IDs. Keep manga, anime, franchise, and narrative universe entities distinct.
- **Knowledge Accuracy**: Never fabricate facts, Q-IDs, citations, or image licenses. Keep real-world, fictional, mythological, creative-work, and unknown classifications distinct. Preserve continuity-specific claims (`continuity` in `buildRelationshipEdgeId`) and per-source provenance (`summarySource`, `entitySource`, `loreSource`).
- **Perspective & Grouping**: Real-World / In-Universe filtering goes through `perspectiveResolver.ts` (unknown stays unknown, never silently real-world). Equivalent relationship claims are grouped only for display (`relationshipGrouping.ts`) and every original claim is preserved. `reviewed-safe` spoiler status needs a human review note — never add it for convenience.
- **Spoiler Protection**: Enforce `shouldHideSpoiler` (`cautious`, `balanced`, `unrestricted`) consistently across search suggestions (titles for explicit spoilers, thumbnails, descriptions), central/connected/expanded nodes, `Connected in Graph`, edges, tooltips, and `aria-label`s. Never downgrade `contains-spoilers` / `explicitly-marked` to `unknown`.
- **Exploration Views (Graph / Journey)**: `ExploreWorkspace` is the single owner of exploration state; Graph and Journey are two presentations of it. They share nodes/edges, selection, expansion state and in-flight requests, filters, spoiler policy and reveals, lazy details and cached-knowledge freshness. Journey owns no knowledge state and makes no requests: its data comes from `journeyModel.ts` (built on `buildConnectedEntries`, the filtered graph and the hidden-id sets) and `resolveTopicPresentation` (shared with the info panel). The canvas is mounted the first time Graph is shown and afterwards only parked (`invisible` + `inert` + `aria-hidden`), never unmounted by a switch, so node positions and the camera survive. Default: Journey below 768px, Graph at 768px and up; an explicit choice is stored per viewport class under `wonder.explorationView` (validated, versioned; no existing key changed).
- **Design System ("Quiet Exploration")**: Charcoal backgrounds (`#101114`, `#12151B`, `#14171D`), surface `#191B21`, warm off-white text `#F0EFEA`/`#F2EFE9`, muted secondary `#999BA5`/`#9CA3AF`, violet `#A78BFA`/`#8B7CF6` and cyan `#67D9E8`/`#38BDF8` accents, restrained borders, no loud gradients or AI-dashboard clutter.
- **Testing**: Run `node --test tests/*.test.ts`, `npm run build`, and `npm run lint` after edits (371 tests in 23 files at Stage 3H.2). Never claim tests passed unless actually executed after your final edit.

---

## Permanent Constraints
1. **₹0 / \$0 additional expenditure** — no paid APIs, billing-dependent services, or backend/auth without explicit owner approval.
2. Preserve existing working functionality; do not unnecessarily rewrite architecture.
3. Preserve distinctions between real-world facts, fictional lore, mythology, interpretation, and unknown status.
4. Complete **only** the requested stage; ask before major architectural or product changes.
5. Report limitations and unresolved issues honestly.

---

## Current Status & Documentation
- **Latest completed stage**: **Stage 3H.2 — Knowledge Integrity and External URL Validation** (W03 & W10 implemented and verified, uncommitted on `main` over `ba1372c`). Stage 3H.1.1 is committed as `ba1372c`, Stage 3H.1 as `69944ce`, README redesign as `b70670b`, Stage 3G.7.1 as `36feeb8`, Stage 3G.7 as `bd85d71`, Stage 3G.5 as `d79d4b2`, Stage 3G.3–3G.4 as `35775cf`, Stage 3F.3–3G.2 as `d2f287b`, Stage 3F.1–3F.2 as `3cf52c1`, and Stage 3E as `d218b8a`.
- **Immediate next task**: owner review / commit decision for Stage 3H.2 (see [docs/PENDING_TASKS.md](docs/PENDING_TASKS.md)). Do not start Wonder Reader or unrelated features unprompted.
- **Detailed docs**:
  - [docs/HANDOVER.md](docs/HANDOVER.md) — Git state, setup, and recommended first actions
  - [docs/PENDING_TASKS.md](docs/PENDING_TASKS.md) — QA correction status, behaviour changes, and known limitations
  - [docs/ROADMAP.md](docs/ROADMAP.md) — Ordered future stages (3E through Stage 7)
  - [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Technical reference of the current codebase
  - [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) — Product vision, pillars, and design philosophy
  - [docs/DEVELOPMENT_HISTORY.md](docs/DEVELOPMENT_HISTORY.md) — Stage-by-stage history through the Browser QA Corrections
  - [docs/LORE_PACKS.md](docs/LORE_PACKS.md) — Lore pack schema & contributor guide
