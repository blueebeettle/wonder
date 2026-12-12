/**
 * What to show for the selected topic, decided once for every view that shows it (the Graph's info panel and the
 * Journey view). Moving this out of the panel keeps both views on one set of rules for:
 *  - which summary is shown (Cautious mode substitutes reviewed wording for unreviewed live text),
 *  - when the live image is withheld,
 *  - which sources are credited,
 *  - what is said about saved or expired knowledge.
 *
 * Pure: it reads the shared workspace state and returns plain values; it fetches nothing.
 */
import type {
  GraphConceptNode,
} from '../../types/graph.ts';
import type {
  LazyNodeDetailsState,
  WikidataPanelState,
} from '../../types/explore.ts';
import type {
  ContentMode,
  KnowledgeSource,
  KnowledgeTopic,
  SpoilerPolicy,
  WikidataEnrichmentResult,
} from '../../types/knowledge.ts';
import {
  describeKnowledgeFreshness,
  type KnowledgeFreshnessNotice,
} from './knowledgeFreshness.ts';
import { selectSpoilerSafeSummary } from './spoilerPolicy.ts';

export interface TopicPresentationInput {
  selectedNode: GraphConceptNode;
  knowledgeTopic?: KnowledgeTopic | null;
  wikidataState?: WikidataPanelState;
  lazyNodeDetails?: LazyNodeDetailsState | null;
  spoilerPolicy: SpoilerPolicy;
  isFictionalContext: boolean;
}

export interface TopicPresentation {
  /** The selected node is the topic the workspace was opened on (its Wikipedia/Wikidata data is the page's own). */
  isRetrievedRoot: boolean;
  enrichment: WikidataEnrichmentResult | null;
  /** Details for a connected (non-root) node were loaded successfully. */
  isLazyReady: boolean;
  effectiveMode: ContentMode;
  summary: { text: string; isReviewedSubstitute: boolean };
  /** Live (unreviewed) imagery stays hidden: Cautious mode on a reviewed-safe entry. */
  hideLiveMedia: boolean;
  thumbnail: KnowledgeTopic['thumbnail'];
  wikipediaSource: KnowledgeSource | undefined;
  wikidataSource: KnowledgeSource | undefined;
  loreSource: KnowledgeSource | undefined;
  wikipediaFreshness: KnowledgeFreshnessNotice;
  wikidataFreshness: KnowledgeFreshnessNotice;
  classificationNote: string | undefined;
}

export function resolveTopicPresentation({
  selectedNode,
  knowledgeTopic,
  wikidataState,
  lazyNodeDetails,
  spoilerPolicy,
  isFictionalContext,
}: TopicPresentationInput): TopicPresentation {
  const isRetrievedRoot =
    Boolean(knowledgeTopic) &&
    (selectedNode.id === knowledgeTopic?.id ||
      Boolean(
        knowledgeTopic?.wikidataId &&
          selectedNode.id === knowledgeTopic.wikidataId
      ));
  const enrichment = isRetrievedRoot ? (wikidataState?.data ?? null) : null;

  const lazyTopic =
    !isRetrievedRoot &&
    lazyNodeDetails?.nodeId === selectedNode.id &&
    lazyNodeDetails.status === 'ready'
      ? lazyNodeDetails.topic
      : undefined;
  const isLazyReady = Boolean(lazyTopic);

  const effectiveMode: ContentMode = enrichment
    ? enrichment.contentMode
    : lazyTopic
      ? lazyTopic.mode
      : selectedNode.mode;

  const liveSummary = lazyTopic
    ? lazyTopic.summary
    : !isRetrievedRoot &&
        lazyNodeDetails?.nodeId === selectedNode.id &&
        lazyNodeDetails.wikidataDescription
      ? lazyNodeDetails.wikidataDescription
      : selectedNode.summary;

  // Live Wikipedia/Wikidata text was never spoiler-reviewed: in Cautious mode a reviewed entry shows its
  // reviewed wording instead (and its live image stays out of view).
  const summary = selectSpoilerSafeSummary({
    policy: spoilerPolicy,
    spoilerStatus: selectedNode.spoilerStatus,
    summary: liveSummary,
    reviewedSummary: selectedNode.reviewedSummary,
    isFictionalContext,
  });
  const hideLiveMedia =
    isFictionalContext &&
    spoilerPolicy === 'cautious' &&
    selectedNode.spoilerStatus === 'reviewed-safe';

  const wikipediaSource = isRetrievedRoot
    ? (knowledgeTopic?.sources.find((s) => s.provider === 'wikipedia') ??
      knowledgeTopic?.sources[0])
    : lazyTopic
      ? lazyTopic.sources[0]
      : selectedNode.summarySource?.provider === 'wikipedia'
        ? selectedNode.summarySource
        : undefined;

  const wikidataSource = isRetrievedRoot
    ? (enrichment?.entity.source ?? selectedNode.entitySource)
    : (selectedNode.entitySource ??
      (selectedNode.source?.provider === 'wikidata'
        ? selectedNode.source
        : undefined));

  // What, if anything, to say about where this knowledge came from: nothing for live or recently saved data,
  // a quiet dated tag for an older saved copy, an explicit warning for an expired copy served after a failure.
  const wikipediaFreshness = describeKnowledgeFreshness(
    isRetrievedRoot
      ? knowledgeTopic?.delivery
      : lazyTopic
        ? lazyTopic.delivery
        : undefined,
    { source: 'Wikipedia' }
  );
  const wikidataFreshness = describeKnowledgeFreshness(
    isRetrievedRoot
      ? (enrichment?.delivery ?? enrichment?.entity.delivery)
      : undefined,
    { source: 'Wikidata' }
  );

  const loreSource =
    selectedNode.loreSource ??
    (selectedNode.source?.provider === 'lore-pack'
      ? selectedNode.source
      : undefined);

  const thumbnail = hideLiveMedia
    ? undefined
    : isRetrievedRoot
      ? knowledgeTopic?.thumbnail
      : lazyTopic
        ? lazyTopic.thumbnail
        : undefined;

  const classificationNote =
    enrichment?.classificationNote ??
    (isRetrievedRoot ? knowledgeTopic?.classificationNote : undefined);

  return {
    isRetrievedRoot,
    enrichment,
    isLazyReady,
    effectiveMode,
    summary,
    hideLiveMedia,
    thumbnail,
    wikipediaSource,
    wikidataSource,
    loreSource,
    wikipediaFreshness,
    wikidataFreshness,
    classificationNote,
  };
}
