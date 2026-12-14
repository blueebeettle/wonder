<p align="center">
  <img src="public/favicon.svg" alt="Wonder logo" width="68" height="68" />
</p>

<h1 align="center">Wonder</h1>

<p align="center">
  <strong>Follow your curiosity.</strong>
</p>

<p align="center">
  An interactive knowledge discovery platform for exploring real-world subjects, fictional universes, and mythological traditions through connected concepts, readable relationships, and source-attributed topic views.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=101114" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 7.0" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
</p>

<p align="center">
  <a href="#what-is-wonder">What is Wonder?</a> ·
  <a href="#see-wonder-in-action">Screenshots</a> ·
  <a href="#key-features">Features</a> ·
  <a href="#how-wonder-works">How It Works</a> ·
  <a href="#architecture-overview">Architecture</a> ·
  <a href="#engineering-behind-wonder">Engineering</a> ·
  <a href="#getting-started">Getting Started</a> ·
  <a href="#development-roadmap">Roadmap</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

## What is Wonder?

**Wonder** helps you explore how ideas, people, discoveries, and fictional worlds connect to one another.

Instead of reading a single encyclopedia article in isolation and opening dozens of browser tabs, Wonder lets you start with any topic and branch outward—either visually on an **interactive knowledge graph** or step-by-step in a calm, topic-first **Journey View**—while keeping every claim tied to its underlying source.

---

## Why Wonder?

Conventional search engines and encyclopedias are built around **finding one answer** or **reading one page at a time**. They rarely make it easy to see the bigger picture: how a scientific phenomenon relates to a mathematical theory, who discovered it, or where a fictional concept belongs in a story's universe.

Wonder is designed around three core principles:

- **Discover** — Search live topics, explore curated starting points, or jump straight into something unexpected with *Take Me Somewhere*.
- **Understand** — Read concise, source-attributed summaries alongside entity classifications, structured facts, and relationship evidence.
- **Connect** — Expand topics multi-level, switch seamlessly between visual networks and guided reading, and organize complex graphs into meaningful thematic groups.

---

## See Wonder in Action

### Homepage & Discovery
Search across Real World or Fictional Worlds, pick a curated starting point, or launch a random exploration.

![Wonder homepage showing search, exploration mode selector, and curated discovery cards](docs/assets/screenshots/home.png)

### Interactive Knowledge Graph
Select any topic to inspect its summary, structured facts, and connections while keeping the surrounding network in view.

![Wonder Knowledge Graph showing Black Holes with Event Horizon selected and the topic details panel open](docs/assets/screenshots/graph-focus.png)

### Organized Full Network Mode
Group discovered concepts into contextual regions (*Structure and components*, *Phenomena*, *Related theories*, *Astrophysics and cosmos*, *Broader concepts*) with semantic zoom that hides visual clutter at overview scale.

![Wonder Organized Full Network mode grouping Black Holes into five contextual regions](docs/assets/screenshots/graph-organized.png)

### Journey View
Explore topics sequentially in a readable, card-based layout with contextual relationship sentences and consolidated source evidence.

![Wonder Journey View showing Alan Turing with contextual groups and source-backed relationships](docs/assets/screenshots/journey-view.png)

### Fictional Worlds & Perspective Controls
Separate real-world creator facts from in-universe lore and adjust spoiler protection without altering the underlying graph.

![Wonder Fictional Worlds exploration of One Piece with perspective, spoiler, and category filters](docs/assets/screenshots/fictional-worlds.png)

### Mobile Experience
Focus-first mobile graph camera, compact single-row controls, bottom navigation, and a collapsible topic sheet designed for narrow screens.

![Wonder mobile Graph View at 375x812 showing Focus Mode, floating controls, and collapsed bottom sheet](docs/assets/screenshots/mobile-experience.png)

---

## Key Features

- **Interactive Knowledge Graphs**: Pan, zoom, drag nodes manually, fit the network, return to root, center on the active topic, or enter full-screen graph mode.
- **Dynamic Topic Discovery**: Search live Wikipedia articles in Real World mode, or combine bundled lore packs with live lookup in Fictional Worlds mode, with structured recovery for disambiguations, misspellings, and offline states.
- **Multi-Level Knowledge Exploration**: Expand any topic outward to uncover new branches without losing existing node positions or resetting your camera.
- **Journey View & Graph View**: Switch freely between a visual network and a linear, topic-first exploration stream—both powered by the exact same workspace state.
- **Focus Mode & Full Network Mode**: Isolate the selected topic and its immediate connections to reduce visual noise, or view the entire discovered network at once.
- **Persistent Contextual Organization**: Activate *Organize network* to arrange topics into semantic regions; newly expanded topics automatically join existing groups or form new ones without disrupting manually dragged nodes.
- **Real World & Fictional Worlds**: Keep scientific, historical, and cultural-work facts distinct from in-universe characters, locations, factions, abilities, and mythological traditions.
- **Best-Effort Spoiler Protection**: Choose between `Cautious`, `Balanced`, and `Unrestricted` spoiler policies, with per-item *Reveal* controls that keep hidden titles, descriptions, and relationships redacted until you decide to view them.
- **Human-Readable Relationship Presentation**: Translates raw Wikidata properties and relationship directions into clear labels and short contextual sentences (with conservative fallbacks for unknown properties).
- **Source Attribution & Evidence Inspection**: Inspect original property IDs, statement IDs, qualifiers, references, Wikimedia image licences, and content provenance directly from both Graph and Journey views.
- **Exploration Session Continuity**: Navigate to Home, Profile, or other tabs and return to Explore without losing discovered nodes, layout mode, filters, Journey trail, or camera state.
- **Persistent Local Knowledge Caching**: Stores retrieved Wikipedia summaries, search results, and Wikidata entities in IndexedDB (with a bounded 50 MiB budget and LRU eviction) so previously explored knowledge remains accessible when live sources fail.
- **Responsive Desktop, Tablet & Mobile Experience**: Adapts from a collapsible sidebar and docked inspector panel on desktop to a tablet drawer and a mobile shell with bottom navigation, 44 px touch targets, and a collapsible topic sheet.

---

## How Wonder Works

A typical exploration flows smoothly between reading and visual mapping:

```text
Black Holes
  ├── bounded by ──▶ Event Horizon ──▶ Photon Sphere / Singularity
  ├── predicted by ─▶ General Relativity ──▶ Albert Einstein / Spacetime
  └── evaporates via ▶ Hawking Radiation
```

1. **Start from a topic** via search or a curated card. Wonder resolves its summary, classification, and initial connections.
2. **Explore in Journey or Graph**:
   - In **Journey View**, browse a concise summary preview, expand the full summary if you want more context, and inspect grouped connected-topic cards with consolidated *Sources & evidence* disclosures.
   - In **Graph View**, tap a node to inspect it, zoom in to reveal detailed edge labels, or toggle **Focus Mode** / **Organize network** to clarify dense networks.
3. **Expand outward**: Expanding `Event Horizon` or `General Relativity` fetches additional source-backed relationships, preserves your current camera and manually moved nodes, and notifies you if new nodes appear off-screen.

```mermaid
flowchart LR
  Start["Pick a Topic or Search"] --> Resolve["Resolve Identity, Summary & Claims"]
  Resolve --> Explore{"Choose View"}
  Explore -->|Visual| Graph["Graph View (Focus / Full Network / Organized)"]
  Explore -->|Sequential| Journey["Journey View (Grouped Cards & Evidence)"]
  Graph <-->|Shared State| Journey
  Graph --> Expand["Expand Connections"]
  Journey --> Expand
  Expand --> Resolve
```

---

## Knowledge Sources and Accuracy

Wonder separates **where knowledge comes from** from **how it is presented**, and surfaces provenance honestly:

| Source / Mechanism | Role in Wonder | Attribution & Notes |
|---|---|---|
| **Wikipedia** | Concise topic summaries, search suggestions, and Wikimedia Commons thumbnail metadata | Text attributed under `CC BY-SA 4.0` with revision links; image licences are verified before display |
| **Wikidata** | Structured claims, entity classifications, qualifiers, references, and relationship extraction | Structured statements attributed under `CC0 1.0` |
| **Curated Knowledge** | Offline-capable seed graphs (`Black Holes`, `One Piece`) and fallback alternatives | Local seed datasets bundled with the app |
| **Bundled Lore Packs** | Validated multi-level fictional & mythological packs (`One Piece`, `Greek Mythology`) | Lazy-loaded local packs with continuity labels and editorial `reviewed-safe` notes |
| **Entity Classification** | Keeps `real-world`, `fictional`, `mythological`, `creative-work`, and `unknown` distinct | Conservative by design: unknown entities are never silently promoted to verified categories |
| **Relationship Evidence** | Preserves original property IDs, statement IDs, qualifiers, and references when grouping claims | Every card and edge inspector exposes the underlying claims |
| **Spoiler Protection** | Redacts sensitive or unreviewed content across search, nodes, edges, panels, and accessibility labels | Client-side best-effort policy (`Cautious`, `Balanced`, `Unrestricted`); not a chapter/episode filter |

> **Important accuracy note:** Source-backed information from Wikipedia, Wikidata, or bundled lore packs is **not** independently fact-checked by Wonder. Wonder does not guarantee complete knowledge coverage, universal factual accuracy, or spoiler-free exploration.

---

## Technology Stack

| Purpose | Technology | Details |
|---|---|---|
| **Frontend** | React `19.3.1` | Component UI, hooks, and ref-backed session continuity |
| **Language** | TypeScript `~7.0.2` | Strict type-checking across app and engine modules |
| **Styling** | Tailwind CSS `^4.3.5` | Utility-first styling (`@tailwindcss/vite`) and responsive layout |
| **Graph Visualization** | `@xyflow/react` `^13.0.3` | Interactive canvas, custom nodes/edges, zoom/pan/drag |
| **Graph Layout** | `elkjs` `^0.12.2` + custom layout utils | Initial ELK radial layout, incremental expansion, deterministic sector organization |
| **Icons** | `lucide-react` `^1.89.0` | Consistent UI iconography |
| **Routing** | `react-router-dom` `^7.18.7` | Client-side routes (`/`, `/explore`, `/trails`, `/saved`, `/challenges`, `/profile`) |
| **Local Storage & Caching** | IndexedDB + `localStorage` | Persistent 50 MiB knowledge cache and user preference storage |
| **Knowledge Providers** | Wikipedia Action/REST API & Wikidata API | Client-side `fetch` retrieval with caching and stale-data fallback |
| **Build Tooling** | Vite `^8.4.0` | Dev server, production bundling, and preview server |
| **Linting & Testing** | `oxlint` `^1.94.0` & Node.js `node --test` | Fast static linting and native TypeScript ESM test suites |

---

## Architecture Overview

Wonder uses a **single-workspace architecture**: `ExploreWorkspace` owns all exploration state, so switching between Graph View and Journey View—or navigating between app routes—never duplicates knowledge requests or splits state.

```mermaid
flowchart TB
  UI["App Shell & Pages (Home, Explore, Profile)"] --> Session["ExplorationSessionContext (In-App Session Continuity)"]
  Session --> Workspace["ExploreWorkspace (Single State Owner)"]
  Workspace --> Engine["Knowledge Engine (Identity, Classification, Perspective, Spoilers, Relationship Presentation)"]
  Engine --> Providers["Providers: Wikipedia, Wikidata, Curated Seeds, Lore Packs"]
  Providers <--> Cache["IndexedDB Knowledge Cache (Memory -> Disk -> Live API)"]
  Workspace --> Graph["KnowledgeGraphCanvas (ELK, Incremental, Organized Layout)"]
  Workspace --> Journey["JourneyView (Topic Preview, Grouped Cards, Evidence)"]
```

For deeper technical details—including file-by-file module responsibilities, caching invariants, edge routing, and spoiler-redaction rules—see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Engineering Behind Wonder

Beyond being a knowledge discovery tool, Wonder is a practical exploration of **system design, software architecture, and software engineering principles** under strict client-side and zero-cost constraints. Each subsystem balances clarity, correctness, and user experience against explicit trade-offs:

- **Modular architecture**: Pure domain services (identity resolution, classification, presentation, layout geometry, and policy enforcement) are isolated from React UI components so core logic can execute and be verified directly in Node.js without a browser DOM.
- **Provider abstraction**: A typed `KnowledgeProvider` contract and structured `KnowledgeProviderError` taxonomy decouple retrieval from presentation, allowing live Wikimedia APIs, curated seeds, and local lore packs to flow through one unified pipeline.
- **Canonical entity resolution**: Concepts are reconciled by verified Wikidata Q-IDs, `wiki:` IDs, or `lore:` IDs—never by title matching alone—preventing cultural works from collapsing into in-universe entities, at the trade-off of requiring explicit alias curation for ambiguous seeds.
- **Persistent caching, TTL & eviction**: A tiered `Memory → IndexedDB → Live API` cache (24 h for search results, 7 d for summaries and entities) with a 50 MiB storage budget and LRU eviction keeps explored knowledge usable during transient failures without a backend database.
- **Concurrency & request cancellation**: Shared in-flight request deduplication, `AbortSignal` propagation, monotonic session generation guards, and per-node expansion locks prevent duplicate network calls and stop stale async results from contaminating a newer exploration.
- **Fault tolerance**: Failed or malformed responses are never cached; stale saved records act as an explicit fallback on timeouts or upstream errors, and IndexedDB failures degrade gracefully to in-memory operation.
- **Shared application state**: `ExploreWorkspace` and `ExplorationSessionContext` maintain a single source of truth across Graph View, Journey View, and route transitions—unmounting React Flow when leaving Explore to free memory while preserving positions, camera, filters, and layout mode.
- **Incremental graph layout**: An initial ELK radial layout is paired with collision-aware outward branch placement and persistent organized sector placement, trading global re-optimization on every expansion for spatial stability and zero drift on manually dragged nodes.
- **Spoiler policy enforcement**: Centralized `shouldHideSpoiler` redaction runs on filtered graph data prior to rendering, keeping titles, summaries, relationships, evidence, and accessibility labels consistent while accepting client-side best-effort visibility rather than server-side chapter filtering.
- **Automated testing**: Deterministic unit and SSR component regression suites run directly via Node's built-in `node --test` runner with native TypeScript stripping, verifying caching invariants, redaction rules, routing geometry, and layout determinism with zero extra test dependencies.
- **Zero-cost architectural constraints**: Running entirely in the browser against public Wikimedia APIs eliminates server hosting and billing overhead, trading away cross-device persistence and guaranteed third-party rate limits.

---

## Getting Started

### Prerequisites

- **Node.js**: `v26.x` (developed and tested on `v26.15.0`, used for native TypeScript stripping in `node --test`)
- **npm**: included with Node.js

No environment variables, API keys, or backend services are required.

### Installation & Local Development

```bash
# Clone the repository
git clone https://github.com/blueebeettle/wonder.git
cd wonder

# Install dependencies
npm install

# Start the development server
npm run dev
```

### Build, Preview, Lint & Test

```bash
# Type-check and build for production
npm run build

# Preview the production build locally
npm run preview

# Run the automated test suite
node --test tests/*.test.ts

# Run the linter
npm run lint
```

---

## Project Structure

```text
wonder/
├── docs/                   # Architecture, roadmap, lore-pack guide, and README screenshots
├── public/                 # Static brand assets (favicon and icon sprite)
├── src/
│   ├── components/         # UI, graph canvas/nodes/edges, Journey view, and shared detail panels
│   ├── contexts/           # In-app exploration session context provider
│   ├── data/               # Curated topic seeds and lazy-loaded lore packs
│   ├── hooks/              # Session, view-preference, and localStorage hooks
│   ├── layouts/            # Responsive app shell (desktop sidebar, mobile header & bottom nav)
│   ├── pages/              # Route pages (Home, Explore, Trails, Saved, Challenges, Profile)
│   ├── services/knowledge/ # Providers, caching, identity resolution, classification, spoilers, presentation
│   ├── types/              # TypeScript interfaces for graph, knowledge, discovery, and lore packs
│   └── utils/              # ELK layout, incremental placement, grouped sectors, edge routing, semantic zoom
├── tests/                  # Deterministic unit and SSR regression test suites
├── CLAUDE.md               # Engineering conventions and permanent project constraints
└── package.json            # Dependencies and npm scripts
```

---

## Privacy and Operating Model

- **Client-side only**: Wonder runs entirely in your browser with no backend server, user accounts, or analytics tracking.
- **Local storage**: User preferences (spoiler policy, exploration mode, view preference, sidebar state) are stored in `localStorage`, and retrieved knowledge is cached locally in IndexedDB. You can inspect cache size and clear stored knowledge anytime from the **Profile** page.
- **External requests**: Searching or expanding live topics sends requests directly from your browser to public Wikimedia endpoints (Wikipedia and Wikidata).
- **Zero-cost goal**: Wonder is built to operate without paid APIs or hosting fees, though availability and rate limits of third-party public APIs remain outside Wonder's control.

---

## Development Roadmap

### Implemented
- Interactive Knowledge Graph (`@xyflow/react` + `elkjs`) with incremental expansion, node-aware edge routing, semantic zoom, Focus Mode, Full-Screen mode, and persistent contextual organization
- Journey View with grouped connected-topic cards, summary previews, and consolidated evidence disclosures
- Unified Real World & Fictional Worlds knowledge pipeline with curated seeds and bundled lore packs (`One Piece`, `Greek Mythology`)
- Best-effort spoiler protection (`Cautious`, `Balanced`, `Unrestricted`), perspective filters, and source/licence attribution
- Persistent IndexedDB knowledge caching with offline fallback and in-app session continuity across routes
- Responsive desktop, tablet, and mobile navigation shell

### Planned
- **Detailed In-App Articles & Wonder Reader**: Structured full-article retrieval and an immersive reading workspace with connected concept navigation
- **Timelines & Richer Structured Views**: Chronological timelines and structured knowledge views derived from verified Wikidata qualifiers and dates
- **Persistent Exploration Trails & Bookmarks**: Functional **My Trails** and **Saved** collections (currently honest placeholder views)
- **Optional AI-Assisted Exploration**: Strictly optional enhancements that preserve full functionality without AI or paid APIs
- **Performance & Deployment**: Bundle code-splitting, end-to-end automation, and static deployment optimization

See [docs/ROADMAP.md](docs/ROADMAP.md) for the complete stage-by-stage roadmap.

---

## Contributing

Contributions, feedback, and curiosity are welcome.

- **Report bugs or suggest improvements**: Open an issue with clear steps to reproduce, viewport size (desktop/mobile), and topic tested.
- **Improve documentation or knowledge presentation**: Clarity fixes in `README.md`, `docs/`, or relationship presentation templates are always appreciated.
- **Contribute lore packs**: Follow the schema and review guidelines in [docs/LORE_PACKS.md](docs/LORE_PACKS.md) to ensure continuity accuracy and spoiler safety.
- **Submit code**:
  1. Fork the repository and create a feature branch.
  2. Keep changes focused and preserve existing knowledge safety and attribution rules.
  3. Verify locally with `npm run build`, `npm run lint`, and `node --test tests/*.test.ts`.
  4. Open a pull request describing what changed and how it was verified.

---

## License and Acknowledgements

Application source code licensing is distinct from third-party knowledge sources, media assets, and open-source dependencies:

- **Application Source Code**: No `LICENSE` file is currently present in this repository. All rights remain reserved by the repository owner until an explicit open-source license is added.
- **Third-Party Knowledge & Media Content**: Live topic summaries and metadata are retrieved from [Wikipedia](https://www.wikipedia.org/) (`CC BY-SA 4.0`), structured statements from [Wikidata](https://www.wikidata.org/) (`CC0 1.0`), and verified thumbnails from [Wikimedia Commons](https://commons.wikimedia.org/) under each asset's individual licence.
- **Open-Source Libraries**: Built with [React](https://react.dev/), [React Flow](https://reactflow.dev/), [ELK (`elkjs`)](https://github.com/kieler/elkjs), [React Router](https://reactrouter.com/), [Tailwind CSS](https://tailwindcss.com/), [Vite](https://vite.dev/), [oxlint](https://oxc.rs/), and [Lucide](https://lucide.dev/), each governed by its respective open-source license.

---

<p align="center">
  <em>Follow your curiosity.</em>
</p>
