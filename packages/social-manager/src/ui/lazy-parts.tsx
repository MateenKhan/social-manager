import { lazy, type ReactElement, Suspense } from 'react';
import type { ComposerProps } from './Composer';
import { useManager } from './context';
import { Button, Skeleton } from './kit';
import type { NetworkPreviewProps } from './NetworkPreview';
import { Pane } from './Pane';

const Preview = lazy(() => import('./NetworkPreview'));

/** The preview code is fetched the first time a preview is shown. Until then a block of the same size holds its place. */
export function LazyPreview(props: NetworkPreviewProps): ReactElement {
  return (
    <Suspense fallback={<Skeleton className="sm-mock-skel" />}>
      <Preview {...props} />
    </Suspense>
  );
}

const ComposerPane = lazy(() => import('./Composer'));

/**
 * The composer's code is fetched when a post is first written. The panel
 * itself opens at once, in its final size, so nothing moves when the code
 * arrives.
 */
export function LazyComposer(props: ComposerProps): ReactElement {
  const { strings } = useManager();
  return (
    <Suspense
      fallback={
        <Pane label={strings.newPost} kind="composer" modal onClose={props.onClose}>
          <header>
            <h2>{strings.newPost}</h2>
            <span className="sm-spacer" />
            <Button quiet iconOnly icon="x" aria-label={strings.close} onClick={props.onClose} />
          </header>
          <div className="sm-pane-two" aria-busy="true">
            <div>
              <div className="sm-group sm-pick">
                {[0, 1, 2].map((index) => (
                  <Skeleton key={index} className="sm-pick-skel" />
                ))}
              </div>
              <Skeleton style={{ height: 228, borderRadius: 'var(--sm-radius-l)' }} />
            </div>
            <div className="sm-pane-view">
              <Skeleton className="sm-mock-skel" />
            </div>
          </div>
          <footer />
        </Pane>
      }
    >
      <ComposerPane {...props} />
    </Suspense>
  );
}
