import { ImageOffIcon, PopcornIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

type ConcessionThumbnailProps = {
  src: string | null | undefined;
  alt: string;
  className?: string;
  size?: 'table' | 'preview';
};

/**
 * Fixed-frame concession image with resilient fallback when missing or broken,
 * ensuring failed image loads never distort the table or preview layout.
 */
export function ConcessionThumbnail({
  src,
  alt,
  className,
  size = 'table',
}: ConcessionThumbnailProps) {
  const { t } = useTranslation('admin');
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const trimmed = src?.trim() ?? '';
  const hasBrokenImage = trimmed.length > 0 && failedSrc === trimmed;
  const showImage = trimmed.length > 0 && !hasBrokenImage;

  const frameClass =
    size === 'preview'
      ? 'h-36 w-full rounded-lg border border-border bg-surface-2'
      : 'size-11 shrink-0 rounded-lg border border-border bg-surface-2';

  if (!showImage) {
    return (
      <div
        role="img"
        aria-label={
          hasBrokenImage
            ? t('{{alt}} image unavailable', { alt })
            : t('{{alt}} placeholder', { alt })
        }
        className={cn(
          frameClass,
          'flex flex-col items-center justify-center gap-1 text-muted-foreground',
          className,
        )}
      >
        {hasBrokenImage ? (
          <ImageOffIcon className={size === 'preview' ? 'size-6' : 'size-4'} aria-hidden="true" />
        ) : (
          <PopcornIcon className={size === 'preview' ? 'size-6' : 'size-4'} aria-hidden="true" />
        )}
        {size === 'preview' ? (
          <span className="text-xs">
            {hasBrokenImage ? t('Image failed to load. Fallback shown') : t('No image URL')}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={trimmed}
      alt={alt}
      width={size === 'preview' ? 320 : 44}
      height={size === 'preview' ? 144 : 44}
      loading="lazy"
      onError={() => setFailedSrc(trimmed)}
      className={cn(frameClass, 'object-cover', className)}
    />
  );
}
