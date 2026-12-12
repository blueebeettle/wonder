import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Database,
  ExternalLink,
  Eye,
  GitCommitHorizontal,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { describeIncompleteness } from '../../services/knowledge/knowledgeFreshness';
import { resolveTopicPresentation } from '../../services/knowledge/topicPresentation';
import { getRelationshipEvidence } from '../../services/knowledge/relationshipGrouping';
import {
  describeSpoilerStatus,
  resolveStructuredRelationshipRedaction,
  SPOILER_DISCLAIMER,
} from '../../services/knowledge/spoilerPolicy';
import type {
  LazyNodeDetailsState,
  WikidataPanelState,
} from '../../types/explore';
import type {
  CanonStatus,
  KnowledgeTopic,
  SpoilerPolicy,
} from '../../types/knowledge';
import type {
  GraphConceptNode,
  GraphRelationshipEdge,
  NodeExpansionStatus,
} from '../../types/graph';
import { getModeBadge } from './modeBadge';
import { SourceAttribution } from './SourceAttribution';
import {
  ExpandConnectionsControl,
  LazyDetailsStatus,
  TopicThumbnail,
} from './TopicDetailParts';

interface ConnectedNodeEntry {
  node: GraphConceptNode;
  relation: string;
  edgeId: string;
}

export type { LazyNodeDetailsState, WikidataPanelState };

interface TopicInfoPanelProps {
  selectedNode: GraphConceptNode;
  selectedEdge?: GraphRelationshipEdge | null;
  edgeSourceNode?: GraphConceptNode | null;
  edgeTargetNode?: GraphConceptNode | null;
  knowledgeTopic?: KnowledgeTopic | null;
  wikidataState?: WikidataPanelState;
  lazyNodeDetails?: LazyNodeDetailsState | null;
  connectedEntries: ConnectedNodeEntry[];
  canExpand: boolean;
  expansionStatus: NodeExpansionStatus;
  expansionError?: string | null;
  /** Shown for an expanded node whose Wikidata connections were incomplete (a partial result). */
  expansionNote?: string | null;
  graphLimitReached?: boolean;
  onExpandNode: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge?: (edgeId: string | null) => void;
  onRetryLazyNodeDetails?: (nodeId: string) => void;
  isNodeSpoilerHidden?: boolean;
  isEdgeSpoilerHidden?: boolean;
  hiddenSpoilerNodeIds?: Set<string>;
  hiddenSpoilerEdgeIds?: Set<string>;
  onRevealSpoiler?: (itemId: string) => void;
  /** Active spoiler policy and whether spoiler handling applies (fictional/mythological context). */
  spoilerPolicy?: SpoilerPolicy;
  isFictionalContext?: boolean;
  onClose: () => void;
  scrollPositionsRef?: React.MutableRefObject<Map<string, number>>;
}

/** Provenance of one original claim behind a relationship (statement, qualifiers, references, source). */
function EvidenceDetails({
  claim,
  hideQualifiers = false,
}: {
  claim: GraphRelationshipEdge;
  hideQualifiers?: boolean;
}) {
  return (
    <div className="mt-1.5 space-y-1 text-[11px] text-[#9CA3AF]">
      {claim.continuity && (
        <p>
          Continuity: <span className="text-[#F2EFE9]">{claim.continuity}</span>
        </p>
      )}
      {!hideQualifiers && claim.qualifiers && claim.qualifiers.length > 0 && (
        <ul className="space-y-0.5">
          {claim.qualifiers.map((q, idx) => (
            <li key={`${q.propertyId}-${idx}`}>
              {q.propertyLabel ?? q.propertyId}:{' '}
              <span className="text-[#F2EFE9]">{q.value}</span>
            </li>
          ))}
        </ul>
      )}
      {claim.statementId && (
        <p className="break-all font-mono text-[10px] text-[#6B7280]">
          Statement: {claim.statementId}
          {claim.additionalStatementIds &&
            claim.additionalStatementIds.length > 0 && (
              <span>
                {' '}
                (+{claim.additionalStatementIds.length} supporting claim
                {claim.additionalStatementIds.length > 1 ? 's' : ''})
              </span>
            )}
        </p>
      )}
      <p>
        References:{' '}
        <span className="text-[#F2EFE9]">{claim.references?.length ?? 0}</span>
      </p>
      {claim.provenance && (
        <p>
          Source:{' '}
          {claim.provenance.url ? (
            <a
              href={claim.provenance.url}
              target="_blank"
              rel="noreferrer"
              className="text-[#7DD3FC] hover:underline"
            >
              {claim.provenance.title}
            </a>
          ) : (
            <span className="text-[#F2EFE9]">{claim.provenance.title}</span>
          )}
        </p>
      )}
    </div>
  );
}

function formatCanonLabel(status: CanonStatus): string {
  if (status === 'canon') return 'Canon';
  if (status === 'adaptation-specific') return 'Adaptation-specific';
  if (status === 'non-canon') return 'Non-canon';
  if (status === 'interpretive') return 'Interpretive (Myth/Tradition)';
  if (status === 'not-applicable') return 'Not Applicable';
  return 'Unknown';
}

export function TopicInfoPanel({
  selectedNode,
  selectedEdge,
  edgeSourceNode,
  edgeTargetNode,
  knowledgeTopic,
  wikidataState,
  lazyNodeDetails,
  connectedEntries,
  canExpand,
  expansionStatus,
  expansionError,
  expansionNote,
  graphLimitReached = false,
  onExpandNode,
  onSelectNode,
  onSelectEdge,
  onRetryLazyNodeDetails,
  isNodeSpoilerHidden = false,
  isEdgeSpoilerHidden = false,
  hiddenSpoilerNodeIds,
  hiddenSpoilerEdgeIds,
  onRevealSpoiler,
  spoilerPolicy = 'balanced',
  isFictionalContext = false,
  onClose,
  scrollPositionsRef,
}: TopicInfoPanelProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const activeScrollKey = selectedEdge
    ? `edge:${selectedEdge.id}`
    : `node:${selectedNode.id}`;

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const saved = scrollPositionsRef?.current.get(activeScrollKey) ?? 0;
    el.scrollTop = saved;
  }, [activeScrollKey, scrollPositionsRef]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (el && scrollPositionsRef) {
      scrollPositionsRef.current.set(activeScrollKey, el.scrollTop);
    }
  };

  // Edge Inspection View
  if (selectedEdge && edgeSourceNode && edgeTargetNode) {
    if (isEdgeSpoilerHidden) {
      return (
        <aside
          aria-label="Relationship details"
          className="absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-white/[0.07] bg-[#14171D] p-6 shadow-2xl lg:static lg:w-96 lg:shadow-none"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#999BA5]">
                Relationship
              </span>
              <h2 className="font-editorial mt-1.5 text-2xl font-normal text-[#F0EFEA]">
                Hidden relationship
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onSelectEdge?.(null)}
              aria-label="Back to node details"
              className="rounded-lg border border-white/[0.08] bg-[#191B21] px-2.5 py-1.5 text-xs text-[#999BA5] hover:text-[#F0EFEA]"
            >
              Back
            </button>
          </div>

          <div className="mt-5 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-4 text-xs space-y-3">
            <div className="flex items-start gap-2 text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                This relationship is hidden under your active spoiler policy.
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[#999BA5]">
              {SPOILER_DISCLAIMER}
            </p>
            {onRevealSpoiler && (
              <button
                type="button"
                onClick={() => onRevealSpoiler(selectedEdge.id)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/15 px-3 py-2 text-xs font-medium text-amber-100 hover:bg-amber-400/25"
              >
                <Eye className="h-3.5 w-3.5" />
                Reveal this relationship
              </button>
            )}
          </div>
        </aside>
      );
    }

    const evidence = getRelationshipEvidence(selectedEdge);
    const wikidataUrl = edgeSourceNode.wikidataId
      ? `https://www.wikidata.org/wiki/${encodeURIComponent(edgeSourceNode.wikidataId)}`
      : selectedEdge.provenance?.url;

    return (
      <aside
        aria-label="Relationship details"
        className="absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-white/[0.07] bg-[#14171D] p-6 shadow-2xl lg:static lg:w-96 lg:shadow-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <GitCommitHorizontal className="h-3.5 w-3.5 text-[#8B7CF6]" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                Relationship
              </span>
              {selectedEdge.propertyId && (
                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#7DD3FC]">
                  {selectedEdge.propertyId}
                </span>
              )}
            </div>
            <h2 className="font-editorial mt-1.5 text-2xl font-normal text-[#F2EFE9]">
              {selectedEdge.label}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onSelectEdge?.(null)}
            aria-label="Back to node details"
            className="rounded-lg border border-white/[0.08] bg-[#1A1E26] px-2.5 py-1.5 text-xs text-[#9CA3AF] hover:text-[#F2EFE9]"
          >
            Back
          </button>
        </div>

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="mt-5 flex-1 space-y-4 overflow-y-auto pr-1 text-xs"
        >
          <div className="rounded-xl border border-white/[0.07] bg-[#181C24] p-4">
            <button
              type="button"
              onClick={() => {
                onSelectEdge?.(null);
                onSelectNode(edgeSourceNode.id);
              }}
              className="block w-full text-left hover:text-[#8B7CF6]"
            >
              <span className="text-[10px] uppercase tracking-wider text-[#6B7280]">
                Source Entity
              </span>
              <p className="mt-0.5 text-sm font-medium text-[#F2EFE9]">
                {hiddenSpoilerNodeIds?.has(edgeSourceNode.id)
                  ? 'Spoiler hidden'
                  : edgeSourceNode.title}
              </p>
            </button>

            <div className="my-3 flex items-center gap-2 text-[#8B7CF6]">
              <ArrowRight className="h-3.5 w-3.5" />
              <span className="font-medium">{selectedEdge.label}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                onSelectEdge?.(null);
                onSelectNode(edgeTargetNode.id);
              }}
              className="block w-full text-left hover:text-[#38BDF8]"
            >
              <span className="text-[10px] uppercase tracking-wider text-[#6B7280]">
                Target Entity
              </span>
              <p className="mt-0.5 text-sm font-medium text-[#F2EFE9]">
                {hiddenSpoilerNodeIds?.has(edgeTargetNode.id)
                  ? 'Spoiler hidden'
                  : edgeTargetNode.title}
              </p>
            </button>
          </div>

          {evidence.length > 1 ? (
            <section
              aria-label="Relationship evidence"
              className="space-y-2 rounded-xl border border-white/[0.07] bg-[#181C24] p-4"
            >
              <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                Evidence & Provenance · {evidence.length} claims
              </h3>
              <p className="text-[11px] leading-relaxed text-[#6B7280]">
                These claims state the same relationship in the same context,
                so they are shown once on the graph. Each original claim is
                kept below.
              </p>
              <ul className="space-y-2">
                {evidence.map((claim) => (
                  <li
                    key={claim.id}
                    className="rounded-lg border border-white/[0.06] bg-[#14171D] px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#F2EFE9]">
                        {claim.label}
                      </span>
                      {claim.propertyId && (
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#7DD3FC]">
                          {claim.propertyId}
                        </span>
                      )}
                    </div>
                    <EvidenceDetails claim={claim} />
                  </li>
                ))}
              </ul>
              <p className="pt-1 text-[10px] leading-relaxed text-[#6B7280]">
                Relationships reflect structured claims from the active data
                source and are not independently verified facts.
              </p>
            </section>
          ) : (
            <>
              {selectedEdge.qualifiers && selectedEdge.qualifiers.length > 0 && (
                <div className="rounded-xl border border-white/[0.07] bg-[#181C24] p-4">
                  <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                    Qualifiers
                  </h3>
                  <ul className="mt-2 space-y-1.5">
                    {selectedEdge.qualifiers.map((q, idx) => (
                      <li
                        key={`${q.propertyId}-${idx}`}
                        className="flex items-center justify-between gap-2 text-[#D1D5DB]"
                      >
                        <span className="text-[#9CA3AF]">
                          {q.propertyLabel ?? q.propertyId}
                        </span>
                        <span className="font-medium">{q.value}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-xl border border-white/[0.07] bg-[#181C24] p-4 space-y-2">
                <h3 className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                  Evidence & Provenance
                </h3>
                <EvidenceDetails claim={selectedEdge} hideQualifiers />
                {wikidataUrl && (
                  <a
                    href={wikidataUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#7DD3FC] hover:underline"
                  >
                    Inspect source on Wikidata
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <p className="pt-1 text-[10px] leading-relaxed text-[#6B7280]">
                  Relationships reflect structured claims from the active data
                  source and are not independently verified facts.
                </p>
              </div>
            </>
          )}
        </div>
      </aside>
    );
  }

  // One shared derivation (also used by the Journey view) decides the summary, imagery, sources and freshness.
  const presentation = resolveTopicPresentation({
    selectedNode,
    knowledgeTopic,
    wikidataState,
    lazyNodeDetails,
    spoilerPolicy,
    isFictionalContext,
  });
  const {
    isRetrievedRoot,
    enrichment,
    summary: safeSummary,
    wikipediaSource: activeWikipediaSource,
    wikidataSource: activeWikidataSource,
    loreSource: activeLoreSource,
    wikipediaFreshness,
    wikidataFreshness,
    thumbnail: activeThumbnail,
    classificationNote,
  } = presentation;
  const modeBadge = getModeBadge(
    presentation.effectiveMode,
    enrichment?.classificationLabel
  );
  const displaySummary = safeSummary.text;
  const spoilerStatusInfo = describeSpoilerStatus(selectedNode.spoilerStatus);

  if (isNodeSpoilerHidden) {
    return (
      <aside
        aria-label="Topic details"
        className="absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-white/[0.07] bg-[#14171D] p-6 shadow-2xl lg:static lg:w-96 lg:shadow-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#999BA5]">
              Hidden
            </span>
            <h2 className="font-editorial mt-1.5 text-2xl font-normal text-[#F0EFEA]">
              Spoiler hidden
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close topic panel"
            className="rounded-lg border border-white/[0.08] bg-[#191B21] p-1.5 text-[#999BA5] hover:text-[#F0EFEA] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-4 text-xs space-y-3">
          <div className="flex items-start gap-2 text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>
              This topic is hidden under your active spoiler policy.
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#999BA5]">
            {SPOILER_DISCLAIMER}
          </p>
          {onRevealSpoiler && (
            <button
              type="button"
              onClick={() => onRevealSpoiler(selectedNode.id)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/15 px-3 py-2 text-xs font-medium text-amber-100 hover:bg-amber-400/25"
            >
              <Eye className="h-3.5 w-3.5" />
              Reveal this topic
            </button>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Topic details"
      className="absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-l border-white/[0.07] bg-[#14171D] p-6 shadow-2xl lg:static lg:w-96 lg:shadow-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
              {selectedNode.category}
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${modeBadge.className}`}
            >
              {modeBadge.label}
            </span>
          </div>
          <h2 className="font-editorial mt-1.5 text-2xl font-normal text-[#F2EFE9]">
            {selectedNode.title}
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled
            title="Saving topics is not yet implemented"
            className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#1A1E26] px-2.5 py-1.5 text-xs text-[#6B7280]"
          >
            <Bookmark className="h-3.5 w-3.5" />
            Soon
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close topic panel"
            className="rounded-lg border border-white/[0.08] bg-[#1A1E26] p-1.5 text-[#9CA3AF] hover:text-[#F2EFE9] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="mt-4 flex-1 space-y-5 overflow-y-auto pr-1"
      >
        {classificationNote && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
              knowledgeTopic?.isDisambiguation ||
              enrichment?.classification === 'disambiguation'
                ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                : 'border-white/[0.08] bg-[#181C24] text-[#9CA3AF]'
            }`}
          >
            <AlertTriangle
              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                knowledgeTopic?.isDisambiguation ||
                enrichment?.classification === 'disambiguation'
                  ? 'text-amber-300'
                  : 'text-[#8B7CF6]'
              }`}
            />
            <span>{classificationNote}</span>
          </div>
        )}

        {activeThumbnail && (
          <TopicThumbnail thumbnail={activeThumbnail} alt={selectedNode.title} />
        )}

        {/* Lazy details loading/status for connected Wikidata nodes */}
        {!isRetrievedRoot &&
          lazyNodeDetails &&
          lazyNodeDetails.nodeId === selectedNode.id && (
            <LazyDetailsStatus
              details={lazyNodeDetails}
              onRetry={onRetryLazyNodeDetails}
            />
          )}

        <p className="text-sm leading-relaxed text-[#9CA3AF]">
          {displaySummary}
        </p>
        {safeSummary.isReviewedSubstitute && (
          <p className="text-[11px] leading-relaxed text-[#6B7280]">
            Showing the reviewed summary because Cautious mode only displays
            text that has been reviewed for spoilers. Switch to Balanced to
            read the live Wikipedia summary.
          </p>
        )}

        {selectedNode.tags && selectedNode.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedNode.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-white/[0.07] bg-[#1A1E26] px-2.5 py-1 text-xs text-[#9CA3AF]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {canExpand && (
          <ExpandConnectionsControl
            nodeId={selectedNode.id}
            status={expansionStatus}
            graphLimitReached={graphLimitReached}
            error={expansionError}
            note={expansionNote}
            onExpand={onExpandNode}
          />
        )}

        {/* Fictional Universe & Continuity Metadata */}
        {(isRetrievedRoot && enrichment?.fictionalMeta) ||
        selectedNode.universeName ||
        selectedNode.fictionalCategory ||
        selectedNode.canonStatus ? (
          <section
            aria-label="Universe and continuity"
            className="rounded-xl border border-[#8B7CF6]/25 bg-[#181B25] p-3.5 text-xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[#F2EFE9]">
                Universe & Continuity
              </span>
              <span className="rounded-full bg-[#8B7CF6]/15 px-2 py-0.5 text-[10px] font-medium text-[#A89CF8]">
                {enrichment?.fictionalMeta?.category ??
                  selectedNode.fictionalCategory ??
                  selectedNode.category}
              </span>
            </div>

            <div className="space-y-1.5 text-[#9CA3AF]">
              <p>
                Universe:{' '}
                <span className="text-[#F2EFE9]">
                  {enrichment?.universe?.name ??
                    selectedNode.universeName ??
                    'Unknown'}
                </span>
              </p>
              {enrichment?.universe?.description && (
                <p className="text-[11px] leading-relaxed text-[#6B7280]">
                  {enrichment.universe.description}
                </p>
              )}
              {(selectedNode.continuity ||
                enrichment?.fictionalMeta?.adaptationContext) && (
                <p>
                  Continuity:{' '}
                  <span className="text-[#F2EFE9]">
                    {selectedNode.continuity ??
                      enrichment?.fictionalMeta?.adaptationContext}
                  </span>
                </p>
              )}
              <p>
                Canon status:{' '}
                <span className="text-[#F2EFE9]">
                  {formatCanonLabel(
                    selectedNode.canonStatus ??
                      enrichment?.fictionalMeta?.canonStatus ??
                      'unknown'
                  )}
                </span>
              </p>
              <p
                data-spoiler-tone={spoilerStatusInfo.tone}
                className={`text-[10px] ${
                  spoilerStatusInfo.tone === 'reviewed-safe'
                    ? 'text-emerald-300/90'
                    : spoilerStatusInfo.tone === 'spoiler'
                      ? 'text-amber-300/90'
                      : 'text-[#6B7280]'
                }`}
              >
                Spoiler status: {spoilerStatusInfo.label} —{' '}
                {spoilerStatusInfo.description}
                {selectedNode.spoilerStatus === 'reviewed-safe' &&
                  selectedNode.spoilerReviewNote && (
                    <span className="block text-[#6B7280]">
                      Review note: {selectedNode.spoilerReviewNote}
                    </span>
                  )}
              </p>
            </div>
          </section>
        ) : null}

        {/* Conflicting Claims (preserved transparently without overwriting) */}
        {selectedNode.conflicts && selectedNode.conflicts.length > 0 && (
          <section
            aria-label="Conflicting claims"
            className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-3.5 text-xs space-y-2"
          >
            <span className="font-medium text-amber-200">
              Source Differences Preserved
            </span>
            <ul className="space-y-2">
              {selectedNode.conflicts.map((conflict, idx) => (
                <li key={idx} className="space-y-1 text-[11px]">
                  <p className="font-medium text-[#F2EFE9]">{conflict.field}</p>
                  <p className="text-[#9CA3AF]">
                    <span className="text-[#7DD3FC]">{conflict.localSource}:</span>{' '}
                    {conflict.localClaim}
                  </p>
                  <p className="text-[#9CA3AF]">
                    <span className="text-[#A89CF8]">{conflict.remoteSource}:</span>{' '}
                    {conflict.remoteClaim}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Structured Knowledge (Wikidata) */}
        {isRetrievedRoot && wikidataState && wikidataState.status !== 'idle' && (
          <section
            aria-label="Structured Knowledge"
            className="rounded-xl border border-white/[0.07] bg-[#181C24] p-3.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-[#F2EFE9]">
                <Database className="h-3.5 w-3.5 text-[#8B7CF6]" />
                <span>Structured Knowledge</span>
              </div>
              {enrichment?.entity.id && (
                <a
                  href={enrichment.entity.source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#7DD3FC] hover:underline"
                >
                  {enrichment.entity.id}
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>

            {wikidataState.status === 'loading' && (
              <div className="mt-3 flex items-center gap-2 text-[#9CA3AF]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8B7CF6]" />
                <span>Retrieving Wikidata relationships…</span>
              </div>
            )}

            {wikidataState.status === 'unavailable' && (
              <p className="mt-2.5 text-[#6B7280]">
                No Wikidata entity ID is linked to this Wikipedia article.
              </p>
            )}

            {wikidataState.status === 'error' && (
              <p className="mt-2.5 text-amber-300/90">
                {wikidataState.error ??
                  'Wikidata enrichment is currently unavailable.'}
              </p>
            )}

            {wikidataState.status === 'ready' && enrichment && (
              <>
                {wikidataFreshness.kind === 'stale' && (
                  <p
                    role="status"
                    data-knowledge-freshness="stale"
                    className="mt-2 text-[11px] text-amber-300/90"
                  >
                    {wikidataFreshness.text}
                  </p>
                )}
                {enrichment.partial && (
                  <p
                    role="status"
                    data-knowledge-partial="true"
                    className="mt-2 text-[11px] leading-relaxed text-amber-300/90"
                  >
                    {describeIncompleteness(enrichment.incompleteReasons) ??
                      'Partial result: some Wikidata details could not be loaded.'}{' '}
                    The relationships shown are real, but the list may be
                    incomplete.
                  </p>
                )}

                {enrichment.relationships.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {enrichment.relationships.map((rel) => {
                      // Same protection as the graph and "Connected in Graph": a redacted target or relationship
                      // is not named here either.
                      const redaction = resolveStructuredRelationshipRedaction({
                        targetId: rel.targetId,
                        relationLabel: rel.label,
                        connected: connectedEntries,
                        hiddenNodeIds: hiddenSpoilerNodeIds,
                        hiddenEdgeIds: hiddenSpoilerEdgeIds,
                        policy: spoilerPolicy,
                        isMythological:
                          enrichment.classification === 'mythological',
                        isFictionalContext,
                      });
                      return (
                        <li
                          key={rel.id}
                          data-spoiler-hidden={
                            redaction.hideTarget || redaction.hideRelation
                              ? 'true'
                              : undefined
                          }
                          className="rounded-lg border border-white/[0.06] bg-[#14171D] px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-[#6B7280]">
                            <span className="truncate">
                              {redaction.hideRelation
                                ? 'Hidden relationship'
                                : rel.label}
                            </span>
                            {!redaction.hideRelation && (
                              <span className="font-mono text-[9px] text-[#525866]">
                                {rel.propertyId}
                              </span>
                            )}
                          </div>
                          <p
                            className={`mt-0.5 text-xs font-medium ${
                              redaction.hideTarget
                                ? 'italic text-[#999BA5]'
                                : 'text-[#F2EFE9]'
                            }`}
                          >
                            {redaction.hideTarget
                              ? 'Spoiler hidden'
                              : rel.targetLabel}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2.5 text-[#6B7280]">
                    No suitable discovery relationships were extracted for this
                    entity.
                  </p>
                )}

                <p className="mt-3 border-t border-white/[0.06] pt-2.5 text-[10px] leading-relaxed text-[#6B7280]">
                  Statements retrieved from{' '}
                  <a
                    href={enrichment.entity.source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#9CA3AF] hover:underline"
                  >
                    Wikidata
                  </a>{' '}
                  (CC0 1.0). Claims are community-curated and not independently
                  verified.
                </p>
              </>
            )}
          </section>
        )}

        {/* Source & Attribution */}
        <SourceAttribution
          selectedNode={selectedNode}
          activeWikipediaSource={activeWikipediaSource}
          activeWikidataSource={activeWikidataSource}
          activeLoreSource={activeLoreSource}
          wikipediaFreshness={wikipediaFreshness}
          wikidataFreshness={wikidataFreshness}
        />

        {/* Connected nodes in current graph */}
        <div className="border-t border-white/[0.07] pt-5">
          <h3 className="text-xs font-medium uppercase tracking-wider text-[#6B7280]">
            Connected in Graph ({connectedEntries.length})
          </h3>
          {connectedEntries.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {connectedEntries.map(({ node, relation, edgeId }) => {
                const isConnectedNodeHidden =
                  hiddenSpoilerNodeIds?.has(node.id) ?? false;
                const isConnectedEdgeHidden =
                  hiddenSpoilerEdgeIds?.has(edgeId) ?? false;
                const displayNodeTitle = isConnectedNodeHidden
                  ? 'Spoiler hidden'
                  : node.title;
                const displayRelation = isConnectedEdgeHidden
                  ? 'Hidden relationship'
                  : relation;
                const revealTargetId = isConnectedNodeHidden
                  ? node.id
                  : edgeId;

                return (
                  <li key={edgeId}>
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#1A1E26] px-3.5 py-2.5 transition-colors hover:border-[#8B7CF6]/40 hover:bg-[#212631]">
                      <button
                        type="button"
                        onClick={() => onSelectNode(node.id)}
                        aria-label={
                          isConnectedNodeHidden
                            ? 'Inspect protected topic'
                            : node.title
                        }
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`truncate text-sm font-medium ${
                            isConnectedNodeHidden
                              ? 'italic text-[#999BA5]'
                              : 'text-[#F2EFE9]'
                          }`}
                        >
                          {displayNodeTitle}
                        </p>
                        <p className="truncate text-xs text-[#6B7280]">
                          {displayRelation}
                        </p>
                      </button>
                      {(isConnectedNodeHidden || isConnectedEdgeHidden) &&
                        onRevealSpoiler && (
                          <button
                            type="button"
                            onClick={() => onRevealSpoiler(revealTargetId)}
                            aria-label="Reveal hidden connection"
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-amber-400/20"
                          >
                            <Eye className="h-3 w-3" />
                            Reveal
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => onSelectEdge?.(edgeId)}
                        aria-label={
                          isConnectedEdgeHidden
                            ? 'Inspect hidden relationship'
                            : `Inspect ${relation} relationship`
                        }
                        className="shrink-0 rounded-md border border-white/[0.08] bg-[#14171D] px-2 py-1 text-[10px] text-[#9CA3AF] hover:text-[#F2EFE9]"
                      >
                        Edge
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-[#6B7280]">
              No connected nodes in the graph yet.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
