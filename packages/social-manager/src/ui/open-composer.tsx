import { type ReactElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SocialPost } from '../client/types';
import type { ComposerDraft } from '../logic/draft';
import type { ComposerOutcome } from '../state/composer';
import type { ComposeRequest } from './compose-request';
import { Composer } from './Composer';
import { useManager, useManagerState } from './context';
import { cx } from './kit';
import { SocialProvider, type SocialProviderProps } from './SocialProvider';

export interface OpenComposerOptions extends Omit<SocialProviderProps, 'children'> {
  /** Files to attach at once, for example the film a video editor has just made. */
  files?: readonly File[];
  /** Fields to open with: words, a title, the accounts. */
  start?: Partial<ComposerDraft>;
  onDone?: (outcome: ComposerOutcome, posts: SocialPost[]) => void;
  onClose?: () => void;
  /** Where the composer is put. Defaults to the end of the page. */
  container?: HTMLElement;
}

type Shown = Omit<SocialProviderProps, 'children'>;

export interface ComposerHandle {
  /** Takes the composer away at once. */
  close: () => void;
  /**
   * Changes what the open composer was given, with everything written in it
   * kept. A value of undefined takes that one away: `update({ connectFirst: undefined })`
   * once the person has signed in.
   */
  update: (next: { [Key in keyof Shown]?: Shown[Key] | undefined }) => void;
}

/** Waits for the last message to go, then says so. With nothing said it is at once. */
function LastWord({ onGone }: { onGone: () => void }): null {
  const { store } = useManager();
  const said = useManagerState((state) => state.toast !== null);
  useEffect(() => {
    if (said) return;
    // React is still in its commit here, and a root cannot be unmounted from inside one.
    // The form may speak once more as it is let go, so the message is looked for again then.
    let wanted = true;
    queueMicrotask(() => wanted && store.getState().toast === null && onGone());
    return () => {
      wanted = false;
    };
  }, [said, onGone, store]);
  return null;
}

interface AloneProps {
  provider: Omit<SocialProviderProps, 'children' | 'className'>;
  className: string | undefined;
  request: ComposeRequest;
  onDone: OpenComposerOptions['onDone'];
  onGone: () => void;
}

/**
 * The form, and after it what it said as it closed: "Sending to 2 accounts",
 * or a plan with its Undo. That stays, with the page under it free to use,
 * until it has gone.
 */
function Alone({ provider, className, request, onDone, onGone }: AloneProps): ReactElement {
  const [open, setOpen] = useState(true);
  const shut = () => setOpen(false);
  return (
    <SocialProvider {...provider} className={cx('is-overlay', !open && 'is-said', className)}>
      {open ? (
        <>
          <div className="sm-overlay-back" onClick={shut} />
          <Composer request={request} onClose={shut} {...(onDone ? { onDone } : {})} />
        </>
      ) : (
        <LastWord onGone={onGone} />
      )}
    </SocialProvider>
  );
}

/**
 * Opens the composer by itself, over whatever page is showing. This is the
 * way in for a button outside the manager, such as "Post" in a video editor.
 * The answer closes it at once. `onClose` is called when everything has gone,
 * the last message included.
 */
export function openComposer(options: OpenComposerOptions): ComposerHandle {
  const { files, start, onDone, onClose, container, ...given } = options;
  let shown: Shown = given;
  const host = document.createElement('div');
  (container ?? document.body).append(host);
  const root = createRoot(host);
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    root.unmount();
    host.remove();
    onClose?.();
  };
  const request: ComposeRequest = { ...(start ? { start } : {}), ...(files ? { files } : {}) };
  const show = () => {
    const { className, ...provider } = shown;
    root.render(<Alone provider={provider} className={className} request={request} onDone={onDone} onGone={close} />);
  };
  show();
  return {
    close,
    update: (next) => {
      if (!open) return;
      shown = Object.fromEntries(Object.entries({ ...shown, ...next }).filter(([, value]) => value !== undefined)) as unknown as Shown;
      show();
    },
  };
}
