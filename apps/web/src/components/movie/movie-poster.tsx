import { FilmIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/cn';

type MoviePosterProps = {
  src: string;
  alt: string;
  loading?: 'lazy' | 'eager';
  className?: string;
  imgClassName?: string;
  /** Decorative images (for example hero backdrops) hide the fallback label. */
  decorative?: boolean;
};

function PosterImage({
  src,
  alt,
  loading = 'lazy',
  className,
  imgClassName,
  decorative = false,
}: MoviePosterProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(src ? 'loading' : 'error');

  if (status === 'error') {
    return (
      <div
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : alt}
        aria-hidden={decorative || undefined}
        className={cn(
          'flex size-full flex-col items-center justify-center gap-2 bg-surface-2 p-4 text-center text-muted-foreground',
          className,
        )}
      >
        <FilmIcon className="size-8 opacity-60" aria-hidden="true" />
        {!decorative && <span className="text-xs">Poster unavailable</span>}
      </div>
    );
  }

  return (
    <div className={cn('relative size-full overflow-hidden bg-surface-2', className)}>
      {status === 'loading' && (
        <div
          data-slot="poster-skeleton"
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-white/10"
        />
      )}
      <img
        src={src}
        alt={decorative ? '' : alt}
        aria-hidden={decorative || undefined}
        loading={loading}
        decoding="async"
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('error')}
        className={cn(
          'size-full object-cover transition-opacity duration-300',
          status === 'loaded' ? 'opacity-100' : 'opacity-0',
          imgClassName,
        )}
      />
    </div>
  );
}

/**
 * Poster/backdrop image with an animated skeleton while loading and a fallback placeholder
 * when the image cannot be loaded. Keyed on `src` so switching slides resets cleanly.
 */
export function MoviePoster(props: MoviePosterProps) {
  return <PosterImage key={props.src} {...props} />;
}
