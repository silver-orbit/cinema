import { Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

type ShareMovieButtonProps = { slug: string; title: string };

export function ShareMovieButton({ slug, title }: ShareMovieButtonProps) {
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
      toast.success('Share link copied.');
    } catch {
      toast.error('Could not copy share link.', { description: url });
    }
  };

  return (
    <Button size="lg" variant="secondary" onClick={() => void share()}>
      <Share2 aria-hidden />
      Share
    </Button>
  );
}
