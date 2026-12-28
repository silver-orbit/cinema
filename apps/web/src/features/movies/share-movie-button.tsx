import { Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

type ShareMovieButtonProps = { slug: string; title: string };

export function ShareMovieButton({ slug, title }: ShareMovieButtonProps) {
  const { t } = useTranslation('public');
  const share = async () => {
    const url = `${window.location.origin}/share/movies/${encodeURIComponent(slug)}`;
    if ('share' in navigator) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        // The visitor closed the share sheet; any other failure falls back to copying.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      // `clipboard` is missing on insecure origins, which must also be reported.
      await navigator.clipboard.writeText(url);
      toast.success(t('Share link copied.'));
    } catch {
      toast.error(t('Could not copy share link.'), { description: url });
    }
  };

  return (
    <Button size="lg" variant="secondary" onClick={() => void share()}>
      <Share2 aria-hidden />
      {t('Share')}
    </Button>
  );
}
