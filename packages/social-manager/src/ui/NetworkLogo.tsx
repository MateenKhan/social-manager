import type { CSSProperties, ReactElement } from 'react';
import type { NetworkId } from '../client/types';
import { rulesFor } from '../logic/networks';
import { BRAND_PATHS } from './brand-paths';

const SHAPE_OF: Readonly<Record<string, keyof typeof BRAND_PATHS>> = {
  youtube: 'youtube',
  instagram: 'instagram',
  facebook: 'facebook',
  tiktok: 'tiktok',
  threads: 'threads',
  x: 'x',
  linkedin: 'linkedin',
  linkedin_page: 'linkedin',
  pinterest: 'pinterest',
};

const DARK_TILES = new Set(['tiktok', 'threads', 'x']);
const BUILDING = 'M5 21V4.5h9V21M14 9.5h5V21M3 21h18M8.5 8.5h2M8.5 12.5h2M8.5 16.5h2';

/** The colour of a network's tile, as a CSS value a host can change through the `--sm-<network>` variables. */
export function tileColor(network: NetworkId, flat = false): string {
  const shape = SHAPE_OF[network];
  if (!shape) return 'var(--sm-network-other)';
  return shape === 'instagram' && flat ? 'var(--sm-instagram-flat)' : `var(--sm-${shape})`;
}

export interface NetworkLogoProps {
  network: NetworkId;
  /** 20 px, 28 px or 36 px. Any other size comes from the `style` or a class. */
  size?: 's' | 'm' | 'g';
  /** A name for screen readers. Leave it out when the name is written next to the logo. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * The white logo of a network on a tile of its colour. A LinkedIn Page gets a
 * small building, so it can be told from a personal profile. The names and
 * logos belong to their owners.
 */
export function NetworkLogo({ network, size = 's', label, className, style }: NetworkLogoProps): ReactElement {
  const shape = SHAPE_OF[network];
  const classes = ['sm-logo', size === 'm' ? 'is-m' : size === 'g' ? 'is-g' : '', DARK_TILES.has(network) ? 'is-dark-tile' : '', className ?? ''].filter(Boolean).join(' ');
  const tile = { '--sm-tile': tileColor(network), ...style } as CSSProperties;
  return (
    <span className={classes} style={tile} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {shape ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={BRAND_PATHS[shape]} />
        </svg>
      ) : (
        <span className="sm-logo-letter">{rulesFor(network).name.slice(0, 1).toUpperCase()}</span>
      )}
      {network === 'linkedin_page' ? (
        <span className="sm-badge">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={BUILDING} />
          </svg>
        </span>
      ) : null}
    </span>
  );
}

export function NetworkLogos({ networks, limit }: { networks: readonly NetworkId[]; limit?: number }): ReactElement {
  return (
    <span className="sm-logos">
      {(limit ? networks.slice(0, limit) : networks).map((network) => (
        <NetworkLogo key={network} network={network} label={rulesFor(network).name} />
      ))}
    </span>
  );
}
