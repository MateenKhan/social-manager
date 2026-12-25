import type { ReactElement } from 'react';
import { useManager, useManagerState } from './context';

/** The short message at the bottom, with Undo when the last action can be taken back. It is read out by screen readers. */
export function ToastArea(): ReactElement {
  const { store, strings } = useManager();
  const toast = useManagerState((state) => state.toast);
  return (
    <div className="sm-live" role="status" aria-live="polite">
      {toast ? (
        <div className="sm-toast" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo ? (
            <button
              type="button"
              onClick={() => {
                const undo = toast.undo;
                store.clearToast();
                undo?.();
              }}
            >
              {strings.undo}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
