import type {
  GraphConceptNode,
  GraphRelationshipEdge,
} from '../../types/graph.ts';
import type { SpoilerPolicy, SpoilerStatus } from '../../types/knowledge.ts';

export const DEFAULT_SPOILER_POLICY: SpoilerPolicy = 'balanced';

export const SPOILER_POLICY_OPTIONS: Array<{
  id: SpoilerPolicy;
  label: string;
  description: string;
}> = [
  {
    id: 'cautious',
    label: 'Cautious',
    description:
      'Hide explicitly marked spoilers and anything not reviewed as spoiler-safe. Reviewed entries stay visible.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description:
      'Hide explicitly marked spoilers; show unverified content with a general notice.',
  },
  {
    id: 'unrestricted',
    label: 'Unrestricted',
    description: 'Show all available fictional content without redaction.',
  },
];

export const SPOILER_DISCLAIMER =
  'Spoiler controls are best-effort display filters based on available metadata, not a security boundary or complete spoiler guarantee.';

export interface SpoilerStatusDescription {
  label: string;
  tone: 'reviewed-safe' | 'unreviewed' | 'spoiler';
  description: string;
}

/**
 * Plain-language, mutually distinguishable labels: a *reviewed* topic, an *unreviewed* one (no information —
 * not a safety claim) and a topic *marked* as containing spoilers must never read alike.
 */
export function describeSpoilerStatus(
  status: SpoilerStatus | undefined
): SpoilerStatusDescription {
  switch (status) {
    case 'reviewed-safe':
      return {
        label: 'Reviewed spoiler-safe',
        tone: 'reviewed-safe',
        description:
          'The Wonder-authored text for this entry was reviewed and is limited to premise-level or real-world facts.',
      };
    case 'contains-spoilers':
      return {
        label: 'Contains spoilers',
        tone: 'spoiler',
        description: 'Marked as containing story details.',
      };
    case 'explicitly-marked':
      return {
        label: 'Marked as spoiler',
        tone: 'spoiler',
        description: 'Explicitly marked as a spoiler.',
      };
    default:
      return {
        label: 'Unreviewed',
        tone: 'unreviewed',
        description: 'Spoiler status unknown — may contain plot details.',
      };
  }
}

/**
 * Cautious mode only trusts text that was actually reviewed. When live Wikipedia text has replaced a
 * reviewed entry's summary, the reviewed wording is shown instead; other policies show the live text.
 */
export function selectSpoilerSafeSummary(params: {
  policy: SpoilerPolicy;
  spoilerStatus?: SpoilerStatus;
  summary: string;
  reviewedSummary?: string;
  isFictionalContext?: boolean;
}): { text: string; isReviewedSubstitute: boolean } {
  const { policy, spoilerStatus, summary, reviewedSummary, isFictionalContext = true } = params;
  if (
    isFictionalContext &&
    policy === 'cautious' &&
    spoilerStatus === 'reviewed-safe' &&
    reviewedSummary &&
    reviewedSummary !== summary
  ) {
    return { text: reviewedSummary, isReviewedSubstitute: true };
  }
  return { text: summary, isReviewedSubstitute: false };
}

export function shouldHideSpoiler(params: {
  spoilerStatus?: SpoilerStatus;
  policy: SpoilerPolicy;
  isMythological?: boolean;
  isIndividuallyRevealed?: boolean;
  isFictionalContext?: boolean;
}): boolean {
  const {
    spoilerStatus = 'unknown',
    policy,
    isMythological = false,
    isIndividuallyRevealed = false,
    isFictionalContext = true,
  } = params;

  if (!isFictionalContext) return false;
  if (isIndividuallyRevealed) return false;
  if (policy === 'unrestricted') return false;

  if (
    spoilerStatus === 'contains-spoilers' ||
    spoilerStatus === 'explicitly-marked'
  ) {
    return true;
  }

  // Mythological traditions do not hide unknown status as narrative plot spoilers
  if (policy === 'cautious' && !isMythological && spoilerStatus === 'unknown') {
    return true;
  }

  return false;
}

/**
 * Which nodes and relationships the active policy hides. A relationship is hidden when its own status
 * hides it OR when either endpoint is hidden: its label ("captain of", "sails aboard") describes both
 * ends, so showing it would reveal what a hidden endpoint is. Individually revealed ids are honoured.
 */
export function computeHiddenSpoilerIds(params: {
  nodes: Array<Pick<GraphConceptNode, 'id' | 'spoilerStatus'>>;
  edges: Array<
    Pick<GraphRelationshipEdge, 'id' | 'source' | 'target' | 'spoilerStatus'>
  >;
  policy: SpoilerPolicy;
  isMythological?: boolean;
  revealedIds?: ReadonlySet<string>;
  isFictionalContext: boolean;
}): { hiddenNodeIds: Set<string>; hiddenEdgeIds: Set<string> } {
  const {
    nodes,
    edges,
    policy,
    isMythological = false,
    revealedIds = new Set<string>(),
    isFictionalContext,
  } = params;
  const hiddenNodeIds = new Set<string>();
  const hiddenEdgeIds = new Set<string>();
  if (!isFictionalContext) return { hiddenNodeIds, hiddenEdgeIds };

  for (const node of nodes) {
    if (
      shouldHideSpoiler({
        spoilerStatus: node.spoilerStatus,
        policy,
        isMythological,
        isIndividuallyRevealed: revealedIds.has(node.id),
        isFictionalContext,
      })
    ) {
      hiddenNodeIds.add(node.id);
    }
  }
  for (const edge of edges) {
    const hidden =
      hiddenNodeIds.has(edge.source) ||
      hiddenNodeIds.has(edge.target) ||
      shouldHideSpoiler({
        spoilerStatus: edge.spoilerStatus,
        policy,
        isMythological,
        isIndividuallyRevealed: revealedIds.has(edge.id),
        isFictionalContext,
      });
    if (hidden) hiddenEdgeIds.add(edge.id);
  }
  return { hiddenNodeIds, hiddenEdgeIds };
}
