import type {
  ContentMode,
  EntityClassification,
  FictionalEntityMetadata,
  FictionalUniverse,
  KnowledgeRelationship,
  KnowledgeSearchResult,
  KnowledgeSource,
  KnowledgeTopic,
  SpoilerStatus,
} from '../../types/knowledge.ts';
import type {
  LorePack,
  LorePackEntity,
  LorePackRelationship,
  LoreRelationshipType,
} from '../../types/lorePack.ts';
import {
  KnowledgeProviderError,
  type KnowledgeProvider,
  type KnowledgeRequestOptions,
  type KnowledgeSearchOptions,
  type ProviderCapabilities,
  type ProviderLicenseInfo,
} from './KnowledgeProvider.ts';
import { validateLorePack } from './lorePackValidator.ts';

export const LORE_RELATIONSHIP_LABELS: Record<LoreRelationshipType, string> = {
  member_of: 'member of',
  appears_in: 'appears in',
  located_in: 'located in',
  possesses_ability: 'possesses ability',
  uses_artifact: 'uses artifact',
  related_to: 'related to',
  part_of_event: 'part of event',
  created_by: 'created by',
  belongs_to_universe: 'belongs to universe',
};

export interface LoreResolvedBundle {
  pack: LorePack;
  entity: LorePackEntity;
  topic: KnowledgeTopic;
  fictionalMeta: FictionalEntityMetadata;
  universe: FictionalUniverse;
  relationships: Array<{
    relationship: KnowledgeRelationship;
    perspective: LorePackRelationship['perspective'];
    targetEntity: LorePackEntity;
    continuity: string;
    spoilerStatus: SpoilerStatus;
  }>;
}

function mapCategoryToContentMode(
  entity: LorePackEntity,
  pack: LorePack
): { mode: ContentMode; classification: EntityClassification } {
  if (entity.category === 'Creative Work') {
    return { mode: 'real-world', classification: 'fictional-work' };
  }
  if (
    entity.category === 'Mythological Entity' ||
    pack.metadata.isMythologicalTradition
  ) {
    return { mode: 'fictional', classification: 'mythological' };
  }
  return { mode: 'fictional', classification: 'fictional-entity' };
}

function toKnowledgeSource(
  pack: LorePack,
  entityOrRelSources: LorePackEntity['sources']
): KnowledgeSource {
  const first = entityOrRelSources[0] ?? pack.metadata.sources[0];
  return {
    id: `lore-pack:${pack.metadata.packId}:${first.id}`,
    provider: 'lore-pack',
    title: `${pack.metadata.title} — ${first.title}`,
    url: first.url,
    retrievedAt: first.accessedAt ?? '2026-12-10T00:00:00.000Z',
    license: pack.metadata.license.name,
    licenseUrl: pack.metadata.license.url,
  };
}

export class LocalLoreProvider implements KnowledgeProvider {
  readonly providerId = 'local-lore';
  readonly capabilities: ProviderCapabilities = {
    search: true,
    topicById: true,
    topicByTitle: true,
    relationships: true,
    universeResolution: true,
    offlineAvailable: true,
  };
  readonly licenseInfo: ProviderLicenseInfo = {
    name: 'Pack-declared open licenses (e.g. CC BY-SA 4.0)',
    attributionRequired: true,
    notes: 'Each bundled lore pack declares its own license and source references.',
  };

  private readonly loaders = new Map<string, () => Promise<LorePack>>();
  private readonly loadedPacks = new Map<string, LorePack>();
  private readonly inflightLoads = new Map<string, Promise<LorePack>>();

  constructor(loaders?: Record<string, () => Promise<LorePack>>) {
    if (loaders) {
      for (const [packId, loader] of Object.entries(loaders)) {
        this.loaders.set(packId, loader);
      }
    }
  }

  registerPackLoader(packId: string, loader: () => Promise<LorePack>): void {
    this.loaders.set(packId, loader);
  }

  /**
   * Synchronously registers an already-imported pack (useful in unit tests).
   */
  registerPackSync(pack: LorePack): void {
    const validation = validateLorePack(pack);
    if (!validation.valid) {
      throw new KnowledgeProviderError(
        'INVALID_RESPONSE',
        `Invalid lore pack "${pack?.metadata?.packId ?? 'unknown'}": ${validation.errors[0]?.message ?? 'Validation failed'}`
      );
    }
    this.loadedPacks.set(pack.metadata.packId, pack);
  }

  async loadPack(packId: string): Promise<LorePack> {
    const existing = this.loadedPacks.get(packId);
    if (existing) return existing;

    const inflight = this.inflightLoads.get(packId);
    if (inflight) return inflight;

    const loader = this.loaders.get(packId);
    if (!loader) {
      throw new KnowledgeProviderError(
        'NOT_FOUND',
        `Lore pack "${packId}" is not registered.`
      );
    }

    const promise = loader()
      .then((pack) => {
        const validation = validateLorePack(pack);
        if (!validation.valid) {
          throw new KnowledgeProviderError(
            'INVALID_RESPONSE',
            `Lore pack "${packId}" failed validation: ${validation.errors.map((e) => e.message).join('; ')}`
          );
        }
        this.loadedPacks.set(packId, pack);
        return pack;
      })
      .finally(() => {
        this.inflightLoads.delete(packId);
      });

    this.inflightLoads.set(packId, promise);
    return promise;
  }

  async ensureAllRegisteredPacksLoaded(): Promise<LorePack[]> {
    const packIds = Array.from(
      new Set([...this.loaders.keys(), ...this.loadedPacks.keys()])
    );
    return Promise.all(packIds.map((id) => this.loadPack(id)));
  }

  private buildTopicFromEntity(
    pack: LorePack,
    entity: LorePackEntity
  ): KnowledgeTopic {
    const { mode, classification } = mapCategoryToContentMode(entity, pack);
    const source = toKnowledgeSource(pack, entity.sources);

    return {
      id: `lore:${pack.metadata.packId}:${entity.id}`,
      title: entity.name,
      description: `${entity.category} · ${pack.metadata.universeName}`,
      summary: entity.description,
      mode,
      classification,
      category: entity.category,
      sources: [source],
      wikidataId: entity.wikidataId,
      retrievedAt: source.retrievedAt,
      provenance: 'lore-pack',
      classificationNote: `${pack.metadata.title} (${entity.continuity})`,
    };
  }

  private buildUniverseFromPack(pack: LorePack): FictionalUniverse {
    return {
      id: pack.metadata.universeId,
      name: pack.metadata.universeName,
      description: pack.metadata.universeDescription,
      relatedWorks: pack.entities
        .filter((e) => e.category === 'Creative Work')
        .map((e) => e.name),
      sources: [toKnowledgeSource(pack, pack.metadata.sources)],
      isMythologicalTradition: pack.metadata.isMythologicalTradition,
    };
  }

  async searchTopics(
    query: string,
    options?: KnowledgeSearchOptions
  ): Promise<KnowledgeSearchResult[]> {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];

    const limit = options?.limit ?? 6;
    const packs = await this.ensureAllRegisteredPacksLoaded();

    const matches: Array<{ score: number; result: KnowledgeSearchResult }> = [];

    for (const pack of packs) {
      const universeBoost =
        options?.universeId && pack.metadata.universeId === options.universeId
          ? 20
          : 0;

      for (const entity of pack.entities) {
        const nameLower = entity.name.toLowerCase();
        const aliasHit = entity.aliases.some((a) =>
          a.toLowerCase().includes(trimmed)
        );
        const exactName = nameLower === trimmed;
        const startsWith = nameLower.startsWith(trimmed);
        const includesName = nameLower.includes(trimmed);

        if (!includesName && !aliasHit) continue;

        const score =
          universeBoost +
          (exactName ? 100 : startsWith ? 70 : includesName ? 50 : 35);

        matches.push({
          score,
          result: {
            id: `lore:${pack.metadata.packId}:${entity.id}`,
            title: entity.name,
            description: `${entity.category} · ${pack.metadata.universeName} (Lore Pack)`,
            provider: 'lore-pack',
            universeName: pack.metadata.universeName,
            wikidataId: entity.wikidataId,
            spoilerStatus: entity.spoilerMetadata.status,
          },
        });
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, limit).map((m) => m.result);
  }

  async resolveEntityBundle(
    idOrWikidataId: string
  ): Promise<LoreResolvedBundle | null> {
    if (idOrWikidataId.startsWith('lore:')) {
      const parts = idOrWikidataId.split(':');
      if (parts.length < 3) return null;
      const packId = parts[1];
      const entityId = parts.slice(2).join(':');
      const pack = await this.loadPack(packId);
      const entity = pack.entities.find((e) => e.id === entityId);
      if (!entity) return null;
      return this.assembleBundle(pack, entity);
    }

    // Lookup by canonical Wikidata Q-ID across packs
    if (/^Q[1-9]\d*$/.test(idOrWikidataId)) {
      const packs = await this.ensureAllRegisteredPacksLoaded();
      for (const pack of packs) {
        const entity = pack.entities.find(
          (e) => e.wikidataId === idOrWikidataId
        );
        if (entity) {
          return this.assembleBundle(pack, entity);
        }
      }
    }

    return null;
  }

  private assembleBundle(
    pack: LorePack,
    entity: LorePackEntity
  ): LoreResolvedBundle {
    const entityMap = new Map(pack.entities.map((e) => [e.id, e]));
    const { classification } = mapCategoryToContentMode(entity, pack);
    const source = toKnowledgeSource(pack, entity.sources);

    const relationships: LoreResolvedBundle['relationships'] = [];

    for (const rel of pack.relationships) {
      if (rel.sourceId !== entity.id) continue;
      const targetEntity = entityMap.get(rel.targetId);
      if (!targetEntity) continue;

      const relSource = toKnowledgeSource(pack, rel.sources);
      const label = rel.label ?? LORE_RELATIONSHIP_LABELS[rel.type];

      relationships.push({
        perspective: rel.perspective,
        targetEntity,
        continuity: rel.continuity,
        spoilerStatus: rel.spoilerMetadata.status,
        relationship: {
          id: `lore-rel:${pack.metadata.packId}:${rel.id}`,
          sourceId: entity.wikidataId ?? `lore:${pack.metadata.packId}:${entity.id}`,
          targetId:
            targetEntity.wikidataId ??
            `lore:${pack.metadata.packId}:${targetEntity.id}`,
          targetLabel: targetEntity.name,
          targetDescription: targetEntity.description,
          propertyId: `lore:${rel.type}`,
          label,
          direction: 'outbound',
          statementId: rel.id,
          rank: 'normal',
          provenance: relSource,
          relevanceScore: 90,
          classification,
          qualifiers: rel.qualifiers?.map((q) => ({
            propertyId: 'qualifier',
            propertyLabel: q.key,
            value: q.value,
          })),
        },
      });
    }

    return {
      pack,
      entity,
      topic: this.buildTopicFromEntity(pack, entity),
      fictionalMeta: {
        universeId: pack.metadata.universeId,
        universeName: pack.metadata.universeName,
        category: entity.category,
        canonStatus: entity.canonStatus,
        adaptationContext: entity.continuity,
        provenance: source,
        spoilerStatus: entity.spoilerMetadata.status,
      },
      universe: this.buildUniverseFromPack(pack),
      relationships,
    };
  }

  async getTopicById(
    id: string,
    _options?: KnowledgeRequestOptions
  ): Promise<KnowledgeTopic> {
    const bundle = await this.resolveEntityBundle(id);
    if (!bundle) {
      throw new KnowledgeProviderError(
        'NOT_FOUND',
        `Lore entity "${id}" was not found.`
      );
    }
    return bundle.topic;
  }

  async getTopicByTitle(
    title: string,
    _options?: KnowledgeRequestOptions
  ): Promise<KnowledgeTopic> {
    const normalized = title.trim().toLowerCase();
    const packs = await this.ensureAllRegisteredPacksLoaded();
    for (const pack of packs) {
      const entity = pack.entities.find(
        (e) =>
          e.name.toLowerCase() === normalized ||
          e.aliases.some((a) => a.toLowerCase() === normalized)
      );
      if (entity) {
        return this.buildTopicFromEntity(pack, entity);
      }
    }
    throw new KnowledgeProviderError(
      'NOT_FOUND',
      `Lore entity "${title}" was not found.`
    );
  }

  async getRelationships(
    entityId: string
  ): Promise<KnowledgeRelationship[]> {
    const bundle = await this.resolveEntityBundle(entityId);
    return bundle ? bundle.relationships.map((r) => r.relationship) : [];
  }

  async resolveUniverse(
    entityId: string
  ): Promise<FictionalUniverse | null> {
    const bundle = await this.resolveEntityBundle(entityId);
    return bundle ? bundle.universe : null;
  }
}

export const localLoreProvider = new LocalLoreProvider({
  'one-piece': () =>
    import('../../data/lorePacks/onePiecePack.ts').then((m) => m.ONE_PIECE_LORE_PACK),
  'greek-mythology': () =>
    import('../../data/lorePacks/greekMythologyPack.ts').then(
      (m) => m.GREEK_MYTHOLOGY_LORE_PACK
    ),
});
