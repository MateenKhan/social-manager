import { Component, type ReactNode } from 'react';
import type { ManagerStore } from '../state/store';
import type { Strings } from '../strings';
import { Button, Icon } from './kit';

interface BoundaryProps {
  /** Names the part for the host's log, for example "page:posts". */
  where: string;
  kind: 'page' | 'panel';
  store: ManagerStore;
  strings: Strings;
  /** For a panel: a way out beside "Try again". */
  onClose?: () => void;
  children: ReactNode;
}

interface BoundaryState {
  reference: string | null;
}

/** A short number the person can read out, and the host finds in what `onError` logged. */
export function newReference(): string {
  const numbers = new Uint32Array(1);
  globalThis.crypto?.getRandomValues?.(numbers);
  const value = numbers[0] || Math.floor(Math.random() * 2 ** 32);
  return `SM-${value.toString(36).toUpperCase().padStart(7, '0').slice(-6)}`;
}

/**
 * Keeps a part that cannot be drawn from taking the rest down, and the
 * host's page with it. The person sees what happened, a number for support
 * and a way to try again; the host hears the error through `onError`.
 */
export class Boundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { reference: null };

  static getDerivedStateFromError(): BoundaryState {
    return { reference: newReference() };
  }

  override componentDidCatch(error: Error): void {
    this.props.store.report(error, this.props.where, this.state.reference);
  }

  override render(): ReactNode {
    const { reference } = this.state;
    const { strings, kind, onClose } = this.props;
    if (reference === null) return this.props.children;
    return (
      <div className={kind === 'page' ? 'sm-main sm-broken' : 'sm-pane sm-broken'} role="alert">
        <div className="sm-note">
          <Icon name="alert" />
          <div>
            <h3>{kind === 'page' ? strings.couldNotShowPage : strings.couldNotShowPanel}</h3>
            <span className="sm-small">
              {strings.postsAreSafe} {strings.supportNumber(reference)}
            </span>
            <div className="sm-steps">
              <Button icon="again" onClick={() => this.setState({ reference: null })}>
                {strings.tryAgain}
              </Button>
              {onClose ? <Button onClick={onClose}>{strings.close}</Button> : null}
            </div>
          </div>
        </div>
      </div>
    );
  }
}
