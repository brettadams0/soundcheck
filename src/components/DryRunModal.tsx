import React, { useRef } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { useEscapeKey } from '../utils/useEscapeKey';
import { useDialogFocus } from '../utils/useDialogFocus';

export const DryRunModal: React.FC = () => {
  const { pendingMutation, isMutating, confirmMutation, cancelMutation } = useSoundcheck();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const isOpen = Boolean(pendingMutation);
  useEscapeKey(isOpen && !isMutating, cancelMutation);
  useDialogFocus(isOpen, panelRef);
  if (!pendingMutation) return null;

  const { plan } = pendingMutation;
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
            <div className="section-label">Dry-Run Diff Preview · Snapshot Protected</div>
            <h2 id="dry-run-title" className="card-title" style={{ marginTop: 4 }}>
              {plan.title}
            </h2>
            <p className="card-subtitle">{plan.summary}</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={cancelMutation}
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

          {plan.warnings.length > 0 && (
            <div className="callout callout-warn">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="stack-sm">
                {plan.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          <div className="diff-list" aria-label="Planned changes">
            {plan.diffs.slice(0, 80).map((item, idx) => (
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
            {plan.diffs.length > 80 && (
              <div className="diff-item muted text-xs">
                …and {plan.diffs.length - 80} additional items in this batch.
              </div>
            )}
          </div>

          <div className="callout callout-ok">
            <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <p className="text-sm">
              A full restore snapshot is captured automatically before applying. You can reverse this action in one click from Action History.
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
            disabled={isMutating}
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
