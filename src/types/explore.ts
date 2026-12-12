/**
 * State shapes shared by the exploration views (Graph, Journey) and the info panel. They live here, not in a
 * component file, so the pure presentation logic can use them without importing a component.
 */
import type { KnowledgeTopic, WikidataEnrichmentResult } from './knowledge.ts';

export interface WikidataPanelState {
  status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  data: WikidataEnrichmentResult | null;
  error: string | null;
}

export interface LazyNodeDetailsState {
  nodeId: string;
  status:
    | 'idle'
    | 'loading'
    | 'ready'
    | 'wikidata-only'
    | 'disambiguation'
    | 'unresolved'
    | 'error';
  topic?: KnowledgeTopic;
  wikidataDescription?: string;
  wikidataUrl?: string;
  note?: string;
  error?: string;
}
