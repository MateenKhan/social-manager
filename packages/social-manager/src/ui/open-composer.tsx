import { createRoot } from 'react-dom/client';
import type { SocialPost } from '../client/types';
import type { ComposerDraft } from '../logic/draft';
import type { ComposerOutcome } from '../state/composer';
import { Composer } from './Composer';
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

/**
 * Opens the composer by itself, over whatever page is showing. This is the
 * way in for a button outside the manager, such as "Post" in a video editor.
 * The answer closes it.
 */
export function openComposer(options: OpenComposerOptions): { close: () => void } {
  const { files, start, onDone, onClose, container, className, ...provider } = options;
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
  root.render(
    <SocialProvider {...provider} className={cx('is-overlay', className)}>
      <div className="sm-overlay-back" onClick={close} />
      <Composer request={{ ...(start ? { start } : {}), ...(files ? { files } : {}) }} onClose={close} {...(onDone ? { onDone } : {})} />
    </SocialProvider>,
  );
  return { close };
}
