/**
 * The manager and its screens. The composer and the preview of a post are
 * fetched when they are first opened; a host that wants them by themselves
 * takes them from "@jugaaadi/social-manager/composer" and "/preview".
 */
import './styles/index.css';

export * from './client';
export type { ComposerDraft, DraftFile, DraftProblem } from './logic/draft';
export { NETWORK_ORDER, NETWORKS, type NetworkRules, type PostKind, rulesFor } from './logic/networks';
export type { ComposerOutcome } from './state/composer';
export type { Abilities } from './state/abilities';
export type { ErrorContext } from './state/store';
export { defaultStrings, type StringOverrides, type Strings } from './strings';
export { AccountPage, type AccountPageProps } from './ui/AccountPage';
export { AccountsView, type AccountsViewProps } from './ui/AccountsView';
export { Activity, ActivityBell, type ActivityProps } from './ui/Activity';
export type { ComposeRequest } from './ui/compose-request';
export type { ComposerProps } from './ui/Composer';
export type { ConnectFirst, Layout } from './ui/context';
export { NetworkLogo, type NetworkLogoProps } from './ui/NetworkLogo';
export type { NetworkPreviewProps, PreviewFile } from './ui/NetworkPreview';
export type { ComposerHandle, OpenComposerOptions } from './ui/open-composer';
export { PostPane, type PostPaneProps } from './ui/PostPane';
export { PostsTable, type PostsTableProps } from './ui/PostsTable';
export { Schedules, type SchedulesProps } from './ui/Schedules';
export { type ManagerBrand, type ManagerView, SocialManager, type SocialManagerProps } from './ui/SocialManager';
export { SocialProvider, type SocialProviderProps, type Theme } from './ui/SocialProvider';
export { WeekBoard, type WeekBoardProps } from './ui/WeekBoard';
