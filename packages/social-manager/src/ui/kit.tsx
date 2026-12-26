import { type ButtonHTMLAttributes, type CSSProperties, type ImgHTMLAttributes, type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import type { SocialAccount } from '../client/types';
import { initialsOf, safePicture } from '../logic/format';
import type { LoadState } from '../state/resource';
import type { Strings } from '../strings';
import { ICONS, type IconName, type Shape } from './icons';
import { NetworkLogo } from './NetworkLogo';

function shapeElement(shape: Shape, index: number): ReactElement {
  if (shape[0] === 'path') return <path key={index} d={shape[1]} />;
  if (shape[0] === 'circle') return <circle key={index} cx={shape[1]} cy={shape[2]} r={shape[3]} />;
  return <rect key={index} x={shape[1]} y={shape[2]} width={shape[3]} height={shape[4]} rx={shape[5]} />;
}

export function Icon({ name, className, style }: { name: IconName; className?: string; style?: CSSProperties }): ReactElement {
  return (
    <svg className={className ? `sm-icon ${className}` : 'sm-icon'} viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={style}>
      {(ICONS[name] as readonly Shape[]).map(shapeElement)}
    </svg>
  );
}

export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ');

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: IconName;
  primary?: boolean;
  quiet?: boolean;
  /** A square button that shows only its icon. It needs an aria-label. */
  iconOnly?: boolean;
  /** Shows a spinner in place of the icon and stops a second press. */
  busy?: boolean;
  grow?: boolean;
}

export function Button({ icon, primary, quiet, iconOnly, busy, grow, className, children, disabled, onClick, type, ...rest }: ButtonProps): ReactElement {
  return (
    <button
      type={type ?? 'button'}
      className={cx('sm-btn', primary && 'is-primary', quiet && 'is-quiet', iconOnly && 'is-icon', grow && 'is-grow', className)}
      disabled={disabled}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
      {...rest}
    >
      {busy ? <span className="sm-spin" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }): ReactElement {
  return <button type="button" className="sm-switch" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: readonly SegmentOption<T>[]; value: T; onChange: (value: T) => void; label: string }): ReactElement {
  return (
    <div className="sm-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
          {option.count === undefined ? null : <span className="sm-num sm-small">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Addresses that have already been shown once. They appear at once the next time, without the shimmer. */
const seen = new Set<string>();

export interface PictureProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined;
  /** Load at once, for the picture a person is looking at. Others wait until they are near the screen. */
  eager?: boolean;
}

/**
 * A picture that shimmers in its final size until it has loaded, then fades
 * in. Only https and in-browser addresses are shown; anything else, and a
 * picture that fails, leaves the quiet placeholder.
 */
export function Picture({ src, eager, className, alt = '', onLoad, onError, ...rest }: PictureProps): ReactElement {
  const address = safePicture(src);
  const [state, setState] = useState<'wait' | 'ok' | 'seen' | 'missing'>(() => (!address ? 'missing' : seen.has(address) ? 'seen' : 'wait'));
  const element = useRef<HTMLImageElement>(null);
  const shown = useRef(address);
  if (shown.current !== address) {
    shown.current = address;
    setState(!address ? 'missing' : seen.has(address) ? 'seen' : 'wait');
  }
  // A picture already in the browser's cache can finish before React listens for it.
  useEffect(() => {
    const image = element.current;
    if (image && address && image.complete && image.naturalWidth > 0) {
      seen.add(address);
      setState((now) => (now === 'wait' ? 'seen' : now));
    }
  }, [address]);
  const classes = cx('sm-pic', state === 'ok' && 'is-ok', state === 'seen' && 'is-seen', state === 'missing' && 'is-missing', className);
  // A picture that is gone is the everyday case: a store keeps a posted file only for a while. The browser's own mark for it never shows.
  if (!address || state === 'missing') {
    return (
      <span className={classes} role={alt ? 'img' : undefined} aria-label={alt || undefined} style={rest.style}>
        <Icon name="photo" />
      </span>
    );
  }
  return (
    <img
      ref={element}
      className={classes}
      src={address}
      alt={alt}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      draggable={false}
      referrerPolicy="no-referrer"
      onLoad={(event) => {
        seen.add(address);
        setState((now) => (now === 'wait' ? 'ok' : now));
        onLoad?.(event);
      }}
      onError={(event) => {
        setState('missing');
        onError?.(event);
      }}
      {...rest}
    />
  );
}

export interface AvatarProps {
  name: string;
  picture?: string | null;
  network?: string | null;
  big?: boolean;
  className?: string;
}

/** The picture of an account, or its initials, with the network's tile at the corner. */
export function Avatar({ name, picture, network, big, className }: AvatarProps): ReactElement {
  const address = safePicture(picture);
  // A face that does not load falls back to the initials, as an account without a picture does.
  const [gone, setGone] = useState<string | null>(null);
  return (
    <span className={cx('sm-avatar', big && 'is-big', className)}>
      <span className="sm-avatar-face">{address && address !== gone ? <Picture src={address} eager onError={() => setGone(address)} /> : initialsOf(name)}</span>
      {network ? <NetworkLogo network={network} /> : null}
    </span>
  );
}

export const AccountAvatar = ({ account, big, className }: { account: SocialAccount; big?: boolean; className?: string }): ReactElement => (
  <Avatar name={account.name} picture={account.picture} network={account.network} big={big} className={className} />
);

export function Skeleton({ className, style, line }: { className?: string; style?: CSSProperties; line?: boolean }): ReactElement {
  return <span className={cx('sm-skel', line && 'is-line', className)} style={style} aria-hidden="true" />;
}

/**
 * What shows while data is slow, failed or offline. It says so in a sentence
 * and offers a retry. While data loads normally it shows nothing: the
 * skeleton under it is the sign.
 */
export function WaitNote({ state, strings, onRetry, over }: { state: LoadState; strings: Strings; onRetry: () => void; over?: boolean }): ReactElement | null {
  if (state !== 'slow' && state !== 'failed' && state !== 'offline') return null;
  return (
    <div className={cx('sm-wait', over && 'is-over')} role="status">
      {state === 'slow' ? <span className="sm-spin" aria-hidden="true" /> : <Icon name={state === 'offline' ? 'offline' : 'again'} />}
      <span>{state === 'slow' ? strings.slow : state === 'offline' ? strings.offline : strings.failed}</span>
      {state === 'slow' ? null : (
        <Button icon="again" onClick={onRetry}>
          {strings.retry}
        </Button>
      )}
    </div>
  );
}

/** Says a sentence to screen readers without showing it. */
export function Live({ children }: { children: ReactNode }): ReactElement {
  return (
    <span className="sm-hidden" role="status" aria-live="polite">
      {children}
    </span>
  );
}
