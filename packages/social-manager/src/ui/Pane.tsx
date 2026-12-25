import { type KeyboardEvent, type ReactElement, type ReactNode, useEffect, useRef } from 'react';
import { cx } from './kit';

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const canTakeFocus = (element: HTMLElement): boolean => element.getClientRects().length > 0 || element === document.activeElement;

export interface PaneProps {
  label: string;
  kind?: 'post' | 'schedules' | 'composer';
  /** True when the rest of the screen cannot be used while the panel is open. */
  modal?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A panel that slides in from the right. Focus moves into it when it opens,
 * Tab stays inside it, Escape closes it, and focus goes back to where it was.
 */
export function Pane({ label, kind = 'post', modal, onClose, children }: PaneProps): ReactElement {
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const pane = element.current;
    if (pane && !pane.contains(document.activeElement)) {
      const first = pane.querySelector<HTMLElement>('[data-sm-autofocus]') ?? pane;
      first.focus({ preventScroll: true });
    }
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !element.current) return;
    const stops = [...element.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(canTakeFocus);
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return event.preventDefault();
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === element.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      ref={element}
      className={cx('sm-pane', kind === 'composer' && 'is-composer', kind === 'schedules' && 'is-schedules')}
      role="dialog"
      aria-modal={modal || undefined}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
