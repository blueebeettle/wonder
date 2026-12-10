import type {
  ContentMode,
  ContentProvenance,
  EntityClassification,
  KnowledgeQualifier,
  KnowledgeReference,
  KnowledgeSource,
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

export type NodeExpansionStatus =
  | 'unexpanded'
  | 'loading'
  | 'expanded'
  | 'exhausted'
  | 'failed';

export interface GraphConceptNode {
  id: string;
  title: string;
  category: ConceptCategory | string;
  summary: string;
  mode: ContentMode;
  classification?: EntityClassification;
  provenance?: ContentProvenance;
  wikidataId?: string;
  source?: KnowledgeSource;
  summarySource?: KnowledgeSource;
  entitySource?: KnowledgeSource;
  isCentral?: boolean;
  tags?: string[];
}

export interface GraphRelationshipEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  propertyId?: string;
  statementId?: string;
  additionalStatementIds?: string[];
  rank?: StatementRank;
  qualifiers?: KnowledgeQualifier[];
  references?: KnowledgeReference[];
  provenance?: KnowledgeSource;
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
  expansionStatus?: NodeExpansionStatus;
  isNewlyAdded?: boolean;
  onExpand?: (nodeId: string) => void;
}

export interface RelationshipEdgeData extends Record<string, unknown> {
  label: string;
  propertyId?: string;
  isSelected?: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  parallelIndex?: number;
  parallelCount?: number;
  isParallelReversed?: boolean;
  onSelect?: (edgeId: string) => void;
}
