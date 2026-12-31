import React, { useRef } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { formatShortDate } from '../utils/format';
import { useEscapeKey } from '../utils/useEscapeKey';
import { useDialogFocus } from '../utils/useDialogFocus';
import type { LiveUndo } from '../types/domain';

function liveChangeCounts(change: LiveUndo) {
  const unconfirmed = new Set(change.unconfirmedRemovedUris);
  const removed = [...new Set(change.removedUris)].filter(uri => !unconfirmed.has(uri));
  const songs = removed.filter(uri => uri.startsWith('spotify:track:')).length;
  const other = removed.length - songs;
  const created = new Set(change.created);
  const edited = change.orders.filter(order => !created.has(order.id)).length;
  const count = (total: number, item: string, verb: string) =>
    total > 0 ? `${total} ${item}${total === 1 ? '' : 's'} ${verb}` : '';
  return [
    count(songs, 'song', 'removed'),
    count(other, 'other library item', 'removed'),
    count(unconfirmed.size, 'library change', 'unconfirmed'),
    count(edited, 'playlist', 'edited'),
    count(created.size, 'playlist', 'created'),
  ].filter(Boolean).join(' · ');
}

export const ActionHistoryDrawer: React.FC = () => {
  const { historyOpen, setHistoryOpen, actionHistory, undoAction, pendingMutation, activeWizardId } = useSoundcheck();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const isTopOverlay = historyOpen && !pendingMutation && !activeWizardId;
  useEscapeKey(isTopOverlay, () => setHistoryOpen(false));
  useDialogFocus(isTopOverlay, panelRef);
  if (!historyOpen) return null;

  return (
    <div
      className="overlay-backdrop drawer-align"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
      data-testid="action-history-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) setHistoryOpen(false);
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="drawer-panel">
        <div className="drawer-header">
          <div>
            <div className="section-label">Restore Snapshots</div>
            <h2 id="history-drawer-title" className="card-title" style={{ marginTop: 4 }}>
              Action History
            </h2>
            <p className="card-subtitle">Undo your edits in order, starting with the most recent.</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setHistoryOpen(false)}
            aria-label="Close action history"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body stack-md">
          {actionHistory.length === 0 ? (
            <div className="callout">
              <History size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <p className="text-sm">
                No edits applied yet. Run any cleanup wizard, playlist edit, or podcast sweep to create a snapshot here.
              </p>
            </div>
          ) : (
            actionHistory.map((action) => (
              <div key={action.id} className="card card-compact stack-sm">
                <div className="row-between">
                  <strong className="text-sm">{action.title}</strong>
                  <span className={`badge ${action.undone ? '' : 'badge-ok'}`}>
                    {action.undone ? 'Restored' : (action.liveUndo && liveChangeCounts(action.liveUndo)) || `${action.itemsAffected} changes`}
                  </span>
                </div>
                <p className="text-xs muted">{action.summary}</p>
                <div className="row-between">
                  <span className="font-mono text-xs muted">
                    {formatShortDate(action.timestamp)} · {action.timestamp.slice(11, 16)} UTC
                  </span>
                  {action === actionHistory.find(a => !a.undone) && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void undoAction(action.id)}
                      data-testid={`undo-action-${action.id}`}
                    >
                      <RotateCcw size={13} />
                      Undo &amp; Restore
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
