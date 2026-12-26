import type { NetworkId } from '../client/types';
import { useManager } from './context';

/**
 * Starts connecting an account on a network, or signing one in again. When
 * the host asked for a step of its own first, that step is taken instead.
 */
export function useConnect(): (network: NetworkId) => void {
  const { store, connectFirst } = useManager();
  return (network) => (connectFirst ? connectFirst.onPress() : void store.connect(network));
}
