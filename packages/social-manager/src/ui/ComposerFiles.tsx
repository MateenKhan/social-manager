import { type DragEvent, type ReactElement, useRef, useState } from 'react';
import type { MediaFile } from '../client/types';
import type { ComposerDraft, DraftFile } from '../logic/draft';
import { ACCEPT } from '../logic/files';
import { smallPicture } from '../logic/posts';
import type { ComposerStore } from '../state/composer';
import type { Strings } from '../strings';
import { cx, Icon, Picture } from './kit';

function FileTile({ file, composer, strings }: { file: DraftFile; composer: ComposerStore; strings: Strings }): ReactElement {
  const wide = file.kind !== 'image';
  const percent = Math.round(file.progress * 100);
  return (
    <div className={cx('sm-att-file', wide && 'is-wide')}>
      {file.preview ? (
        <Picture src={file.preview} eager alt={file.name} />
      ) : (
        <span className="sm-att-kind">
          <Icon name={file.kind === 'video' ? 'video' : file.kind === 'document' ? 'doc' : 'photo'} />
        </span>
      )}
      {wide ? <span className="sm-att-name">{file.name}</span> : null}
      {file.state === 'uploading' ? (
        <span className="sm-att-busy sm-num" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={strings.uploadingFile(file.name, percent)}>
          <span className="sm-spin" aria-hidden="true" />
          {percent}%
        </span>
      ) : null}
      {file.state === 'failed' ? (
        <button type="button" className="sm-att-busy" aria-label={`${strings.uploadFailed(file.name)} ${strings.retry}`} onClick={() => composer.retryFile(file.key)}>
          <Icon name="again" />
          {strings.retry}
        </button>
      ) : null}
      {file.state === 'uploading' ? <span className="sm-att-bar" style={{ width: `${percent}%` }} /> : null}
      <button type="button" className="sm-att-off" aria-label={strings.removeFile(file.name)} onClick={() => composer.removeFile(file.key)}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** The pictures, the video or the document of a post, with the button that adds one. Files can also be dropped here. */
export function ComposerFiles({ draft, composer, strings, room, library }: { draft: ComposerDraft; composer: ComposerStore; strings: Strings; room: number; library: readonly MediaFile[] }): ReactElement | null {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  if (draft.kind === 'text') return null;
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    void composer.addFiles([...event.dataTransfer.files]);
  };
  const many = draft.kind === 'photo';
  const wanted = draft.kind === 'photo' ? 'image' : draft.kind;
  const offered = library.filter((file) => file.kind === wanted && (file.thumb || file.preview) && !draft.files.some((held) => held.stored?.id === file.id)).slice(0, 24);
  return (
    <div
      className={cx('sm-att', over && 'is-over')}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      {many && draft.files.length >= room ? null : (
        <button type="button" className="sm-att-up" aria-label={`${strings.upload}: ${strings.uploadHint[draft.kind]}`} onClick={() => input.current?.click()}>
          <Icon name="plus" />
          {strings.upload}
        </button>
      )}
      <input
        ref={input}
        className="sm-file-input"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept={ACCEPT[draft.kind]}
        multiple={many}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          void composer.addFiles(files);
        }}
      />
      {draft.files.map((file) => (
        <FileTile key={file.key} file={file} composer={composer} strings={strings} />
      ))}
      {offered.map((file) => (
        <button key={file.id} type="button" className="sm-att-file is-offered" aria-label={strings.useFile(file.name)} title={file.name} onClick={() => composer.addStored(file)}>
          <Picture src={smallPicture(file)} />
        </button>
      ))}
    </div>
  );
}
