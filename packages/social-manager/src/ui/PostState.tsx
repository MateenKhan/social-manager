import type { ReactElement } from 'react';
import type { MediaFile } from '../client/types';
import type { PostKind } from '../logic/networks';
import { kindOfFiles, type PostState } from '../logic/posts';
import type { Strings } from '../strings';
import type { IconName } from './icons';
import { cx, Icon } from './kit';

const LOOK: Readonly<Record<PostState, { icon: IconName; tone: '' | 'is-ok' | 'is-bad'; word: (strings: Strings) => string }>> = {
  posted: { icon: 'check', tone: 'is-ok', word: (strings) => strings.statePosted },
  attention: { icon: 'alert', tone: 'is-bad', word: (strings) => strings.stateAttention },
  failed: { icon: 'again', tone: 'is-bad', word: (strings) => strings.stateFailed },
  sending: { icon: 'send', tone: '', word: (strings) => strings.stateSending },
  repeats: { icon: 'repeat', tone: '', word: (strings) => strings.stateRepeats },
  schedule: { icon: 'cal', tone: '', word: (strings) => strings.stateSchedule },
  waiting: { icon: 'clock', tone: '', word: (strings) => strings.stateWaiting },
  paused: { icon: 'pause', tone: '', word: (strings) => strings.statePaused },
  cancelled: { icon: 'x', tone: '', word: (strings) => strings.stateCancelled },
};

const KIND: Readonly<Record<PostKind, IconName>> = { photo: 'photo', video: 'video', document: 'doc', text: 'text' };

/** The icon that stands for a post with no picture to show: its film or its document, and the T only for plain words. */
export const kindIcon = (files: readonly Pick<MediaFile, 'kind'>[]): IconName => KIND[kindOfFiles(files)];

/** The state of a post as an icon and a word, never as a colour alone. */
export function PostStateLabel({ state, strings }: { state: PostState; strings: Strings }): ReactElement {
  const look = LOOK[state];
  return (
    <span className={cx('sm-state', look.tone)}>
      <Icon name={look.icon} />
      {look.word(strings)}
    </span>
  );
}
