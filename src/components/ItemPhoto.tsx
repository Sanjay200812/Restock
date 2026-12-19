import { useState } from 'react';
import { lookFor } from '../lib/look';
import { photoUrl } from '../lib/photos';

/**
 * The item's photo, or (if it has none, or it fails to load) the category's
 * icon on its colour. Always the same square size, so cards never jump.
 */
export function ItemPhoto({
  listing,
  size = 'md',
  className = '',
}: {
  listing: { id: string; name: string; category?: string | null; photo_at?: string | null };
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const src = photoUrl(listing);
  const [failed, setFailed] = useState(false);
  const look = lookFor(listing.category ?? 'other');
  return (
    <div className={`item-photo item-photo-${size} ${className}`} style={{ ['--tint' as string]: look.tint }}>
      {src && !failed ? (
        <img src={src} alt={listing.name} loading="lazy" decoding="async" width={320} height={320} onError={() => setFailed(true)} />
      ) : (
        <span className="item-photo-icon" aria-hidden="true">{look.icon}</span>
      )}
    </div>
  );
}
