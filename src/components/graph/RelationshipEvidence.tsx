import type { GraphRelationshipEdge } from '../../types/graph';
import { validateExternalReferenceUrl } from '../../services/knowledge/urlPolicy';

/** Provenance of one original claim behind a relationship (statement, qualifiers, references, source). */
export function EvidenceDetails({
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
          {claim.provenance.url &&
          validateExternalReferenceUrl(claim.provenance.url) ? (
            <a
              href={validateExternalReferenceUrl(claim.provenance.url)}
              target="_blank"
              rel="noopener noreferrer"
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

/**
 * Shared list of all original claims backing a grouped or single relationship.
 * Used by both TopicInfoPanel and JourneyView so provenance is never duplicated or diverged.
 */
export function RelationshipEvidenceList({
  claims,
  compact = false,
}: {
  claims: GraphRelationshipEdge[];
  compact?: boolean;
}) {
  if (claims.length === 0) return null;

  return (
    <div className="space-y-2">
      {!compact && claims.length > 1 && (
        <p className="text-[11px] leading-relaxed text-[#6B7280]">
          These claims state the same relationship in the same context, so they
          are shown once on the graph. Each original claim is kept below.
        </p>
      )}
      <ul className="space-y-2">
        {claims.map((claim) => (
          <li
            key={claim.id}
            className="rounded-lg border border-white/[0.06] bg-[#14171D] px-3 py-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F2EFE9]">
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
      <p className="pt-0.5 text-[10px] leading-relaxed text-[#6B7280]">
        Relationships reflect structured claims from the active data source
        and are not independently verified facts.
      </p>
    </div>
  );
}
