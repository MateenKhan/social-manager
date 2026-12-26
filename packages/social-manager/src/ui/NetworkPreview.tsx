import { type CSSProperties, type ReactElement, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NetworkId } from '../client/types';
import { safePicture } from '../logic/format';
import { type PostKind, rulesFor } from '../logic/networks';
import { defaultStrings, type Strings } from '../strings';
import type { IconName } from './icons';
import { bringIntoSight } from './into-sight';
import { Avatar, Button, cx, Icon, Picture } from './kit';

export interface PreviewFile {
  kind: 'image' | 'video' | 'document';
  /** A picture: the photo itself, or a still of the video or the first page of the document. */
  preview: string | null;
  /** The video itself, when it can be played. */
  source?: string | null;
  pages?: number | null;
  /** The picture's or video's own size. Without it the size is read from the file once it has loaded. */
  width?: number | null;
  height?: number | null;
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
  /** A place outside the preview for a button that brings the preview into sight, and the top of the form back. For a screen where the preview lies below the form. */
  peek?: HTMLElement | null;
}

type Playing = 'still' | 'busy' | 'running' | 'paused' | 'stuck';

/**
 * A video shows its still at once. Pressing play loads the video and shows a
 * spinner until it runs, and again every time it has to wait for more data.
 */
function MediaView({ file, shape, count, strings, onSize }: { file: PreviewFile; shape: Shape; count: number; strings: Strings; onSize: (width: number, height: number) => void }): ReactElement {
  const source = file.kind === 'video' ? safePicture(file.source) : null;
  const [playing, setPlaying] = useState<Playing>('still');
  const video = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // A picture already in the browser's cache can finish before React listens for it.
  useEffect(() => {
    const image = box.current?.querySelector('img');
    if (image?.complete) onSize(image.naturalWidth, image.naturalHeight);
  }, [file.preview]);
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
    <div ref={box} className={cx('sm-media', shape[1] && 'is-whole', playing === 'busy' && 'is-busy', playing === 'running' && 'is-running')} style={{ aspectRatio: String(shape[0]) } as CSSProperties}>
      {file.preview || file.kind !== 'video' ? (
        <Picture src={file.preview} eager style={{ height: '100%' }} onLoad={(event) => onSize(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
      ) : source && !gone ? (
        <video src={`${source}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} onError={() => setGone(true)} onLoadedMetadata={(event) => onSize(event.currentTarget.videoWidth, event.currentTarget.videoHeight)} />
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

/** The box a picture or video is drawn in: its width over its height, and whether the whole of it shows or the box is filled and the rest cut off. */
type Shape = readonly [ratio: number, whole: boolean];

/**
 * The shape a network gives one picture or video, so that nothing is cut off
 * here that the network would show. `own` is the file's width over its
 * height, when it is known.
 */
function shapeFor(network: NetworkId, video: boolean, count: number, own: number | null): Shape {
  // A wide video on YouTube is an ordinary video. Everything else here is a tall screen, with bands round a video that is not as tall.
  if (video && REEL_NETWORKS.has(network)) return [network === 'youtube' && own && own > 1 ? 16 / 9 : 9 / 16, true];
  // Several pictures share one frame, and so does a file whose size is not known yet.
  if (count > 1 || !own) return [network === 'pinterest' ? 3 / 4 : network === 'instagram' ? 4 / 5 : 4 / 3, false];
  // Instagram keeps a picture between 4:5 and 1.91:1 and cuts off what is outside.
  if (network === 'instagram') return [Math.min(1.91, Math.max(0.8, own)), false];
  // The others keep the file's own shape. A very tall one gets a box that is less tall, and shows whole in it.
  return [Math.max(network === 'pinterest' ? 0.5 : 0.8, own), true];
}

/** Brings the preview into sight in the box that scrolls it, and the top of the form back when the preview is in sight already. */
function peekAt(slot: HTMLElement): void {
  const view = slot.closest('.sm-pane')?.querySelector('.sm-pane-view');
  const box = view?.parentElement;
  if (!view || !box) return;
  const inner = view.getBoundingClientRect();
  const outer = box.getBoundingClientRect();
  bringIntoSight(inner.bottom <= outer.bottom + 1 || inner.top <= outer.top + 1 ? box.firstElementChild : view);
}

/**
 * How a post will look on one network, close enough to judge the picture and
 * the words. It also says when the network cannot take this kind of post.
 * Everything from the person is shown as text, never as markup.
 */
export function NetworkPreview(props: NetworkPreviewProps): ReactElement {
  const { peek, strings = defaultStrings } = props;
  return (
    <>
      {peek ? createPortal(<Button quiet iconOnly icon="eye" aria-label={strings.previewOn(rulesFor(props.network).name)} onClick={() => peekAt(peek)} />, peek) : null}
      <Mock {...props} />
    </>
  );
}

function Mock({ network, name, handle, picture, text, title, kind, files, placeholder, strings = defaultStrings }: NetworkPreviewProps): ReactElement {
  const rules = rulesFor(network);
  const first = kind === 'text' ? undefined : files[0];
  // The size read from the file itself, kept with the file it was read from.
  const from = first?.source ?? first?.preview;
  const [read, setRead] = useState<readonly [unknown, number] | null>(null);
  const own = first?.width && first.height ? first.width / first.height : read?.[0] === from ? (read?.[1] ?? null) : null;
  const onSize = (width: number, height: number) => (width > 0 && height > 0 && !own ? setRead([from, width / height]) : undefined);
  const count = kind === 'photo' ? Math.min(files.length, Math.max(1, rules.pictures)) : 1;
  const shape = shapeFor(network, kind === 'video', count, own);
  const words = text.trim() === '' && placeholder ? placeholder : text;
  const label = strings.previewOn(rules.name);
  if (!first && !rules.kinds.includes('text')) return <Message first={strings.needsMedia(rules.name)} second={strings.addOrLeave(rules.name)} />;
  if (rules.kinds.length === 1 && rules.kinds[0] === 'video' && kind !== 'video') return <Message first={strings.videosOnly(rules.name)} second={strings.chooseVideoOrLeave(rules.name)} />;
  if (first && !rules.kinds.includes(kind)) return <Message first={kind === 'document' ? strings.noDocumentsOn(rules.name) : strings.needsMedia(rules.name)} second={strings.leaveOut(rules.name)} />;

  if (first && kind === 'video' && shape[0] > 1 && REEL_NETWORKS.has(network)) {
    return (
      <div className="sm-mock" role="group" aria-label={label}>
        <MediaView file={first} shape={shape} count={1} strings={strings} onSize={onSize} />
        <div className="sm-mock-who is-under">
          <Avatar name={name} picture={picture} />
          <div>
            <b>{title?.trim() || words}</b>
            <small>{name}</small>
          </div>
        </div>
      </div>
    );
  }
  if (first && kind === 'video' && REEL_NETWORKS.has(network)) {
    return (
      <div className="sm-mock is-dark" role="group" aria-label={label}>
        <div className="sm-media-wrap" style={{ position: 'relative' }}>
          <MediaView file={first} shape={shape} count={1} strings={strings} onSize={onSize} />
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
  const media = (): ReactElement | null => {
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
    return <MediaView file={first} shape={shape} count={count} strings={strings} onSize={onSize} />;
  };

  if (network === 'pinterest') {
    return (
      <div className="sm-mock" role="group" aria-label={label}>
        {media()}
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
        {media()}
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
      {media()}
      <Actions icons={['heart', 'talk', 'repeat']} />
      <div className="sm-mock-end" />
    </div>
  );
}

export default NetworkPreview;
