# Wonder Lore Pack Guide

Wonder supports modular, source-backed **Lore Packs** for structured fictional universes and mythological traditions. Lore packs are plain TypeScript/JSON data structures—completely independent of React Flow layout coordinates—validated deterministically at load time.

---

## 1. Schema Overview (`1.0.0`)

Defined in `src/types/lorePack.ts`:

- **`metadata`** (`LorePackMetadata`)
  - `packId`: Stable lowercase slug (e.g. `one-piece`, `greek-mythology`).
  - `schemaVersion`: Must match `LORE_PACK_SCHEMA_VERSION` (`"1.0.0"`).
  - `packVersion`: Semantic version of the pack contents (e.g. `"1.0.0"`).
  - `title`, `description`, `maintainers`: Human-readable pack metadata.
  - `universeId`, `universeName`, `universeDescription`: Canonical universe identifier (Wikidata Q-ID when available, e.g. `Q16682047` for the One Piece universe). Set `isMythologicalTradition: true` for traditional mythologies.
  - `license`: `{ name, url?, attributionText }` — must specify an open license and attribution text.
  - `sources`: Non-empty array of `LoreSourceReference` entries.

- **`entities`** (`LorePackEntity[]`)
  - `id`: Stable entity ID within the pack (e.g. `monkey-d-luffy`).
  - `wikidataId` *(optional)*: Verified Wikidata Q-ID (e.g. `Q477948`). **Never guess Q-IDs** and never assign the same Q-ID to two distinct entities.
  - `name`, `aliases`: Primary display name and searchable aliases.
  - `description`: Concise, **original** summary written by the contributor.
  - `category`: One of `FictionalEntityCategory` (`Character`, `Location`, `Faction`, `Species`, `Artifact`, `Ability`, `Event`, `Mythological Entity`, `Fictional Concept`, `Creative Work`, `Unknown`).
  - `universeId`: Must match `metadata.universeId`.
  - `continuity`: Specific continuity or tradition (e.g. `Manga`, `Homeric tradition`, `Hesiodic tradition`).
  - `canonStatus`: `canon`, `adaptation-specific`, `non-canon`, `interpretive`, `not-applicable` (recommended for traditional mythology), or `unknown`.
  - `spoilerMetadata`: `{ status: 'reviewed-safe' | 'unknown' | 'contains-spoilers' | 'explicitly-marked', scopeNote? }`.
    - `unknown` means *nobody has reviewed this*. It is **not** a claim that the entry is safe, and Cautious mode hides it.
    - `reviewed-safe` means a human reviewed the entry and found no plot details at the scope described. **`scopeNote` is required** (at least 20 characters) and must say what was reviewed, e.g. "Real-world publication facts only" or "Premise-level setting only; no story events". The validator rejects `reviewed-safe` without it. A reviewed entry stays visible in Cautious mode; live Wikipedia text is *not* covered by the review, so Cautious shows the reviewed wording instead.
    - `contains-spoilers` / `explicitly-marked` always win: when sources disagree, the stricter status is kept and a review never downgrades a spoiler flag.
    - Never mark something `reviewed-safe` to make a demo look better, and never use chapter or episode numbers in a `scopeNote` claim you cannot verify.
  - `sources`: Non-empty array of supporting `LoreSourceReference` items.

- **`relationships`** (`LorePackRelationship[]`)
  - `id`: Stable unique relationship ID.
  - `sourceId`, `targetId`: Must reference existing entity IDs in the same pack.
  - `type`: Controlled `LoreRelationshipType` (`member_of`, `appears_in`, `located_in`, `possesses_ability`, `uses_artifact`, `related_to`, `part_of_event`, `created_by`, `belongs_to_universe`).
  - `label` *(optional)*: Specific display verb (e.g. `captain of`, `sails aboard`).
  - `direction`: `'outbound'`.
  - `perspective`: `'in-universe' | 'real-world' | 'mythological'`.
  - `qualifiers` *(optional)*: Array of `{ key, value }`.
  - `sources`: Non-empty array of supporting `LoreSourceReference` items.
  - `continuity`, `spoilerMetadata`.

---

## 2. Creating & Validating a Pack

1. Create a pack file under `src/data/lorePacks/` implementing `LorePack`.
2. Register a lazy loader in `localLoreProvider` (`src/services/knowledge/localLoreProvider.ts`) so the pack is only loaded when needed.
3. Validate deterministically using `validateLorePack(pack)` (`src/services/knowledge/lorePackValidator.ts`), which checks:
   - Schema version, license metadata, and pack/entity/relationship provenance.
   - Duplicate entity or relationship IDs.
   - Missing relationship source/target entities.
   - Universe ID consistency.
   - Supported relationship types.
   - Conflicting or malformed Wikidata Q-IDs.
   - Valid spoiler metadata (including the `scopeNote` rule for `reviewed-safe`).

---

## 3. Canonical Mappings & Continuity Rules

- **Verify Q-IDs**: Only add `wikidataId` when you have verified the exact Wikidata entity (e.g., `Q477948` for Monkey D. Luffy, `Q28667972` for One Piece manga). Leave `wikidataId` omitted for local-only entities.
- **Never Merge by Name**: Wonder merges local pack entities with Wikimedia entities only via verified `wikidataId` or explicit reviewed mappings—never by title matching.
- **Continuity Separation**: Keep adaptations and traditions distinct via `continuity` (e.g. `Manga` vs. `Anime adaptation`, or `Homeric tradition` vs. `Hesiodic tradition`). For mythology, avoid imposing a single universal canon (`not-applicable` or `interpretive`).

---

## 4. Copyright, Attribution & Evidence Integrity

- **Write Original Descriptions**: Do **not** copy passages from fan wikis, manga, books, or encyclopedias. Keep descriptions concise and original.
- **Never Fabricate Citations**: Do not invent chapter numbers, episode numbers, URLs, or canon claims. If a claim cannot be backed by a verifiable source reference, omit it.
- **Respect Licenses**: Provide accurate `license` metadata and `sources` for every entity and relationship.
