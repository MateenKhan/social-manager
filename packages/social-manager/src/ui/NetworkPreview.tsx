import { type CSSProperties, type ReactElement, useEffect, useRef, useState } from 'react';
import type { NetworkId } from '../client/types';
import { safePicture } from '../logic/format';
import { type PostKind, rulesFor } from '../logic/networks';
import { defaultStrings, type Strings } from '../strings';
import type { IconName } from './icons';
import { Avatar, cx, Icon, Picture } from './kit';

export interface PreviewFile {
  kind: 'image' | 'video' | 'document';
  /** A picture: the photo itself, or a still of the video or the first page of the document. */
  preview: string | null;
  /** The video itself, when it can be played. */
  source?: string | null;
  pages?: number | null;
}

export interface NetworkPreviewProps {
  network: NetworkId;
  /** The account the post goes out from. */
  name: string;
  handle?: string | null;
  picture?: string | null;
  text: string;
  title?: string;
  kind: PostKind;
  files: readonly PreviewFile[];
  /** Shown in place of the words while nothing is written yet. */
  placeholder?: string;
  strings?: Strings;
}

type Playing = 'still' | 'busy' | 'running' | 'paused' | 'stuck';

/**
 * A video shows its still at once. Pressing play loads the video and shows a
 * spinner until it runs, and again every time it has to wait for more data.
 */
function MediaView({ file, ratio, count, strings }: { file: PreviewFile; ratio: string; count: number; strings: Strings }): ReactElement {
  const source = file.kind === 'video' ? safePicture(file.source) : null;
  const [playing, setPlaying] = useState<Playing>('still');
  const video = useRef<HTMLVideoElement>(null);
  // A film can come without a still. Its own first frame is drawn then, and a film mark when it can no longer be had.
  const [gone, setGone] = useState(false);
  useEffect(() => (setPlaying('still'), setGone(false)), [source]);
  // A browser may ignore the autoplay of a video that was only just added, so it is started by hand as well.
  useEffect(() => {
    const element = video.current;
    if (playing === 'busy' && element?.paused) void element.play().catch(() => setPlaying('stuck'));
  }, [playing]);
  const press = () => {
    const element = video.current;
    if (playing === 'still' || playing === 'stuck') return setPlaying('busy');
    if (!element) return;
    if (element.paused) void element.play().catch(() => setPlaying('stuck'));
    else element.pause();
  };
  const started = playing !== 'still' && playing !== 'stuck';
  return (
    <div className={cx('sm-media', playing === 'busy' && 'is-busy', playing === 'running' && 'is-running')} style={{ aspectRatio: ratio } as CSSProperties}>
      {file.preview || file.kind !== 'video' ? (
        <Picture src={file.preview} eager style={{ height: '100%' }} />
      ) : source && !gone ? (
        <video src={`${source}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} onError={() => setGone(true)} />
      ) : (
        <span className="sm-film-blank">
          <Icon name="video" />
        </span>
      )}
      {source && !gone && started ? (
        <video
          ref={video}
          src={source}
          playsInline
          autoPlay
          loop
          preload="auto"
          onPlaying={() => setPlaying('running')}
          onWaiting={() => setPlaying('busy')}
          onStalled={() => setPlaying((now) => (now === 'running' ? 'busy' : now))}
          onPause={() => setPlaying('paused')}
          onError={() => setPlaying('stuck')}
        />
      ) : null}
      {count > 1 ? <span className="sm-pics-count sm-num">1/{count}</span> : null}
      {source && !gone ? (
        <div className="sm-play">
          <button type="button" aria-label={playing === 'running' || playing === 'busy' ? strings.pause : strings.play} aria-busy={playing === 'busy' || undefined} onClick={press}>
            <Icon name="play" />
          </button>
        </div>
      ) : null}
      {playing === 'stuck' ? (
        <span className="sm-media-note" role="status">
          {strings.videoStuck}
        </span>
      ) : null}
    </div>
  );
}

const Actions = ({ icons }: { icons: readonly IconName[] }): ReactElement => (
  <div className="sm-mock-acts" aria-hidden="true">
    {icons.map((name) => (
      <Icon key={name} name={name} />
    ))}
  </div>
);

const Message = ({ first, second }: { first: string; second: string }): ReactElement => (
  <div className="sm-mock">
    <div className="sm-mock-words is-message">
      <b>{first}</b>
      <br />
      {second}
    </div>
  </div>
);

const REEL_NETWORKS = new Set(['instagram', 'youtube', 'tiktok']);

/**
 * How a post will look on one network, close enough to judge the picture and
 * the words. It also says when the network cannot take this kind of post.
 * Everything from the person is shown as text, never as markup.
 */
export function NetworkPreview({ network, name, handle, picture, text, title, kind, files, placeholder, strings = defaultStrings }: NetworkPreviewProps): ReactElement {
  const rules = rulesFor(network);
  const first = kind === 'text' ? undefined : files[0];
  const words = text.trim() === '' && placeholder ? placeholder : text;
  const label = strings.previewOn(rules.name);
  if (!first && !rules.kinds.includes('text')) return <Message first={strings.needsMedia(rules.name)} second={strings.addOrLeave(rules.name)} />;
  if (rules.kinds.length === 1 && rules.kinds[0] === 'video' && kind !== 'video') return <Message first={strings.videosOnly(rules.name)} second={strings.chooseVideoOrLeave(rules.name)} />;
  if (first && !rules.kinds.includes(kind)) return <Message first={kind === 'document' ? strings.noDocumentsOn(rules.name) : strings.needsMedia(rules.name)} second={strings.leaveOut(rules.name)} />;

  if (first && kind === 'video' && REEL_NETWORKS.has(network)) {
    return (
      <div className="sm-mock is-dark" role="group" aria-label={label}>
        <div className="sm-media-wrap" style={{ position: 'relative' }}>
          <MediaView file={first} ratio="9 / 15" count={1} strings={strings} />
          <div className="sm-reel">
            <b>{handle || name}</b>
            <p>{title?.trim() && network === 'youtube' ? title : words}</p>
          </div>
          <div className="sm-reel-side" aria-hidden="true">
            <Icon name="heart" />
            <Icon name="talk" />
            <Icon name="send" />
          </div>
        </div>
      </div>
    );
  }

  const who = (
    <div className="sm-mock-who">
      <Avatar name={name} picture={picture} />
      <div>
        <b>{name}</b>
        {handle ? <small>{handle}</small> : null}
      </div>
    </div>
  );
  const media = (ratio: string): ReactElement | null => {
    if (!first) return null;
    if (kind === 'document') {
      return (
        <div className="sm-doc">
          <b>{title?.trim() || words.split('\n')[0]}</b>
          {first.preview ? (
            <Picture src={first.preview} eager />
          ) : (
            <span className="sm-doc-blank">
              <Icon name="doc" />
            </span>
          )}
          <span>{first.pages ? strings.pageOf(first.pages) : ''}</span>
        </div>
      );
    }
    return <MediaView file={first} ratio={ratio} count={kind === 'photo' ? Math.min(files.length, Math.max(1, rules.pictures)) : 1} strings={strings} />;
  };

  if (network === 'pinterest') {
    return (
      <div className="sm-mock" role="group" aria-label={label}>
        {media('3 / 4')}
        <div className="sm-mock-words is-title">
          <b>{title?.trim() || words}</b>
        </div>
      </div>
    );
  }
  if (network === 'instagram') {
    return (
      <div className="sm-mock" role="group" aria-label={label}>
        {who}
        {media('4 / 5')}
        <Actions icons={['heart', 'talk', 'send', 'save']} />
        <div className="sm-mock-words">
          <b>{(handle || name).replace(/^@/, '')}</b> {words}
        </div>
      </div>
    );
  }
  return (
    <div className="sm-mock" role="group" aria-label={label}>
      {who}
      <div className="sm-mock-words">
        {title?.trim() && rules.title !== 'unused' && kind !== 'document' ? (
          <>
            <b>{title}</b>
            <br />
          </>
        ) : null}
        {words}
      </div>
      {media('4 / 3')}
      <Actions icons={['heart', 'talk', 'repeat']} />
      <div className="sm-mock-end" />
    </div>
  );
}

export default NetworkPreview;
