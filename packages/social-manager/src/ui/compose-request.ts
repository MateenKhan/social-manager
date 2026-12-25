import type { ComposerDraft } from '../logic/draft';

/** What a new post starts with: fields already filled in, and files to attach at once. */
export interface ComposeRequest {
  start?: Partial<ComposerDraft>;
  files?: readonly File[];
}
