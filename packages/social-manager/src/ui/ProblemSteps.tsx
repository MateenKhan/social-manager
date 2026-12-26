import type { ReactElement } from 'react';
import type { ActivityKind, NetworkId } from '../client/types';
import { stepsFor } from '../logic/activity';
import { safeUrl } from '../logic/format';
import { rulesFor } from '../logic/networks';
import type { TargetIssue } from '../logic/posts';
import { useManager, useManagerState } from './context';
import { Button, Icon } from './kit';
import { useConnect } from './use-connect';

export interface ProblemStepsProps {
  kind: ActivityKind | TargetIssue;
  network: NetworkId;
  accountId: string | null;
  postId: string | null;
  /** The address of the post on the network, when the host knows one. */
  url?: string | null;
}

/**
 * The buttons under a problem. A post that may already be up gets "Look on
 * the network" first; "Send again" is there, but only the person presses it.
 */
export function ProblemSteps({ kind, network, accountId, postId, url }: ProblemStepsProps): ReactElement | null {
  const { store, strings, can } = useManager();
  const connect = useConnect();
  const account = useManagerState((state) => state.overview.data.accounts.find((entry) => entry.id === accountId));
  const address = safeUrl(url) ?? safeUrl(account?.url);
  const name = rulesFor(network).name;
  const steps = stepsFor(kind, { accountReady: account?.ready !== false, hasAddress: address !== null, can });
  const target = postId !== null && accountId !== null ? { postId, accountId } : null;
  if (steps.length === 0) return null;
  return (
    <div className="sm-steps">
      {steps.map((step) => {
        if (step === 'look') {
          return address ? (
            <a key={step} className="sm-btn" href={address} target="_blank" rel="noopener noreferrer">
              <Icon name="open" />
              {strings.steps.look(name)}
            </a>
          ) : null;
        }
        if (step === 'signIn' || step === 'connectAgain') {
          return (
            <Button key={step} icon="again" onClick={() => connect(network)}>
              {strings.steps[step]}
            </Button>
          );
        }
        if (!target) return null;
        if (step === 'isThere') {
          return (
            <Button key={step} onClick={() => void store.confirmTarget(target.postId, target.accountId)}>
              {strings.steps.isThere}
            </Button>
          );
        }
        return (
          <Button key={step} icon={step === 'tryNow' ? 'again' : undefined} onClick={() => void store.retryTarget(target.postId, target.accountId)}>
            {strings.steps[step]}
          </Button>
        );
      })}
    </div>
  );
}
