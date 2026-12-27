import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { ShareMovieButton } from '@/features/movies/share-movie-button';

const URL_TO_SHARE = `${window.location.origin}/share/movies/dune`;
const writeText = vi.fn();

function clickShare(share?: () => Promise<void>) {
  vi.stubGlobal('navigator', { clipboard: { writeText }, ...(share && { share }) });
  render(
    <>
      <ShareMovieButton slug="dune" title="Dune" />
      <Toaster />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
}

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('copies the share link without a share sheet', async () => {
  clickShare();

  expect(await screen.findByText('Share link copied.')).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(URL_TO_SHARE);
});

it('shows the link when the clipboard is blocked', async () => {
  writeText.mockRejectedValue(new DOMException('Blocked', 'NotAllowedError'));
  clickShare();

  expect(await screen.findByText('Could not copy share link.')).toBeInTheDocument();
  expect(screen.getByText(URL_TO_SHARE)).toBeInTheDocument();
});

it('opens the share sheet and stays quiet when it is cancelled', async () => {
  const share = vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
  clickShare(share);

  await vi.waitFor(() => expect(share).toHaveBeenCalledWith({ title: 'Dune', url: URL_TO_SHARE }));
  expect(writeText).not.toHaveBeenCalled();
});
