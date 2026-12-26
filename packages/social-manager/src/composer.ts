/**
 * Only the composer, for a host that posts from a button of its own and does
 * not show the rest of the manager.
 */
import './styles/index.css';

export type { SocialClient, SocialPost } from './client/types';
export type { ComposerDraft } from './logic/draft';
export type { ComposerOutcome } from './state/composer';
export type { ComposeRequest } from './ui/compose-request';
export { Composer, type ComposerProps } from './ui/Composer';
export type { ConnectFirst } from './ui/context';
export { type ComposerHandle, openComposer, type OpenComposerOptions } from './ui/open-composer';
export { SocialProvider, type SocialProviderProps, type Theme } from './ui/SocialProvider';
