import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { useEscapeKey } from '../utils/useEscapeKey';
import { useDialogFocus } from '../utils/useDialogFocus';

const SAVED_DATE_ACTIONS = new Set([
  'dedupe_liked', 'prune_stale', 'prune_stale_likes', 'remove_albums', 'remove_skipped_likes', 'sweep_episodes', 'sweep_unavailable',
]);
const REWRITE_ACTIONS = new Set(['dedupe_playlist', 'shuffle_playlist', 'sort_playlist']);

export const DryRunModal: React.FC = () => {
  const { dataMode, pendingMutation, isMutating, confirmMutation, cancelMutation } = useSoundcheck();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const isOpen = Boolean(pendingMutation);
  useEscapeKey(isOpen && !isMutating, cancelMutation);
  useDialogFocus(isOpen, panelRef);
  const [page, setPage] = useState(0);
  // This dialog stays mounted between previews.
  useEffect(() => setPage(0), [pendingMutation]);
  const pageSize = 40;
  const start = page * pageSize;
  if (!pendingMutation) return null;

  const { plan } = pendingMutation;
  const warnings = dataMode === 'live' && REWRITE_ACTIONS.has(plan.actionType)
    ? [...plan.warnings, 'An interrupted rewrite can leave the playlist shorter until you undo it.']
    : plan.warnings;
  const removes = plan.diffs.filter((d) => d.op === 'remove').length;
  const adds = plan.diffs.filter((d) => d.op === 'add').length;
  const moves = plan.diffs.filter((d) => d.op === 'move' || d.op === 'update').length;

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dry-run-title"
      data-testid="dry-run-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isMutating) cancelMutation();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="modal-panel">
        <div className="modal-header">
          <div>
            <div className="section-label">{dataMode === 'live' ? 'Review Spotify changes' : dataMode === 'sample' ? 'Practice only · Resets on reload' : 'Local preview · Spotify stays unchanged'}</div>
            <h2 id="dry-run-title" className="card-title" style={{ marginTop: 4 }}>
              {plan.title}
            </h2>
            <p className="card-subtitle">{plan.summary}</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={cancelMutation}
            disabled={isMutating}
            aria-label="Cancel preview"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          <div className="row-wrap">
            <span className="badge">Target: {plan.targetName}</span>
            {adds > 0 && <span className="badge badge-ok">+{adds} add</span>}
            {removes > 0 && <span className="badge badge-danger">-{removes} remove</span>}
            {moves > 0 && <span className="badge badge-brass">{moves} update/reorder</span>}
          </div>

          {warnings.length > 0 && (
            <div className="callout callout-warn">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="stack-sm">
                {warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          <div key={page} className="diff-list" aria-label="Planned changes" tabIndex={0} role="region">
            {plan.diffs.slice(start, start + pageSize).map((item, idx) => (
              <div key={idx} className={`diff-item diff-op-${item.op === 'update' ? 'move' : item.op}`}>
                <div className="min-w-0 flex-1">
                  <div className="truncate" style={{ fontWeight: 600 }}>
                    {item.op === 'add' ? '+ ' : item.op === 'remove' ? '− ' : '↻ '}
                    {item.label}
                  </div>
                  <div className="text-xs muted truncate">{item.detail}</div>
                </div>
                <span className="badge">{item.op}</span>
              </div>
            ))}
          </div>
          {plan.diffs.length > pageSize && (
            <div className="row-between row-wrap">
              <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span role="status">{start + 1}–{Math.min(start + pageSize, plan.diffs.length)} of {plan.diffs.length}</span>
              <button className="btn" disabled={start + pageSize >= plan.diffs.length} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}

          <div className="callout callout-ok">
            <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <p className="text-sm">
              {dataMode === 'live' && plan.actionType === 'upload_cover'
                ? 'Spotify cannot restore the old artwork. Save a copy before continuing.'
                : 'Undo this edit in Action History. Restore the most recent edit first.'}
              {dataMode === 'live' && SAVED_DATE_ACTIONS.has(plan.actionType) && ' Undo saves these again, so Spotify will show today as the saved date.'}
            </p>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn"
            onClick={cancelMutation}
            disabled={isMutating}
            data-testid="dry-run-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void confirmMutation()}
            disabled={isMutating || !plan.diffs.length}
            data-testid="dry-run-confirm"
          >
            <CheckCircle2 size={16} />
            {isMutating ? 'Applying…' : `Apply ${plan.diffs.length} Change${plan.diffs.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
