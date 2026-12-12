import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Eye,
  GitCommitHorizontal,
  House,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  buildJourneyBreadcrumbs,
  buildJourneyConnections,
  describeJourneyConnections,
  HIDDEN_TOPIC_TITLE,
} from '../../services/knowledge/journeyModel';
import { groupJourneyConnections } from '../../services/knowledge/relationshipPresentation';
import {
  SPOILER_DISCLAIMER,
} from '../../services/knowledge/spoilerPolicy';
import { resolveTopicPresentation } from '../../services/knowledge/topicPresentation';
import type {
  LazyNodeDetailsState,
  WikidataPanelState,
} from '../../types/explore';
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  NodeExpansionStatus,
} from '../../types/graph';
import type { KnowledgeTopic, SpoilerPolicy } from '../../types/knowledge';
import { RelationshipEvidenceList } from '../graph/RelationshipEvidence';
import { SourceAttribution } from '../graph/SourceAttribution';
import {
  ExpandConnectionsControl,
  LazyDetailsStatus,
  TopicThumbnail,
} from '../graph/TopicDetailParts';
import { getModeBadge } from '../graph/modeBadge';

export interface JourneyViewProps {
  /** Every discovered node (the same list the graph draws). */
  nodes: GraphConceptNode[];
  /** The nodes/edges that pass the active perspective and category filters (what the graph shows). */
  visibleNodes: GraphConceptNode[];
  visibleEdges: GraphRelationshipEdge[];
  /** Every relationship, before filtering — used only to tell "no connections" from "all filtered out". */
  allEdges: GraphRelationshipEdge[];
  rootTopicId: string;
  /** The topic being viewed. */
  topicId: string;
  /** The path walked so far (root first), already limited to nodes that exist. */
  trail: string[];
  knowledgeTopic?: KnowledgeTopic | null;
  wikidataState: WikidataPanelState;
  lazyNodeDetails: LazyNodeDetailsState | null;
  spoilerPolicy: SpoilerPolicy;
  isFictionalContext: boolean;
  hiddenSpoilerNodeIds: Set<string>;
  hiddenSpoilerEdgeIds: Set<string>;
  expandedNodeIds: string[];
  canExpand: boolean;
  expansionStatus: NodeExpansionStatus;
  expansionError?: string | null;
  expansionNote?: string | null;
  graphLimitReached: boolean;
  filtersActive: boolean;
  /** The workspace's filter / notice bars, shown at the top of the scrolling area. */
  bars?: React.ReactNode;
  scrollPositionsRef?: React.MutableRefObject<Map<string, number>>;
  onSelectTopic: (nodeId: string) => void;
  onBack: () => void;
  onJumpTo: (index: number) => void;
  onReturnToRoot: () => void;
  onExpand: (nodeId: string) => void;
  onReveal: (itemId: string) => void;
  onRetryDetails: (nodeId: string) => void;
  onClearFilters: () => void;
}

/**
 * Journey view: one topic at a time, with its connections as cards.
 *
 * It owns no knowledge state. Everything it shows is derived from the workspace's shared state (nodes, edges,
 * selection, filters, spoiler policy and reveals, lazy details, expansion status), and every action calls back
 * into the workspace — so moving between Journey and Graph never loses or re-fetches anything.
 */
export function JourneyView({
  nodes,
  visibleNodes,
  visibleEdges,
  allEdges,
  rootTopicId,
  topicId,
  trail,
  knowledgeTopic,
  wikidataState,
  lazyNodeDetails,
  spoilerPolicy,
  isFictionalContext,
  hiddenSpoilerNodeIds,
  hiddenSpoilerEdgeIds,
  expandedNodeIds,
  canExpand,
  expansionStatus,
  expansionError,
  expansionNote,
  graphLimitReached,
  filtersActive,
  bars,
  scrollPositionsRef,
  onSelectTopic,
  onBack,
  onJumpTo,
  onReturnToRoot,
  onExpand,
  onReveal,
  onRetryDetails,
  onClearFilters,
}: JourneyViewProps) {
  const topic = useMemo(
    () => nodes.find((n) => n.id === topicId) ?? nodes[0],
    [nodes, topicId]
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const crumbsRef = useRef<HTMLOListElement>(null);
  const isFirstTopicRef = useRef(true);
  const [openEvidenceCardId, setOpenEvidenceCardId] = useState<string | null>(
    null
  );
  const [fullSummaryTopicId, setFullSummaryTopicId] = useState<string | null>(
    null
  );

  const currentId = topic?.id ?? '';
  const topicHidden = hiddenSpoilerNodeIds.has(currentId);

  // A new topic opens at the top (or where the person left it); keyboard and screen-reader users land on its heading.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = scrollPositionsRef?.current.get(currentId) ?? 0;
    if (isFirstTopicRef.current) {
      isFirstTopicRef.current = false;
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
  }, [currentId, scrollPositionsRef]);

  // Keep the newest step of the trail in view.
  useEffect(() => {
    const el = crumbsRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [trail.length, currentId]);

  const crumbs = useMemo(
    () =>
      buildJourneyBreadcrumbs({
        trail,
        nodes,
        hiddenNodeIds: hiddenSpoilerNodeIds,
        rootTopicId,
      }),
    [trail, nodes, hiddenSpoilerNodeIds, rootTopicId]
  );

  const expandedSet = useMemo(() => new Set(expandedNodeIds), [expandedNodeIds]);

  const connections = useMemo(
    () =>
      buildJourneyConnections({
        topicId: currentId,
        visibleNodes,
        visibleEdges,
        hiddenNodeIds: hiddenSpoilerNodeIds,
        hiddenEdgeIds: hiddenSpoilerEdgeIds,
        spoilerPolicy,
        isFictionalContext,
        expandedNodeIds: expandedSet,
      }),
    [
      currentId,
      visibleNodes,
      visibleEdges,
      hiddenSpoilerNodeIds,
      hiddenSpoilerEdgeIds,
      spoilerPolicy,
      isFictionalContext,
      expandedSet,
    ]
  );

  const totalConnectionCount = useMemo(() => {
    const known = new Set(nodes.map((n) => n.id));
    return allEdges.filter(
      (e) =>
        (e.source === currentId && known.has(e.target)) ||
        (e.target === currentId && known.has(e.source))
    ).length;
  }, [allEdges, nodes, currentId]);

  const connectionsInfo = describeJourneyConnections({
    isRoot: currentId === rootTopicId,
    expansionStatus,
    expansionError,
    expansionNote,
    wikidataState,
    totalConnectionCount,
    visibleConnectionCount: connections.length,
    canExpand,
  });

  const presentation = useMemo(
    () =>
      topic
        ? resolveTopicPresentation({
            selectedNode: topic,
            knowledgeTopic,
            wikidataState,
            lazyNodeDetails,
            spoilerPolicy,
            isFictionalContext,
          })
        : null,
    [
      topic,
      knowledgeTopic,
      wikidataState,
      lazyNodeDetails,
      spoilerPolicy,
      isFictionalContext,
    ]
  );

  const groupedConnections = useMemo(
    () =>
      groupJourneyConnections({
        connections,
        sourceClassification:
          topic?.classification ?? presentation?.enrichment?.classification,
        sourceCategory: topic?.category,
        isFictionalContext,
      }),
    [
      connections,
      topic?.classification,
      presentation?.enrichment?.classification,
      topic?.category,
      isFictionalContext,
    ]
  );

  const summaryText = presentation?.summary.text ?? '';
  const isFullSummaryOpen = fullSummaryTopicId === currentId;
  const SUMMARY_PREVIEW_LIMIT = 145;
  const isSummaryTruncated = summaryText.length > SUMMARY_PREVIEW_LIMIT;
  const visibleSummaryText = useMemo(() => {
    if (!isSummaryTruncated || isFullSummaryOpen) return summaryText;
    const slice = summaryText.slice(0, SUMMARY_PREVIEW_LIMIT);
    const lastSpace = slice.lastIndexOf(' ');
    const cut = lastSpace > 80 ? slice.slice(0, lastSpace) : slice;
    return `${cut.trimEnd()}…`;
  }, [summaryText, isSummaryTruncated, isFullSummaryOpen]);

  if (!topic || !presentation) {
    return (
      <section
        aria-label="Journey"
        data-view="journey"
        className="flex min-h-0 flex-1 items-center justify-center bg-[#0F1115] p-6 text-sm text-[#9CA3AF]"
      >
        No topic to show yet.
      </section>
    );
  }
  const modeBadge = getModeBadge(
    presentation.effectiveMode,
    presentation.enrichment?.classificationLabel
  );

  const canGoBack = crumbs.length > 1;
  const atRoot = currentId === rootTopicId && crumbs.length <= 1;
  const discoveredLabel = `${nodes.length} ${nodes.length === 1 ? 'topic' : 'topics'} discovered`;
  const shownNote =
    visibleNodes.length !== nodes.length
      ? ` · ${visibleNodes.length} shown with current filters`
      : '';

  const titleText = topicHidden ? HIDDEN_TOPIC_TITLE : topic.title;
  const showLazyStatus =
    !presentation.isRetrievedRoot && lazyNodeDetails?.nodeId === topic.id;

  return (
    <section
      aria-label="Journey"
      data-view="journey"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0F1115]"
    >
      {/* Topic */}
      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (el && scrollPositionsRef) {
            scrollPositionsRef.current.set(currentId, el.scrollTop);
          }
        }}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
      >
        {bars}

        {/* Path: Back, breadcrumbs, return to the start topic */}
        <div className="sticky top-0 z-10 border-b border-white/[0.07] bg-[#12151B] px-3 py-1.5 sm:px-6">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-1.5">
            <button
              type="button"
              onClick={onBack}
              disabled={!canGoBack}
              aria-label="Back to previous topic"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#1A1E26] text-[#F2EFE9] transition-colors enabled:hover:bg-[#212631] disabled:cursor-not-allowed disabled:text-[#525866]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <nav aria-label="Exploration path" className="min-w-0 flex-1">
              <ol
                ref={crumbsRef}
                className="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap"
              >
                {crumbs.map((crumb) => (
                  <li
                    key={`${crumb.index}:${crumb.nodeId}`}
                    className="flex shrink-0 items-center gap-0.5"
                  >
                    {crumb.index > 0 && (
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0 text-[#525866]"
                        aria-hidden="true"
                      />
                    )}
                    {crumb.isCurrent ? (
                      <span
                        aria-current="location"
                        className={`inline-flex min-h-11 max-w-[11rem] items-center truncate px-2 text-xs font-medium sm:max-w-[16rem] ${
                          crumb.hidden ? 'italic text-[#999BA5]' : 'text-[#F2EFE9]'
                        }`}
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onJumpTo(crumb.index)}
                        className={`inline-flex min-h-11 max-w-[9rem] items-center truncate rounded-md px-2 text-xs transition-colors hover:bg-white/[0.05] hover:text-[#F2EFE9] sm:max-w-[12rem] ${
                          crumb.hidden ? 'italic text-[#999BA5]' : 'text-[#9CA3AF]'
                        }`}
                      >
                        {crumb.label}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </nav>

            <button
              type="button"
              onClick={onReturnToRoot}
              disabled={atRoot}
              aria-label="Return to the first topic"
              title="Return to the first topic"
              className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1A1E26] px-3 text-xs font-medium text-[#F2EFE9] transition-colors enabled:hover:bg-[#212631] disabled:cursor-not-allowed disabled:text-[#525866]"
            >
              <House className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Start</span>
            </button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-6 sm:py-5">
          <header>
            <div className="flex flex-wrap items-center gap-2">
              {topicHidden ? (
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                  Hidden
                </span>
              ) : (
                <>
                  <span className="truncate text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                    {topic.category}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${modeBadge.className}`}
                  >
                    {modeBadge.label}
                  </span>
                </>
              )}
            </div>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className={`font-editorial mt-1 break-words text-2xl font-normal leading-tight outline-none sm:text-3xl ${
                topicHidden ? 'italic text-[#9CA3AF]' : 'text-[#F2EFE9]'
              }`}
            >
              {titleText}
            </h2>
            <p
              data-journey-count="discovered"
              className="mt-1 text-xs text-[#9CA3AF]"
            >
              {discoveredLabel}
              {shownNote}
            </p>
          </header>

          {topicHidden ? (
            <div className="space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-4 text-xs">
              <div className="flex items-start gap-2 text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>This topic is hidden under your active spoiler policy.</span>
              </div>
              <p className="text-[11px] leading-relaxed text-[#999BA5]">
                {SPOILER_DISCLAIMER}
              </p>
              <button
                type="button"
                onClick={() => onReveal(topic.id)}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/15 px-3 py-2 text-xs font-medium text-amber-100 hover:bg-amber-400/25"
              >
                <Eye className="h-3.5 w-3.5" />
                Reveal this topic
              </button>
            </div>
          ) : (
            <>
              {presentation.classificationNote && (
                <div className="flex items-start gap-2 rounded-xl border border-white/[0.08] bg-[#181C24] px-3 py-2.5 text-xs text-[#9CA3AF]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B7CF6]" />
                  <span>{presentation.classificationNote}</span>
                </div>
              )}

              {presentation.thumbnail && (
                <TopicThumbnail
                  thumbnail={presentation.thumbnail}
                  alt={topic.title}
                  imageClassName="max-h-32 sm:max-h-48"
                />
              )}

              {showLazyStatus && lazyNodeDetails && (
                <LazyDetailsStatus
                  details={lazyNodeDetails}
                  onRetry={onRetryDetails}
                />
              )}
              <div>
                <p className="text-sm leading-relaxed text-[#D1D5DB] sm:text-[15px]">
                  {visibleSummaryText}
                </p>
                {isSummaryTruncated && (
                  <button
                    type="button"
                    aria-expanded={isFullSummaryOpen}
                    onClick={() =>
                      setFullSummaryTopicId((prev) =>
                        prev === currentId ? null : currentId
                      )
                    }
                    className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-[#7DD3FC] hover:underline md:min-h-7"
                  >
                    {isFullSummaryOpen ? 'Show less' : 'Read full summary'}
                  </button>
                )}
              </div>
              {presentation.summary.isReviewedSubstitute && (
                <p className="text-[11px] leading-relaxed text-[#9CA3AF]">
                  Showing the reviewed summary because Cautious mode only
                  displays text that has been reviewed for spoilers. Switch to
                  Balanced to read the live Wikipedia summary.
                </p>
              )}

              {topic.tags && topic.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {topic.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-white/[0.07] bg-[#1A1E26] px-2.5 py-1 text-xs text-[#9CA3AF]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {(topic.universeName || topic.continuity) && (
                <p className="text-xs text-[#9CA3AF]">
                  {topic.universeName && (
                    <>
                      Universe:{' '}
                      <span className="text-[#F2EFE9]">{topic.universeName}</span>
                    </>
                  )}
                  {topic.universeName && topic.continuity && ' · '}
                  {topic.continuity && (
                    <>
                      Continuity:{' '}
                      <span className="text-[#F2EFE9]">{topic.continuity}</span>
                    </>
                  )}
                </p>
              )}

              {canExpand && (
                <ExpandConnectionsControl
                  nodeId={topic.id}
                  status={expansionStatus}
                  graphLimitReached={graphLimitReached}
                  error={expansionError}
                  note={expansionNote}
                  onExpand={onExpand}
                />
              )}
            </>
          )}

          {/* Connections */}
          {!topicHidden && (
            <section aria-label="Connected topics" className="border-t border-white/[0.07] pt-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Connected topics ({connections.length})
              </h3>

              {/* The cards come from the topic's Wikidata relationships: an expired saved copy is announced here
                  just as the info panel announces it, so saved relationships never read as freshly checked. */}
              {presentation.wikidataFreshness.kind === 'stale' && (
                <p
                  role="status"
                  data-knowledge-freshness="stale"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2.5 text-xs leading-relaxed text-amber-200"
                >
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{presentation.wikidataFreshness.text}</span>
                </p>
              )}

              {connectionsInfo.message && (
                <p
                  role="status"
                  data-journey-connections={connectionsInfo.kind}
                  data-knowledge-partial={connectionsInfo.incomplete ? 'true' : undefined}
                  className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    connectionsInfo.incomplete
                      ? 'border-amber-400/25 bg-amber-400/[0.06] text-amber-200'
                      : 'border-white/[0.07] bg-[#181C24] text-[#9CA3AF]'
                  }`}
                >
                  {connectionsInfo.kind === 'loading' ? (
                    <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#38BDF8]" />
                  ) : (
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{connectionsInfo.message}</span>
                </p>
              )}

              {connectionsInfo.kind === 'filtered' && filtersActive && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1A1E26] px-4 text-xs font-medium text-[#67D9E8] hover:bg-[#212631]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Clear filters
                </button>
              )}

              {groupedConnections.length > 0 && (
                <div className="mt-3 space-y-4">
                  {groupedConnections.map((group) => (
                    <div key={group.id} data-connection-group={group.id}>
                      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                        {group.label}
                      </h4>
                      <ul className="space-y-2">
                        {group.cards.map((c) => {
                          const anyHidden =
                            c.topicHidden || c.revealIds.length > 0;
                          const allCardClaims = c.topicHidden
                            ? []
                            : c.relations
                                .filter((r) => !r.hidden)
                                .flatMap((r) => r.claims);
                          const cardEvidenceKey = `${currentId}::${c.nodeId}`;
                          const isEvidenceOpen =
                            openEvidenceCardId === cardEvidenceKey;
                          const panelId = `journey-evidence-${c.nodeId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

                          return (
                            <li
                              key={c.nodeId}
                              data-spoiler-hidden={anyHidden ? 'true' : undefined}
                              className="rounded-xl border border-white/[0.08] bg-[#1A1E26] transition-colors hover:border-[#8B7CF6]/40"
                            >
                              <div className="flex items-stretch gap-2">
                                <button
                                  type="button"
                                  onClick={() => onSelectTopic(c.nodeId)}
                                  aria-label={
                                    c.topicHidden
                                      ? 'Open protected topic'
                                      : `Open ${c.title}: ${c.relations
                                          .map((r) => r.presentation.label)
                                          .join('; ')}`
                                  }
                                  className="min-h-14 min-w-0 flex-1 rounded-xl px-3.5 py-3 text-left transition-colors hover:bg-[#212631] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#8B7CF6]"
                                >
                                  <span className="flex items-center justify-between gap-2">
                                    <span className="flex min-w-0 items-center gap-2">
                                      <span
                                        className={`block truncate text-[15px] font-semibold ${
                                          c.topicHidden
                                            ? 'italic text-[#9CA3AF]'
                                            : 'text-[#F2EFE9]'
                                        }`}
                                      >
                                        {c.title}
                                      </span>
                                      {c.isExplored && !c.topicHidden && (
                                        <span className="shrink-0 rounded-full bg-[#38BDF8]/10 px-2 py-0.5 text-[10px] text-[#7DD3FC]">
                                          Explored
                                        </span>
                                      )}
                                    </span>
                                    <ChevronRight
                                      className="h-4 w-4 shrink-0 text-[#9CA3AF]"
                                      aria-hidden="true"
                                    />
                                  </span>

                                  <span className="mt-1 block space-y-1">
                                    {c.relations.map((r) => {
                                      const DirectionIcon =
                                        r.direction === 'outgoing'
                                          ? ArrowUpRight
                                          : ArrowDownLeft;
                                      if (r.hidden) {
                                        return (
                                          <span
                                            key={r.edgeId}
                                            className="flex items-center gap-1.5 text-xs italic text-[#9CA3AF]"
                                          >
                                            <DirectionIcon
                                              className="h-3 w-3 shrink-0 text-[#8B7CF6]"
                                              aria-hidden="true"
                                            />
                                            <span>{r.label}</span>
                                          </span>
                                        );
                                      }
                                      return (
                                        <span
                                          key={r.edgeId}
                                          className="flex items-start gap-1.5 text-xs leading-snug text-[#D1D5DB]"
                                        >
                                          <DirectionIcon
                                            className="mt-0.5 h-3 w-3 shrink-0 text-[#8B7CF6]"
                                            aria-hidden="true"
                                          />
                                          <span>
                                            {r.presentation.sentence ??
                                              `${r.presentation.label}${
                                                r.presentation.qualifierNote
                                                  ? ` (${r.presentation.qualifierNote})`
                                                  : ''
                                              }`}
                                          </span>
                                          <span className="sr-only">
                                            {r.direction === 'outgoing'
                                              ? 'from this topic'
                                              : 'pointing to this topic'}
                                          </span>
                                        </span>
                                      );
                                    })}
                                  </span>

                                  {c.snippet && (
                                    <span className="mt-1.5 line-clamp-2 block text-xs leading-relaxed text-[#A1A6B3]">
                                      {c.snippet}
                                    </span>
                                  )}
                                  {c.category && (
                                    <span className="mt-1.5 block text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                                      {c.category}
                                    </span>
                                  )}
                                </button>
                                {c.revealIds.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      c.revealIds.forEach((id) => onReveal(id))
                                    }
                                    aria-label="Reveal hidden connection"
                                    className="m-2 inline-flex min-h-11 shrink-0 items-center gap-1 self-center rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 text-xs font-medium text-amber-200 hover:bg-amber-400/20"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    Reveal
                                  </button>
                                )}
                              </div>

                              {allCardClaims.length > 0 && (
                                <div className="border-t border-white/[0.06] px-3 py-1">
                                  <button
                                    type="button"
                                    aria-expanded={isEvidenceOpen}
                                    aria-controls={panelId}
                                    onClick={() =>
                                      setOpenEvidenceCardId((prev) =>
                                        prev === cardEvidenceKey
                                          ? null
                                          : cardEvidenceKey
                                      )
                                    }
                                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs text-[#9CA3AF] transition-colors hover:bg-[#212631] hover:text-[#F2EFE9] lg:min-h-8 lg:text-[11px]"
                                  >
                                    <GitCommitHorizontal
                                      className="h-3.5 w-3.5 text-[#8B7CF6]"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      Sources &amp; evidence
                                      {allCardClaims.length > 1
                                        ? ` (${allCardClaims.length})`
                                        : ''}
                                    </span>
                                    <ChevronDown
                                      className={`h-3 w-3 transition-transform ${
                                        isEvidenceOpen ? 'rotate-180' : ''
                                      }`}
                                      aria-hidden="true"
                                    />
                                  </button>

                                  {isEvidenceOpen && (
                                    <div id={panelId} className="mt-1.5 pb-2">
                                      <RelationshipEvidenceList
                                        claims={allCardClaims}
                                        compact
                                      />
                                    </div>
                                  )}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {!topicHidden && (
            <SourceAttribution
              selectedNode={topic}
              activeWikipediaSource={presentation.wikipediaSource}
              activeWikidataSource={presentation.wikidataSource}
              activeLoreSource={presentation.loreSource}
              wikipediaFreshness={presentation.wikipediaFreshness}
              wikidataFreshness={presentation.wikidataFreshness}
            />
          )}
        </div>
      </div>
    </section>
  );
}
