import { ExternalLink } from 'lucide-react';
import { validateExternalReferenceUrl } from '../../services/knowledge/urlPolicy';
import type { KnowledgeFreshnessNotice } from '../../services/knowledge/knowledgeFreshness';
import type { GraphConceptNode } from '../../types/graph';
import type { KnowledgeSource } from '../../types/knowledge';

interface SourceAttributionProps {
  selectedNode: Pick<GraphConceptNode, 'wikidataId' | 'source'>;
  activeWikipediaSource?: KnowledgeSource;
  activeWikidataSource?: KnowledgeSource;
  activeLoreSource?: KnowledgeSource;
  wikipediaFreshness: KnowledgeFreshnessNotice;
  wikidataFreshness: KnowledgeFreshnessNotice;
}

/**
 * Where a topic's knowledge came from — licences, revisions, links and the freshness of any saved copy. One
 * component for the Graph's info panel and the Journey view, so both credit sources in exactly the same words.
 */
export function SourceAttribution({
  selectedNode,
  activeWikipediaSource,
  activeWikidataSource,
  activeLoreSource,
  wikipediaFreshness,
  wikidataFreshness,
}: SourceAttributionProps) {
  if (
    !activeWikipediaSource &&
    !activeWikidataSource &&
    !activeLoreSource &&
    !selectedNode.source
  ) {
    return null;
  }

  return (
    <div className="rounded-xl border border-white/[0.07] bg-[#181C24] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-[#F2EFE9]">
          Source & Attribution
        </span>
        {selectedNode.wikidataId && (
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#9CA3AF]">
            {selectedNode.wikidataId}
          </span>
        )}
      </div>

      {activeLoreSource && (
        <div className="mt-2.5 space-y-1.5 text-[#9CA3AF]">
          <p>
            Lore Pack:{' '}
            <span className="text-[#F2EFE9]">
              {activeLoreSource.title}
            </span>
          </p>
          {activeLoreSource.license && (
            <p>
              Pack license:{' '}
              {activeLoreSource.licenseUrl &&
              validateExternalReferenceUrl(activeLoreSource.licenseUrl) ? (
                <a
                  href={validateExternalReferenceUrl(activeLoreSource.licenseUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#7DD3FC] hover:underline"
                >
                  {activeLoreSource.license}
                </a>
              ) : (
                activeLoreSource.license
              )}
            </p>
          )}
          {activeLoreSource.url &&
            validateExternalReferenceUrl(activeLoreSource.url) && (
            <a
              href={validateExternalReferenceUrl(activeLoreSource.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 md:min-h-0 text-[#A89CF8] hover:underline"
            >
              View reference source
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {activeWikipediaSource && (
        <div
          className={`${activeLoreSource ? 'mt-3 border-t border-white/[0.06] pt-2.5' : 'mt-2.5'} space-y-1.5 text-[#9CA3AF]`}
        >
          <p>
            Summary source:{' '}
            <span className="text-[#F2EFE9]">English Wikipedia</span>
            {activeWikipediaSource.revisionId && (
              <span className="text-[#6B7280]">
                {' '}
                (rev {activeWikipediaSource.revisionId})
              </span>
            )}
          </p>
          {wikipediaFreshness.kind !== 'none' && (
            <p
              data-knowledge-freshness={wikipediaFreshness.kind}
              className={
                wikipediaFreshness.kind === 'stale'
                  ? 'text-[11px] leading-relaxed text-amber-300/90'
                  : 'text-[11px] text-[#6B7280]'
              }
            >
              {wikipediaFreshness.text}
            </p>
          )}
          {activeWikipediaSource.license && (
            <p>
              Text license:{' '}
              {activeWikipediaSource.licenseUrl &&
              validateExternalReferenceUrl(activeWikipediaSource.licenseUrl) ? (
                <a
                  href={validateExternalReferenceUrl(
                    activeWikipediaSource.licenseUrl
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#7DD3FC] hover:underline"
                >
                  {activeWikipediaSource.license}
                </a>
              ) : (
                activeWikipediaSource.license
              )}
            </p>
          )}
          {activeWikipediaSource.mediaLicenseNote && (
            <p className="text-[11px] leading-relaxed text-[#6B7280]">
              {activeWikipediaSource.mediaLicenseNote}
            </p>
          )}
          {activeWikipediaSource.url &&
            validateExternalReferenceUrl(activeWikipediaSource.url) && (
            <a
              href={validateExternalReferenceUrl(activeWikipediaSource.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 md:min-h-0 text-[#8B7CF6] hover:underline"
            >
              Read article on Wikipedia
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {activeWikidataSource && (
        <div
          className={`${activeWikipediaSource ? 'mt-3 border-t border-white/[0.06] pt-2.5' : 'mt-2.5'} space-y-1.5 text-[#9CA3AF]`}
        >
          <p>
            Structured entity:{' '}
            <span className="text-[#F2EFE9]">Wikidata</span>{' '}
            <span className="text-[#6B7280]">(CC0 1.0)</span>
          </p>
          {wikidataFreshness.kind === 'saved' && (
            <p
              data-knowledge-freshness="saved"
              className="text-[11px] text-[#6B7280]"
            >
              {wikidataFreshness.text}
            </p>
          )}
          {activeWikidataSource.url &&
            validateExternalReferenceUrl(activeWikidataSource.url) && (
            <a
              href={validateExternalReferenceUrl(activeWikidataSource.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 md:min-h-0 text-[#7DD3FC] hover:underline"
            >
              View entity on Wikidata
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {!activeWikipediaSource &&
        !activeWikidataSource &&
        !activeLoreSource &&
        selectedNode.source && (
          <div className="mt-2.5 space-y-1.5 text-[#9CA3AF]">
            <p>
              Provider:{' '}
              <span className="text-[#F2EFE9]">Curated Local Dataset</span>
            </p>
          </div>
        )}
    </div>
  );
}
