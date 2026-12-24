import type { GraphConceptNode } from '../../types/graph';
import type {
  KnowledgeTopic,
  WikidataEnrichmentResult,
} from '../../types/knowledge';
import { getVerifiedWikidataId } from './graphIdentity.ts';
import { KnowledgeProviderError } from './KnowledgeProvider.ts';
import { enrichTopicWithWikidata } from './wikidataEnrichment.ts';
import { wikidataProvider } from './wikidataProvider.ts';
import { wikipediaProvider } from './wikipediaProvider.ts';

export type NodeResolutionStatus =
  | 'ready'
  | 'wikidata-only'
  | 'disambiguation'
  | 'unresolved';

export type ResolvedNodeIdentityResult =
  | {
      status: 'ready';
      wikidataId: string | null;
      wikiTopic: KnowledgeTopic;
      wikidataDescription?: string;
      wikidataUrl?: string;
      enrichment?: WikidataEnrichmentResult;
    }
  | {
      status: 'wikidata-only';
      wikidataId: string;
      wikidataDescription?: string;
      wikidataUrl?: string;
      enrichment?: WikidataEnrichmentResult;
    }
  | {
      status: 'disambiguation';
      wikidataId: null;
      note: string;
    }
  | {
      status: 'unresolved';
      wikidataId: null;
      note: string;
    };

/**
 * Resolves canonical Wikidata identity and Wikipedia/Wikidata details for ANY graph node
 * (curated-local, lore-pack, or wikidata-discovered), without fabricating IDs or
 * silently accepting disambiguation pages as resolved articles.
 */
export async function resolveNodeIdentityAndDetails(params: {
  node: GraphConceptNode;
  signal?: AbortSignal;
  enrich?: boolean;
}): Promise<ResolvedNodeIdentityResult> {
  const { node, signal, enrich = false } = params;
  let wikidataId = getVerifiedWikidataId(node.id, node.wikidataId);
  let wikiTopic: KnowledgeTopic | undefined;

  // Step 1: If no verified Wikidata Q-ID yet, try exact Wikipedia title lookup
  if (!wikidataId) {
    try {
      const candidate = await wikipediaProvider.getTopicByTitle(node.title, {
        signal,
      });

      if (candidate.isDisambiguation) {
        return {
          status: 'disambiguation',
          wikidataId: null,
          note: `"${node.title}" matches a Wikipedia disambiguation page and cannot be merged automatically.`,
        };
      }

      wikiTopic = candidate;
      if (candidate.wikidataId && /^Q[1-9]\d*$/.test(candidate.wikidataId)) {
        wikidataId = candidate.wikidataId;
      } else {
        return {
          status: 'ready',
          wikidataId: null,
          wikiTopic: candidate,
        };
      }
    } catch (error) {
      if (
        signal?.aborted ||
        (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
      ) {
        throw error;
      }
      if (error instanceof KnowledgeProviderError && error.code === 'NOT_FOUND') {
        return {
          status: 'unresolved',
          wikidataId: null,
          note: `No Wikipedia or Wikidata entry was found for "${node.title}".`,
        };
      }
      throw error;
    }
  }

  // Step 2: Retrieve Wikidata entity (or full enrichment when expanding)
  if (enrich) {
    const enrichment = await enrichTopicWithWikidata(wikidataId, signal);
    const enwikiTitle = enrichment.entity.sitelinks.enwiki?.title;
    if (!wikiTopic && enwikiTitle) {
      try {
        const candidate = await wikipediaProvider.getTopicByTitle(enwikiTitle, {
          signal,
        });
        if (!candidate.isDisambiguation) {
          wikiTopic = candidate;
        }
      } catch (error) {
        if (
          signal?.aborted ||
          (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
        ) {
          throw error;
        }
        // Wikipedia failure must not discard Wikidata enrichment
      }
    }

    if (!wikiTopic) {
      return {
        status: 'wikidata-only',
        wikidataId,
        wikidataDescription: enrichment.entity.description,
        wikidataUrl: enrichment.entity.source.url,
        enrichment,
      };
    }

    return {
      status: 'ready',
      wikidataId,
      wikiTopic,
      wikidataDescription: enrichment.entity.description,
      wikidataUrl: enrichment.entity.source.url,
      enrichment,
    };
  }

  const entity = await wikidataProvider.getEntity(wikidataId, signal);
  const enwikiTitle = entity.sitelinks.enwiki?.title;
  if (!wikiTopic && enwikiTitle) {
    try {
      const candidate = await wikipediaProvider.getTopicByTitle(enwikiTitle, {
        signal,
      });
      if (!candidate.isDisambiguation) {
        wikiTopic = candidate;
      }
    } catch (error) {
      if (
        signal?.aborted ||
        (error instanceof KnowledgeProviderError && error.code === 'ABORTED')
      ) {
        throw error;
      }
      // Return wikidata-only when Wikipedia summary fails/is unavailable
    }
  }

  if (!wikiTopic) {
    return {
      status: 'wikidata-only',
      wikidataId,
      wikidataDescription: entity.description,
      wikidataUrl: entity.source.url,
    };
  }

  return {
    status: 'ready',
    wikidataId,
    wikiTopic,
    wikidataDescription: entity.description,
    wikidataUrl: entity.source.url,
  };
}
