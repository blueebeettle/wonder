import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, Loader2 } from 'lucide-react';
import {
  clearKnowledgeStorage,
  formatStorageSize,
  loadKnowledgeStorageSnapshot,
  type KnowledgeClearOutcome,
  type KnowledgeStorageSnapshot,
} from '../services/knowledge/knowledgeStorage';

export interface KnowledgeStorageViewProps {
  /** `null` while the figures are being read. */
  snapshot: KnowledgeStorageSnapshot | null;
  confirming: boolean;
  clearing: boolean;
  /** What the last clear actually did, if one has run. */
  result: KnowledgeClearOutcome | null;
  onRequestClear: () => void;
  onCancelClear: () => void;
  onConfirmClear: () => void;
}

function describeMemoryMode(snapshot: KnowledgeStorageSnapshot): string {
  return snapshot.degradedCode === 'UNAVAILABLE'
    ? 'Persistent storage isn’t available in this browser, so saved knowledge is kept in memory for this session only.'
    : 'Persistent storage couldn’t be opened right now, so saved knowledge is kept in memory for this session only.';
}

function describePendingClear(snapshot: KnowledgeStorageSnapshot): string {
  return snapshot.clearDurable
    ? 'A clear couldn’t be applied to storage yet. Saved knowledge is hidden and will stay hidden after a reload; Wonder retries automatically.'
    : 'A clear couldn’t be applied to storage yet. Saved knowledge is hidden for now, but it may reappear after a reload.';
}

function ResultMessage({ result }: { result: KnowledgeClearOutcome }) {
  if (result.status === 'cleared') {
    return (
      <p className="flex items-start gap-1.5 text-xs text-[#67D9E8]">
        <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />
        <span>Saved knowledge cleared.</span>
      </p>
    );
  }
  return (
    <p
      className={`flex items-start gap-1.5 text-xs ${
        result.status === 'hidden' ? 'text-amber-300/90' : 'text-rose-300/90'
      }`}
    >
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>
        {result.status === 'hidden'
          ? 'Saved knowledge is hidden, but storage couldn’t be cleared yet. It stays hidden after a reload and Wonder will retry automatically.'
          : 'Couldn’t clear saved knowledge. Some of it may reappear after you reload. Try again.'}
      </span>
    </p>
  );
}

/** Presentational: everything it shows comes from its props, so it renders the same on the server and client. */
export function KnowledgeStorageView({
  snapshot,
  confirming,
  clearing,
  result,
  onRequestClear,
  onCancelClear,
  onConfirmClear,
}: KnowledgeStorageViewProps) {
  return (
    <section
      aria-label="Knowledge Storage"
      className="rounded-xl border border-white/[0.07] bg-[#191B21] p-6"
    >
      <div className="flex items-center gap-2">
        <Database className="h-4 w-4 text-[#67D9E8]" />
        <h2 className="text-sm font-medium text-[#F0EFEA]">Knowledge Storage</h2>
      </div>
      <p className="mt-1 text-xs text-[#999BA5]">
        Wonder saves Wikipedia and Wikidata results on this device so topics you
        have opened load faster and may still open when a source can’t be
        reached. This is not a full offline mode.
      </p>

      {snapshot === null ? (
        <p className="mt-4 flex items-center gap-2 text-xs text-[#999BA5]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#67D9E8]" />
          Reading storage…
        </p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-[auto_1fr]">
            <dt className="text-[#999BA5]">Storage</dt>
            <dd className="text-[#F0EFEA]">
              {snapshot.backend === 'indexeddb'
                ? 'Saved on this device'
                : 'Memory only (this session)'}
            </dd>

            <dt className="text-[#999BA5]">Size</dt>
            <dd className="text-[#F0EFEA]">
              {snapshot.usedBytes === null
                ? 'Unknown'
                : `About ${formatStorageSize(snapshot.usedBytes)}`}{' '}
              <span className="text-[#999BA5]">
                of {formatStorageSize(snapshot.limitBytes)} limit
              </span>
            </dd>

            <dt className="text-[#999BA5]">Saved items</dt>
            <dd className="text-[#F0EFEA]">
              {snapshot.recordCount === null ? 'Unknown' : snapshot.recordCount}
            </dd>
          </dl>

          {snapshot.backend === 'memory' && (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-300/90">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>{describeMemoryMode(snapshot)}</span>
            </p>
          )}

          {snapshot.clearPending && (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-300/90">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>{describePendingClear(snapshot)}</span>
            </p>
          )}
        </>
      )}

      <div className="mt-5" aria-live="polite">
        {result && !confirming && <ResultMessage result={result} />}
      </div>

      <div className="mt-3">
        {confirming ? (
          <div
            role="group"
            aria-label="Confirm clearing saved knowledge"
            className="rounded-xl border border-white/[0.08] bg-[#15171C] p-4"
          >
            <p className="text-xs font-medium text-[#F0EFEA]">
              Clear all saved knowledge?
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#999BA5]">
              Topics will be fetched from Wikipedia and Wikidata again. Your
              preferences, spoiler settings and exploration history are kept.
            </p>
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onConfirmClear}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-300/30 bg-[#1C1B21] px-4 py-2 text-xs font-medium text-rose-200 transition-colors hover:border-rose-300/50"
              >
                Clear saved knowledge
              </button>
              <button
                type="button"
                onClick={onCancelClear}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#15171C] px-4 py-2 text-xs font-medium text-[#999BA5] transition-colors hover:text-[#F0EFEA]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onRequestClear}
            disabled={clearing || snapshot === null}
            className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#15171C] px-4 py-2.5 text-xs font-medium text-[#F0EFEA] transition-colors hover:border-[#67D9E8]/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {clearing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {clearing ? 'Clearing…' : 'Clear knowledge cache'}
          </button>
        )}
      </div>
    </section>
  );
}

/** Reads the real figures once when shown, and again after each clear — never while rendering. */
export function KnowledgeStorageSection() {
  const [snapshot, setSnapshot] = useState<KnowledgeStorageSnapshot | null>(
    null
  );
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [result, setResult] = useState<KnowledgeClearOutcome | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void loadKnowledgeStorageSnapshot().then((next) => {
      if (mounted.current) setSnapshot(next);
    });
    return () => {
      mounted.current = false;
    };
  }, []);

  const confirmClear = useCallback(async () => {
    setConfirming(false);
    setClearing(true);
    setResult(null);
    let outcome: KnowledgeClearOutcome;
    try {
      outcome = await clearKnowledgeStorage();
    } catch {
      outcome = { status: 'failed' };
    }
    const next = await loadKnowledgeStorageSnapshot();
    if (!mounted.current) return;
    setResult(outcome);
    setSnapshot(next);
    setClearing(false);
  }, []);

  return (
    <KnowledgeStorageView
      snapshot={snapshot}
      confirming={confirming}
      clearing={clearing}
      result={result}
      onRequestClear={() => setConfirming(true)}
      onCancelClear={() => setConfirming(false)}
      onConfirmClear={() => void confirmClear()}
    />
  );
}
