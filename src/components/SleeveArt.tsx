import React, { useMemo } from 'react';
import { generateSleeveDataUrl } from '../utils/sleeveArt';

interface SleeveArtProps {
  seed: string;
  label: string;
  imageUrl?: string;
  kind?: 'music' | 'podcast';
  size?: number;
}

/** Unmodified artwork framing with deterministic offline SVG sleeve fallback (zero broken images). */
export const SleeveArt: React.FC<SleeveArtProps> = ({
  seed,
  label,
  imageUrl,
  kind = 'music',
  size = 44,
}) => {
  const fallback = useMemo(() => generateSleeveDataUrl(seed, label, kind), [seed, label, kind]);
  const src = imageUrl || fallback;

  return (
    <div
      className="sleeve-frame"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        crossOrigin={imageUrl ? 'anonymous' : undefined}
        loading={imageUrl ? 'lazy' : 'eager'}
        onError={(e) => {
          if (e.currentTarget.src !== fallback) {
            e.currentTarget.src = fallback;
          }
        }}
      />
    </div>
  );
};
