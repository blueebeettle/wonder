import type {
  CanonStatus,
  ContentMode,
  ContentProvenance,
  EntityClassification,
  ExplorationPerspective,
  FictionalEntityCategory,
  KnowledgeQualifier,
  KnowledgeReference,
  KnowledgeSource,
  SpoilerStatus,
  StatementRank,
} from './knowledge';

export type ConceptCategory =
  | 'Core Topic'
  | 'Phenomenon'
  | 'Theory'
  | 'Structure'
  | 'Astrophysics'
  | 'Power System'
  | 'Geography'
  | 'Faction'
  | 'Lore'
  | 'Concept';

export type GraphLayoutMode = 'standard' | 'organized';

export type NodeExpansionStatus =
  | 'unexpanded'
  | 'loading'
  | 'expanded'
  | 'exhausted'
  | 'failed';

export interface KnowledgeConflict {
  field: string;
  localClaim: string;
  remoteClaim: string;
  localSource: string;
  remoteSource: string;
}

export interface GraphConceptNode {
  id: string;
  title: string;
  category: ConceptCategory | string;
  summary: string;
  mode: ContentMode;
  classification?: EntityClassification;
  fictionalCategory?: FictionalEntityCategory;
  canonStatus?: CanonStatus;
  continuity?: string;
  universeName?: string;
  provenance?: ContentProvenance;
  wikidataId?: string;
  loreEntityId?: string;
  source?: KnowledgeSource;
  summarySource?: KnowledgeSource;
  entitySource?: KnowledgeSource;
  loreSource?: KnowledgeSource;
  conflicts?: KnowledgeConflict[];
  spoilerStatus?: SpoilerStatus;
  /** Maintainer's note explaining why `spoilerStatus` is `reviewed-safe`. */
  spoilerReviewNote?: string;
  /**
   * The Wonder-authored text that was actually reviewed. Live Wikipedia/Wikidata text that replaces
   * `summary` has NOT been reviewed, so Cautious mode shows this field instead.
   */
  reviewedSummary?: string;
  isCentral?: boolean;
  tags?: string[];
}

export interface GraphRelationshipEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  propertyId?: string;
  perspective?: Exclude<ExplorationPerspective, 'all'>;
  continuity?: string;
  statementId?: string;
  additionalStatementIds?: string[];
  rank?: StatementRank;
  qualifiers?: KnowledgeQualifier[];
  references?: KnowledgeReference[];
  provenance?: KnowledgeSource;
  spoilerStatus?: SpoilerStatus;
  /**
   * Present only on a grouped visual relationship: every original claim that states the same fact in the
   * same context (including the primary one, which supplies this edge's `id`). Originals are never discarded.
   */
  groupedEdges?: GraphRelationshipEdge[];
}

export interface NodeExpansionPayload {
  nodes: GraphConceptNode[];
  edges: GraphRelationshipEdge[];
}

export interface KnowledgeGraphDataset {
  rootTopicId: string;
  mode: ContentMode;
  initialNodes: GraphConceptNode[];
  initialEdges: GraphRelationshipEdge[];
  expansions: Record<string, NodeExpansionPayload>;
}

export interface TopicNodeData extends Record<string, unknown> {
  id: string;
  title: string;
  category: string;
  summary: string;
  mode: ContentMode;
  classification?: EntityClassification;
  isCentral: boolean;
  isSelected: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  canExpand: boolean;
  isExpanded: boolean;
  isVisited?: boolean;
  expansionStatus?: NodeExpansionStatus;
  isNewlyAdded?: boolean;
  isSpoilerHidden?: boolean;
  /** True only when the node carries an explicit maintainer review (`reviewed-safe`). */
  isReviewedSafe?: boolean;
  onExpand?: (nodeId: string) => void;
}

export interface RelationshipEdgeData extends Record<string, unknown> {
  label: string;
  propertyId?: string;
  isSelected?: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isOnExplorationPath?: boolean;
  isSpoilerHidden?: boolean;
  parallelIndex?: number;
  parallelCount?: number;
  isParallelReversed?: boolean;
  /** Number of original claims folded into this visual relationship (1 when ungrouped). */
  evidenceCount?: number;
  /** Spoiler-safe accessible name; never contains hidden titles or labels. */
  accessibleLabel?: string;
  onSelect?: (edgeId: string) => void;
}
