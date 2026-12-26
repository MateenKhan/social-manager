import type { PointerEvent, ReactElement } from 'react';
import type { Draft } from '../client/types';
import { dayWord } from '../logic/format';
import { filesGoSoon, headlineOf, smallPicture } from '../logic/posts';
import { isWaiting } from '../state/resource';
import { useManager, useManagerState } from './context';
import { Icon, Picture, Skeleton } from './kit';
import { kindIcon } from './PostState';

export interface DraftTrayProps {
  onOpen: (draft: Draft) => void;
  onPointerDown?: (event: PointerEvent<HTMLButtonElement>, draft: Draft) => void;
  wasDragged?: () => boolean;
}

/** The unfinished posts, waiting under the plan. With a mouse they can be carried onto a day. */
export function DraftTray({ onOpen, onPointerDown, wasDragged }: DraftTrayProps): ReactElement {
  const { store, strings, layout, locale } = useManager();
  const drafts = useManagerState((state) => state.drafts);
  const waiting = isWaiting(drafts);
  return (
    <div className="sm-tray" role="group" aria-label={strings.drafts} aria-busy={waiting || undefined}>
      <div className="sm-tray-title">
        <h2>{strings.drafts}</h2>
        {layout === 'phone' || !onPointerDown ? null : <span className="sm-small">{strings.dragOntoDay}</span>}
      </div>
      {waiting ? (
        [0, 1, 2].map((index) => <Skeleton key={index} className="sm-draft" />)
      ) : drafts.data.length === 0 ? (
        <span className="sm-small">{strings.noDrafts}</span>
      ) : (
        drafts.data.map((draft) => {
          const words = headlineOf(draft) || strings.untitledDraft;
          const cover = draft.files.find((file) => file.preview);
          const goes = filesGoSoon(draft, store.now());
          const ends = goes ? (goes.getTime() <= store.now().getTime() ? strings.draftFilesGone : strings.draftFilesKept(dayWord(goes, store.now(), strings, locale))) : null;
          return (
            <button
              key={draft.id}
              type="button"
              className="sm-draft"
              aria-label={ends ? `${strings.draftLabel(words)} ${ends}` : strings.draftLabel(words)}
              onClick={() => (wasDragged?.() ? undefined : onOpen(draft))}
              onPointerDown={onPointerDown ? (event) => onPointerDown(event, draft) : undefined}
            >
              {cover ? (
                <Picture src={smallPicture(cover)} />
              ) : (
                <span className="sm-draft-text">
                  <Icon name={kindIcon(draft.files)} />
                </span>
              )}
              <span className="sm-draft-words" data-sm-time="">
                {words}
                {ends ? <em className="sm-draft-ends"> {ends}</em> : null}
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
