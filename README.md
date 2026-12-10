# Wonder

> **Follow your curiosity.**

Wonder is an interactive knowledge discovery platform for exploring real-world topics, fictional universes, and mythological traditions through connected concepts and source-backed relationships.

## Features

- **Live Knowledge Search**: Debounced Wikipedia search in Real World mode and combined Lore Pack + Wikipedia search in Fictional Worlds mode.
- **Interactive Knowledge Graph**: Powered by `@xyflow/react` and `elkjs`, with incremental outward branch expansion, collision avoidance, parallel relationship curves, and edge inspection.
- **Universe-Aware Lore Packs**: Validated, source-backed local lore packs (`One Piece`, `Greek Mythology`) with explicit perspectives (`Real-World`, `In-Universe`, `Mythological`), category filters, and best-effort spoiler policies (`Cautious`, `Balanced`, `Unrestricted`).
- **Dual Source Attribution**: Preserves separate provenance for Wikipedia summaries (`CC BY-SA 4.0`), Wikidata claims (`CC0 1.0`), per-image Wikimedia Commons licenses, and local lore packs.

## Development

```bash
npm install
npm run dev
```

### Verification

```bash
npm run build
npm run lint
node --test tests/*.test.ts
```

See [docs/LORE_PACKS.md](docs/LORE_PACKS.md) for contributor guidelines on creating and validating lore packs.
