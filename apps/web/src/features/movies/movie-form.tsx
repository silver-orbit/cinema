import { zodResolver } from '@hookform/resolvers/zod';
import { MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArchiveIcon,
  DownloadIcon,
  FilmIcon,
  LayersIcon,
  Loader2Icon,
  OctagonXIcon,
  RocketIcon,
  SparklesIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getGetMovieQueryKey,
  getListCatalogMoviesQueryKey,
  getListMoviesQueryKey,
  useArchiveMovie,
  useCreateMovie,
  useDeleteMovie,
  usePublishMovie,
  useUpdateMovie,
} from '@/api/generated/endpoints/movies/movies';
import { ErrorCode, MovieAdminStatus, type MovieAdmin } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { genreLabel } from '@/components/movie/genre-label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  AGE_RATING_SUGGESTIONS,
  diffMovieUpdate,
  EMPTY_MOVIE_FORM_VALUES,
  extractMissingPublishFields,
  movieFormSchema,
  movieToFormValues,
  slugifyTitle,
  toCreateMovieRequest,
  type MovieFormValues,
} from '@/features/movies/movie.schema';
import { MovieStatusBadge } from '@/features/movies/movie-status-badge';
import type { TmdbImportClient } from '@/features/movies/tmdb-prefill';
import { TmdbPrefillDialog } from '@/features/movies/tmdb-prefill-dialog';
import { cn } from '@/lib/cn';

const TEXTAREA_CLASS =
  'flex min-h-24 w-full rounded-lg border border-input bg-surface-2 px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error';

const FORM_FIELD_NAMES = [
  'title',
  'slug',
  'originalTitle',
  'synopsis',
  'durationMinutes',
  'releaseDate',
  'ageRating',
  'posterUrl',
  'backdropUrl',
  'trailerUrl',
  'genres',
  'directorNames',
  'castNames',
  'tmdbId',
  'isFeatured',
] as const;

type MovieFormProps = {
  /** Present on `/admin/movies/:id`; omitted on `/admin/movies/new`. */
  movie?: MovieAdmin;
  readOnly?: boolean;
  /** Wired once #114 ships in OpenAPI; omitted otherwise so no dead button renders. */
  tmdbClient?: TmdbImportClient;
  onCreated?: (created: MovieAdmin) => void;
  onDeleted?: () => void;
};

type ActionErrorState = {
  message: string;
  missingLabels?: string[];
  missingVersions?: boolean;
};

function isPreviewableUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function MovieForm({
  movie,
  readOnly = false,
  tmdbClient,
  onCreated,
  onDeleted,
}: MovieFormProps) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const isEdit = movie !== undefined;

  const [slugTouched, setSlugTouched] = useState(isEdit);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionErrorState | null>(null);
  const [prefillNotice, setPrefillNotice] = useState(false);

  const [tmdbOpen, setTmdbOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const form = useForm<MovieFormValues>({
    resolver: zodResolver(movieFormSchema),
    defaultValues: isEdit ? movieToFormValues(movie) : EMPTY_MOVIE_FORM_VALUES,
  });

  const invalidateMovies = () => {
    void queryClient.invalidateQueries({ queryKey: getListMoviesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListCatalogMoviesQueryKey() });
  };

  const createMutation = useCreateMovie({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetMovieQueryKey(response.data.id), response);
        invalidateMovies();
        toast.success(t('Movie draft created'));
        onCreated?.(response.data);
      },
    },
  });

  const updateMutation = useUpdateMovie({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetMovieQueryKey(response.data.id), response);
        invalidateMovies();
        form.reset(movieToFormValues(response.data));
        setFormError(null);
        setActionError(null);
        setPrefillNotice(false);
        toast.success(t('Movie saved'));
      },
    },
  });

  const publishMutation = usePublishMovie({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetMovieQueryKey(response.data.id), response);
        invalidateMovies();
        setActionError(null);
        toast.success(t('Movie published'));
      },
    },
  });

  const archiveMutation = useArchiveMovie({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetMovieQueryKey(response.data.id), response);
        invalidateMovies();
        setActionError(null);
        toast.success(t('Movie archived'));
      },
    },
  });

  const deleteMutation = useDeleteMovie({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({ queryKey: getGetMovieQueryKey(variables.id) });
        invalidateMovies();
        toast.success(t('Draft movie deleted'));
        onDeleted?.();
      },
    },
  });

  const saving = createMutation.isPending || updateMutation.isPending;
  const lifecyclePending =
    publishMutation.isPending || archiveMutation.isPending || deleteMutation.isPending;
  const busy = saving || lifecyclePending;
  const disabled = readOnly || busy;

  const watched = useWatch({ control: form.control });
  const currentValues: MovieFormValues = {
    title: watched.title ?? '',
    slug: watched.slug ?? '',
    originalTitle: watched.originalTitle ?? '',
    synopsis: watched.synopsis ?? '',
    durationMinutes: watched.durationMinutes ?? '',
    releaseDate: watched.releaseDate ?? '',
    ageRating: watched.ageRating ?? '',
    posterUrl: watched.posterUrl ?? '',
    backdropUrl: watched.backdropUrl ?? '',
    trailerUrl: watched.trailerUrl ?? '',
    genres: (watched.genres as MovieGenre[] | undefined) ?? [],
    directorNames: watched.directorNames ?? '',
    castNames: watched.castNames ?? '',
    tmdbId: watched.tmdbId ?? '',
    isFeatured: watched.isFeatured ?? false,
  };

  const hasChanges = !isEdit || Object.keys(diffMovieUpdate(movie, currentValues)).length > 0;

  const handleSaveError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.MOVIESLUG_TAKEN) {
        form.setError('slug', { message: getErrorMessage(error) });
        return;
      }
      if (error.code === ErrorCode.MOVIETMDB_TAKEN) {
        form.setError('tmdbId', { message: getErrorMessage(error) });
        return;
      }
      if (error.code === ErrorCode.MOVIESCHEDULED) {
        form.setError('durationMinutes', {
          message: t(
            'Cancel or finish running and upcoming screenings before changing the duration.',
          ),
        });
        setFormError(getErrorMessage(error));
        return;
      }
      if (error.code === ErrorCode.MOVIEINCOMPLETE) {
        const missing = extractMissingPublishFields(error.errors);
        for (const field of missing.formFields) {
          form.setError(field, { message: t('Required while movie is published') });
        }
        setFormError(
          t('A published movie must keep its duration, release date, age rating and poster URL.'),
        );
        return;
      }
      if (error.code === ErrorCode.MOVIENOT_FOUND) {
        toast.error(getErrorMessage(error));
        invalidateMovies();
        setFormError(getErrorMessage(error));
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    let applied = false;
    for (const field of FORM_FIELD_NAMES) {
      if (fieldErrors[field]) {
        form.setError(field, { message: fieldErrors[field] });
        applied = true;
      }
    }
    if (!applied) {
      setFormError(getErrorMessage(error));
    }
  };

  const onSubmit = form.handleSubmit((values) => {
    if (readOnly) return;
    setFormError(null);
    setActionError(null);

    if (isEdit) {
      const body = diffMovieUpdate(movie, values);
      if (Object.keys(body).length === 0) return;
      updateMutation.mutate({ id: movie.id, data: body }, { onError: handleSaveError });
      return;
    }

    createMutation.mutate({ data: toCreateMovieRequest(values) }, { onError: handleSaveError });
  });

  const handlePublish = async () => {
    if (!movie) return;
    setActionError(null);
    try {
      await publishMutation.mutateAsync({ id: movie.id });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.MOVIEINCOMPLETE) {
        const missing = extractMissingPublishFields(error.errors);
        for (const field of missing.formFields) {
          form.setError(field, { message: t('Required before publishing') });
        }
        setActionError({
          message: t(
            'This movie cannot be published yet. Complete the missing requirements below:',
          ),
          missingLabels: missing.labels.length > 0 ? missing.labels : undefined,
          missingVersions: missing.missingVersions,
        });
      } else {
        const message = getErrorMessage(error);
        setActionError({ message });
        toast.error(message);
      }
    }
  };

  const handleArchive = async () => {
    if (!movie) return;
    setActionError(null);
    try {
      await archiveMutation.mutateAsync({ id: movie.id });
    } catch (error) {
      const message =
        error instanceof ApiError && error.code === ErrorCode.MOVIESCHEDULED
          ? t(
              'Cannot archive this movie while running or upcoming screenings exist. Cancel or finish those screenings first.',
            )
          : getErrorMessage(error);
      setActionError({ message });
      toast.error(message);
    }
  };

  const handleDelete = async () => {
    if (!movie) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync({ id: movie.id });
    } catch (error) {
      const message = getErrorMessage(error);
      setActionError({ message });
      toast.error(message);
    }
  };

  const toggleGenre = (genre: MovieGenre) => {
    const current = form.getValues('genres');
    const next = current.includes(genre)
      ? current.filter((item) => item !== genre)
      : [...current, genre];
    form.setValue('genres', next, { shouldDirty: true, shouldValidate: true });
  };

  const handleTmdbApply = (nextValues: MovieFormValues) => {
    for (const field of FORM_FIELD_NAMES) {
      form.setValue(field, nextValues[field] as never, {
        shouldDirty: true,
        shouldValidate: false,
      });
    }
    if (nextValues.slug) setSlugTouched(true);
    setFormError(null);
    setPrefillNotice(true);
  };

  return (
    <div className="space-y-6">
      {isEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel p-4">
          <div className="flex flex-wrap items-center gap-3">
            <MovieStatusBadge status={movie.status} />
            {movie.isFeatured ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                <SparklesIcon className="size-3" aria-hidden="true" />
                {t('Featured')}
              </span>
            ) : null}
            <span className="font-mono text-xs text-muted-foreground">{movie.slug}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={`/admin/movies/${movie.id}/versions`}>
                <LayersIcon className="size-4" aria-hidden="true" />
                {t('Movie versions')}
              </Link>
            </Button>

            {!readOnly && movie.status !== MovieAdminStatus.published ? (
              <div className="flex flex-wrap items-center gap-2">
                {hasChanges ? (
                  <span className="text-xs text-muted-foreground">
                    {t('Save changes before publishing')}
                  </span>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || hasChanges}
                  title={hasChanges ? t('Save changes before publishing') : undefined}
                  onClick={() => setPublishOpen(true)}
                >
                  <RocketIcon className="size-4" aria-hidden="true" />
                  {t('Publish movie')}
                </Button>
              </div>
            ) : null}

            {!readOnly && movie.status === MovieAdminStatus.published ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setArchiveOpen(true)}
              >
                <ArchiveIcon className="size-4" aria-hidden="true" />
                {t('Archive movie')}
              </Button>
            ) : null}

            {!readOnly && movie.status === MovieAdminStatus.draft ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2Icon className="size-4" aria-hidden="true" />
                {t('Delete draft')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {readOnly ? (
        <Alert>
          <FilmIcon aria-hidden="true" />
          <AlertDescription>
            {t('Read-only view. Only administrators can edit, publish, archive or delete movies.')}
          </AlertDescription>
        </Alert>
      ) : null}

      {prefillNotice && !readOnly ? (
        <Alert>
          <DownloadIcon aria-hidden="true" />
          <AlertDescription>
            {t(
              'Form prefilled from TMDB. Review genres, age rating and slug, then save to commit to the database.',
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="space-y-2 text-error">
            <p>{actionError.message}</p>
            {actionError.missingLabels && actionError.missingLabels.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-xs">
                {actionError.missingLabels.map((label) => (
                  <li key={label}>{/* i18n-dynamic */ t(label)}</li>
                ))}
              </ul>
            ) : null}
            {actionError.missingVersions && isEdit ? (
              <p>
                <Link
                  to={`/admin/movies/${movie.id}/versions`}
                  className="font-semibold underline underline-offset-4 hover:opacity-80"
                >
                  {t('Open movie versions to add or activate a version')}
                </Link>
              </p>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {formError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      ) : null}

      {!readOnly && tmdbClient ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-foreground">{t('Optional TMDB prefill')}</p>
            <p className="text-xs text-muted-foreground">
              {t(
                'Search TMDB through the server to prefill metadata. Nothing is saved until you submit.',
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => setTmdbOpen(true)}
          >
            <DownloadIcon className="size-4" aria-hidden="true" />
            {t('Prefill from TMDB')}
          </Button>
        </div>
      ) : null}

      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-3">
            {/* Main details */}
            <div className="space-y-6 xl:col-span-2">
              <section className="space-y-4 rounded-xl border border-border bg-panel p-5">
                <div>
                  <h2 className="text-base font-bold text-foreground">{t('Core details')}</h2>
                  <p className="text-xs text-muted-foreground">
                    {t('Only title and slug are required to save a draft.')}
                  </p>
                </div>

                <div className="grid items-start gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="title"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('Title')} <span className="text-required">*</span>
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Stellar Odyssey"
                            disabled={disabled}
                            aria-required="true"
                            {...field}
                            onChange={(e) => {
                              field.onChange(e);
                              if (!isEdit && !slugTouched) {
                                form.setValue('slug', slugifyTitle(e.target.value), {
                                  shouldValidate: false,
                                });
                              }
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="slug"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center justify-between gap-2">
                          <FormLabel>
                            {t('Slug')} <span className="text-required">*</span>
                          </FormLabel>
                          {!readOnly ? (
                            <button
                              type="button"
                              disabled={disabled || currentValues.title.trim().length === 0}
                              className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                              onClick={() => {
                                setSlugTouched(true);
                                form.setValue('slug', slugifyTitle(form.getValues('title')), {
                                  shouldDirty: true,
                                  shouldValidate: true,
                                });
                              }}
                            >
                              {t('Generate from title')}
                            </button>
                          ) : null}
                        </div>
                        <FormControl>
                          <Input
                            placeholder="stellar-odyssey"
                            autoComplete="off"
                            disabled={disabled}
                            aria-required="true"
                            {...field}
                            onChange={(e) => {
                              setSlugTouched(true);
                              field.onChange(e);
                            }}
                          />
                        </FormControl>
                        <FormDescription>
                          {t('Lower-case URL segment; "suggestions" is reserved.')}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid items-start gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="originalTitle"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Original title')}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t('Original language title (optional)')}
                            disabled={disabled}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="tmdbId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('TMDB ID')}</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="numeric"
                            placeholder={t('e.g. 157336 (optional)')}
                            disabled={disabled}
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          {t('Unique integer used to detect duplicate TMDB imports.')}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="synopsis"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Synopsis')}</FormLabel>
                      <FormControl>
                        <textarea
                          rows={4}
                          placeholder={t('Short plot summary shown on the public catalog…')}
                          disabled={disabled}
                          className={TEXTAREA_CLASS}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </section>

              <section className="space-y-4 rounded-xl border border-border bg-panel p-5">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    {t('Release & classification')}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'Duration, release date, age rating and poster URL are required before publishing.',
                    )}
                  </p>
                </div>

                <div className="grid items-start gap-4 md:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="durationMinutes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Duration (minutes)')}</FormLabel>
                        <FormControl>
                          <Input
                            inputMode="numeric"
                            placeholder="120"
                            disabled={disabled}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="releaseDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Release date')}</FormLabel>
                        <FormControl>
                          <Input type="date" disabled={disabled} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="ageRating"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Age rating')}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="P, K, T13, T16, T18…"
                            disabled={disabled}
                            {...field}
                          />
                        </FormControl>
                        {!readOnly ? (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {AGE_RATING_SUGGESTIONS.map((rating) => {
                              const active = field.value.trim() === rating;
                              return (
                                <button
                                  key={rating}
                                  type="button"
                                  disabled={disabled}
                                  aria-pressed={active}
                                  onClick={() =>
                                    form.setValue('ageRating', active ? '' : rating, {
                                      shouldDirty: true,
                                      shouldValidate: true,
                                    })
                                  }
                                  className={cn(
                                    'rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-50',
                                    active
                                      ? 'border-primary bg-primary/15 text-primary'
                                      : 'border-border bg-surface-2 text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {rating}
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="isFeatured"
                  render={({ field }) => (
                    <FormItem className="flex items-start gap-3 space-y-0 rounded-lg border border-border bg-surface-2 p-3.5">
                      <FormControl>
                        <Checkbox
                          id="movie-is-featured"
                          checked={field.value}
                          disabled={disabled}
                          onCheckedChange={(checked) => field.onChange(checked === true)}
                        />
                      </FormControl>
                      <div className="space-y-0.5 leading-none">
                        <FormLabel htmlFor="movie-is-featured" className="cursor-pointer">
                          {t('Feature on home hero carousel')}
                        </FormLabel>
                        <FormDescription>
                          {t(
                            'Published featured movies are highlighted at the top of the home page.',
                          )}
                        </FormDescription>
                      </div>
                    </FormItem>
                  )}
                />
              </section>

              <section className="space-y-4 rounded-xl border border-border bg-panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">{t('Genres')}</h2>
                    <p className="text-xs text-muted-foreground">
                      {t('Select one or more genres ({{genres}} selected).', {
                        genres: currentValues.genres.length,
                      })}
                    </p>
                  </div>
                  {!readOnly && currentValues.genres.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() =>
                        form.setValue('genres', [], { shouldDirty: true, shouldValidate: true })
                      }
                    >
                      {t('Clear genres')}
                    </Button>
                  ) : null}
                </div>

                <fieldset disabled={disabled} className="space-y-2">
                  <legend className="sr-only">{t('Movie genres')}</legend>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {MOVIE_GENRES.map((genre) => {
                      const checked = currentValues.genres.includes(genre);
                      const id = `genre-${genre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
                      return (
                        <div
                          key={genre}
                          className={cn(
                            'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                            checked
                              ? 'border-primary/60 bg-primary/10 text-foreground'
                              : 'border-border bg-surface-2 text-muted-foreground hover:text-foreground',
                            disabled && 'opacity-60',
                          )}
                        >
                          <Checkbox
                            id={id}
                            checked={checked}
                            disabled={disabled}
                            onCheckedChange={() => toggleGenre(genre)}
                          />
                          <label
                            htmlFor={id}
                            className={cn(
                              'flex-1 select-none',
                              disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                            )}
                          >
                            {genreLabel(genre)}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              </section>

              <section className="space-y-4 rounded-xl border border-border bg-panel p-5">
                <div>
                  <h2 className="text-base font-bold text-foreground">{t('Credits')}</h2>
                  <p className="text-xs text-muted-foreground">
                    {t('Separate names with commas or new lines (up to 50 unique names each).')}
                  </p>
                </div>

                <FormField
                  control={form.control}
                  name="directorNames"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Directors')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Christopher Nolan, Emma Thomas"
                          disabled={disabled}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="castNames"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Cast')}</FormLabel>
                      <FormControl>
                        <textarea
                          rows={2}
                          placeholder="Matthew McConaughey, Anne Hathaway, Jessica Chastain"
                          disabled={disabled}
                          className={cn(TEXTAREA_CLASS, 'min-h-18')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </section>
            </div>

            {/* Media column */}
            <div className="space-y-6">
              <section className="space-y-4 rounded-xl border border-border bg-panel p-5">
                <div>
                  <h2 className="text-base font-bold text-foreground">{t('Media')}</h2>
                  <p className="text-xs text-muted-foreground">
                    {t('Use full http:// or https:// URLs. Poster URL is required for publishing.')}
                  </p>
                </div>

                <FormField
                  control={form.control}
                  name="posterUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Poster URL')}</FormLabel>
                      <FormControl>
                        <Input type="url" placeholder="https://…" disabled={disabled} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {isPreviewableUrl(currentValues.posterUrl) ? (
                  <div className="overflow-hidden rounded-lg border border-border bg-surface-2">
                    <img
                      src={currentValues.posterUrl.trim()}
                      alt={t('Poster preview')}
                      width={240}
                      height={360}
                      className="mx-auto aspect-2/3 max-h-64 w-auto object-cover"
                    />
                  </div>
                ) : null}

                <FormField
                  control={form.control}
                  name="backdropUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Backdrop URL')}</FormLabel>
                      <FormControl>
                        <Input type="url" placeholder="https://…" disabled={disabled} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {isPreviewableUrl(currentValues.backdropUrl) ? (
                  <div className="overflow-hidden rounded-lg border border-border bg-surface-2">
                    <img
                      src={currentValues.backdropUrl.trim()}
                      alt={t('Backdrop preview')}
                      width={320}
                      height={180}
                      className="aspect-video w-full object-cover"
                    />
                  </div>
                ) : null}

                <FormField
                  control={form.control}
                  name="trailerUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Trailer URL')}</FormLabel>
                      <FormControl>
                        <Input
                          type="url"
                          placeholder="https://youtube.com/watch?v=…"
                          disabled={disabled}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </section>

              {!readOnly ? (
                <div className="flex flex-col gap-2 rounded-xl border border-border bg-panel p-5">
                  <Button
                    type="submit"
                    disabled={busy || (isEdit && !hasChanges)}
                    aria-busy={saving || undefined}
                    className="w-full"
                  >
                    {saving ? (
                      <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    {isEdit
                      ? saving
                        ? t('Saving…')
                        : t('Save changes')
                      : saving
                        ? t('Creating draft…')
                        : t('Create draft')}
                  </Button>
                  {isEdit && hasChanges ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        form.reset(movieToFormValues(movie));
                        setFormError(null);
                        setPrefillNotice(false);
                      }}
                    >
                      {t('Discard unsaved changes')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </form>
      </Form>

      {tmdbClient && !readOnly ? (
        <TmdbPrefillDialog
          open={tmdbOpen}
          onOpenChange={setTmdbOpen}
          client={tmdbClient}
          currentValues={currentValues}
          isCreateMode={!isEdit}
          onApply={handleTmdbApply}
        />
      ) : null}

      {isEdit && !readOnly ? (
        <>
          <ConfirmDialog
            open={publishOpen}
            onOpenChange={setPublishOpen}
            title={t('Publish "{{title}}"?', { title: movie.title })}
            description={t(
              'This movie will appear in the public catalog once all required fields and an active movie version are present.',
            )}
            confirmLabel={t('Publish')}
            onConfirm={handlePublish}
          />

          <ConfirmDialog
            open={archiveOpen}
            onOpenChange={setArchiveOpen}
            title={t('Archive "{{title}}"?', { title: movie.title })}
            description={t(
              'Archiving removes the movie from the public catalog without deleting its versions. Archiving is blocked if running or upcoming screenings exist.',
            )}
            confirmLabel={t('Archive')}
            onConfirm={handleArchive}
          />

          <ConfirmDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            variant="destructive"
            title={t('Delete draft "{{title}}"?', { title: movie.title })}
            description={t(
              'This cannot be undone. Draft movies with versions or referenced by any screening cannot be deleted.',
            )}
            confirmLabel={t('Delete draft')}
            onConfirm={handleDelete}
          />
        </>
      ) : null}
    </div>
  );
}
