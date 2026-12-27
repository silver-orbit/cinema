import { Loader2Icon, OctagonXIcon, SearchIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { genreLabel } from '@/components/movie/genre-label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { MovieFormValues } from '@/features/movies/movie.schema';
import {
  applyTmdbPrefill,
  buildTmdbPrefillPatch,
  findTmdbOverwriteFields,
  TMDB_FIELD_LABELS,
  type TmdbImportClient,
  type TmdbMovieDetail,
  type TmdbPrefillField,
  type TmdbSearchItem,
} from '@/features/movies/tmdb-prefill';

type TmdbPrefillDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: TmdbImportClient;
  currentValues: MovieFormValues;
  isCreateMode: boolean;
  onApply: (nextValues: MovieFormValues) => void;
};

export function TmdbPrefillDialog({
  open,
  onOpenChange,
  client,
  currentValues,
  isCreateMode,
  onApply,
}: TmdbPrefillDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <TmdbPrefillContent
          client={client}
          currentValues={currentValues}
          isCreateMode={isCreateMode}
          onApply={onApply}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

function TmdbPrefillContent({
  client,
  currentValues,
  isCreateMode,
  onApply,
  onClose,
}: {
  client: TmdbImportClient;
  currentValues: MovieFormValues;
  isCreateMode: boolean;
  onApply: (nextValues: MovieFormValues) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const [query, setQuery] = useState(currentValues.title.trim());
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<TmdbSearchItem[] | null>(null);

  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [preview, setPreview] = useState<TmdbMovieDetail | null>(null);

  const [pendingOverwrite, setPendingOverwrite] = useState<{
    nextValues: MovieFormValues;
    conflicts: TmdbPrefillField[];
  } | null>(null);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearching(true);
    setSearchError(null);
    setDetailError(null);
    setPreview(null);
    try {
      const page = await client.search({ q: trimmed, page: 1 });
      setResults(page.data);
    } catch (error) {
      setSearchError(getErrorMessage(error));
    } finally {
      setSearching(false);
    }
  };

  const handlePreview = async (item: TmdbSearchItem) => {
    setLoadingDetailId(item.tmdbId);
    setDetailError(null);
    try {
      const detail = await client.getDetail(item.tmdbId);
      setPreview(detail);
    } catch (error) {
      setDetailError(getErrorMessage(error));
    } finally {
      setLoadingDetailId(null);
    }
  };

  const handleApplyPreview = () => {
    if (!preview) return;
    const patch = buildTmdbPrefillPatch(preview, {
      generateSlug: isCreateMode || currentValues.slug.trim().length === 0,
    });
    const nextValues = applyTmdbPrefill(currentValues, patch);
    const conflicts = findTmdbOverwriteFields(currentValues, patch);
    if (conflicts.length > 0) {
      setPendingOverwrite({ nextValues, conflicts });
      return;
    }
    onApply(nextValues);
    onClose();
  };

  return (
    <>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('Prefill from TMDB')}</DialogTitle>
          <DialogDescription>
            {t(
              'Search TMDB through the server and preview details before filling the form. Nothing is saved until you submit the movie form.',
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSearch(e)} className="flex items-end gap-2">
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="tmdb-search-input" className="text-xs">
              {t('Movie title')}
            </Label>
            <Input
              id="tmdb-search-input"
              placeholder={t('Search TMDB by title…')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={searching}
            />
          </div>
          <Button type="submit" disabled={searching || query.trim().length === 0}>
            {searching ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <SearchIcon className="size-4" aria-hidden="true" />
            )}
            {t('Search')}
          </Button>
        </form>

        {searchError && (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{searchError}</AlertDescription>
          </Alert>
        )}

        {detailError && (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{detailError}</AlertDescription>
          </Alert>
        )}

        {preview ? (
          <div className="space-y-4 rounded-lg border border-border bg-surface-2 p-4">
            <div className="flex gap-4">
              {preview.posterUrl ? (
                <img
                  src={preview.posterUrl}
                  alt={preview.title ?? t('Movie poster')}
                  width={80}
                  height={120}
                  className="h-30 w-20 shrink-0 rounded-md object-cover"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-1">
                <h3 className="text-base font-bold text-foreground">
                  {preview.title ?? t('Untitled')}
                </h3>
                {preview.originalTitle && preview.originalTitle !== preview.title ? (
                  <p className="text-xs text-muted-foreground">{preview.originalTitle}</p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  TMDB #{preview.tmdbId}
                  {preview.releaseDate ? ` · ${preview.releaseDate}` : ''}
                  {preview.durationMinutes
                    ? ` · ${t('{{minutes}} min', { minutes: preview.durationMinutes })}`
                    : ''}
                  {preview.ageRating ? ` · ${preview.ageRating}` : ''}
                </p>
                {preview.genres?.length ? (
                  <p className="text-xs text-muted-foreground">
                    {t('Genres: {{genres}}', { genres: preview.genres.map(genreLabel).join(', ') })}
                  </p>
                ) : null}
                {preview.synopsis ? (
                  <p className="line-clamp-3 text-xs text-foreground/90">{preview.synopsis}</p>
                ) : null}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {t(
                'Review genres and age rating after prefilling; only supported fields are filled.',
              )}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPreview(null)}>
                {t('Back to results')}
              </Button>
              <Button type="button" onClick={handleApplyPreview}>
                {t('Use this movie')}
              </Button>
            </div>
          </div>
        ) : results !== null ? (
          results.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t('No TMDB matches found.')}
            </p>
          ) : (
            <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {results.map((item) => {
                const loading = loadingDetailId === item.tmdbId;
                return (
                  <li
                    key={item.tmdbId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        TMDB #{item.tmdbId}
                        {item.releaseDate ? ` · ${item.releaseDate}` : ''}
                        {item.originalTitle && item.originalTitle !== item.title
                          ? ` · ${item.originalTitle}`
                          : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loadingDetailId !== null}
                      onClick={() => void handlePreview(item)}
                    >
                      {loading && (
                        <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
                      )}
                      {t('Preview')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )
        ) : null}
      </DialogContent>

      <ConfirmDialog
        open={pendingOverwrite !== null}
        onOpenChange={(next) => {
          if (!next) setPendingOverwrite(null);
        }}
        title={t('Overwrite current form fields?')}
        description={t(
          'Applying this TMDB record will replace values you already entered in the form. You can still review everything before saving.',
        )}
        confirmLabel={t('Overwrite form')}
        cancelLabel={t('Keep current values')}
        onConfirm={() => {
          if (!pendingOverwrite) return;
          onApply(pendingOverwrite.nextValues);
          setPendingOverwrite(null);
          onClose();
        }}
      >
        {pendingOverwrite ? (
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {pendingOverwrite.conflicts.map((field) => (
              <li key={field}>{/* i18n-dynamic */ t(TMDB_FIELD_LABELS[field])}</li>
            ))}
          </ul>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
