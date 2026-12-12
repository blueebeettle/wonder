# Wonder — Project Overview

**Wonder** (*"Follow your curiosity."*) is an interactive knowledge discovery platform that lets curious learners explore both **Real World** subjects and **Fictional Worlds / Mythological traditions** through connected concepts, interactive knowledge graphs, and source-attributed topic pages.

---

## 1. Vision, Target Users & Philosophy
- **Vision**: Make curiosity-driven exploration feel calm, verifiable, and interconnected—bridging encyclopedic knowledge, structured facts, and fictional worldbuilding without algorithmic noise or paid walls.
- **Target Users**: Self-directed learners, researchers, students, and fiction/mythology enthusiasts who want to trace how concepts, creators, works, and lore connect.
- **Three Pillars**:
  1. **Discover** — Search live Wikipedia, curated offline seeds, and structured lore packs, or jump in with *"Take Me Somewhere"*.
  2. **Understand** — Read concise, source-attributed summaries alongside structured Wikidata claims, classifications, and continuity/canon context.
  3. **Connect** — Expand concepts progressively on an interactive knowledge graph with multi-level branching and relationship inspection.

---

## 2. Real World vs. Fictional Worlds
- **Real World Mode**: Explores science, history, people, places, and cultural works (e.g. *Artificial Intelligence*, *Black Holes*, *Ancient Egypt*, *The Ocean*, *Alan Turing*). Creative works (such as *One Piece* the manga) are classified as real-world cultural objects while keeping in-universe entities distinct.
- **Fictional Worlds Mode**: Explores characters, locations, factions, artifacts, abilities, and mythological traditions (*One Piece*, *Greek Mythology*, *Gandalf*, *Zeus*), with universe context, continuity labels (`Manga`, `Classical Greek tradition`, `Homeric tradition`), and perspective separation (`All`, `In-Universe`, `Real-World`, `Mythological`).

---

## 3. Core Implemented Features
- **Interactive Knowledge Graph (`ExplorePage.tsx`)**: React Flow canvas with ELK initial radial layout, incremental collision-free branch expansion, node selection, relationship edge inspection, manual drag/zoom/pan, `Fit to View`, `Reorganize Graph`, and `Reset Exploration` (with confirmation).
- **Unified Knowledge Engine**: Curated seed topics, live Wikipedia summaries, Wikidata structured claims/relationships, and bundled Lore Packs (`One Piece`, `Greek Mythology`) resolve through one unified pipeline.
- **Source Attribution & Image Licensing**: Wikipedia summaries (`CC BY-SA 4.0` + revision ID), Wikidata statements (`CC0 1.0`), lore pack citations, and per-image Wikimedia license checks are tracked separately; unverified image licenses are omitted rather than assumed.
- **Universe, Perspective & Category Filters**: Compact context bar showing universe link, category buckets (`Characters`, `Locations`, `Factions`, `Abilities`, `Artifacts`, etc.), and perspective filters without mutating underlying graph data or node positions.
- **Best-Effort Spoiler Policies (`Cautious`, `Balanced`, `Unrestricted`)**: Persisted in `localStorage` (`rh.spoilerPolicy`); protects titles (for explicit spoilers in search), summaries, thumbnails, nodes, `Connected in Graph`, edges, and accessible labels, with isolated per-item `Reveal` controls.

---

## 4. Design Philosophy ("Quiet Exploration")
- **Palette**: Deep charcoal backgrounds (`#101114`, `#12151B`, `#14171D`), elevated surface `#191B21`, warm off-white text (`#F0EFEA` / `#F2EFE9`), muted secondary text (`#999BA5` / `#9CA3AF`), muted violet (`#A78BFA` / `#8B7CF6`) and cyan (`#67D9E8` / `#38BDF8`) accents.
- **Typography & Craft**: Editorial serif display headings (`font-editorial`), crisp sans body, subtle 1px translucent borders, restrained shadows, no excessive glows or generic AI-dashboard chrome, and `prefers-reduced-motion` support.
- **Responsive Behaviour**: Collapsible sidebar from `768px`; below that a bottom navigation bar (Home, Explore, My Trails, Saved, Profile) with Challenges in a slide-over drawer, safe-area padding, 44 px touch targets and a collapsible Filters disclosure. Exploration has two views of the same workspace: **Journey** (one topic at a time, default below 768 px) and **Graph** (default from 768 px); the choice is remembered per screen class. *(A touch-friendly Graph View is planned for Stage 3F.3.)*

---

## 5. Planned & Intentionally Deferred Features
- **Planned**: touch-friendly graph (Stage 3F.3), **Wonder Reader** full-article reading workspace & connected reading (Stages 4.1–4.3), timelines (Stage 4.4), functional **My Trails** and **Saved** collections (Stage 5 — currently honest empty states in `TrailsPage.tsx` and `SavedPage.tsx`), and strictly optional AI enhancement (Stage 6).
- **Intentionally Excluded / Deferred**: Backend servers, user authentication, paid APIs, unauthorized fan-wiki scraping, and automatic spoiler-free guarantees.
