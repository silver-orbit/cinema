import { zodResolver } from '@hookform/resolvers/zod';
import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getListMovieVersionsQueryKey,
  useCreateMovieVersion,
  useUpdateMovieVersion,
} from '@/api/generated/endpoints/movie-versions/movie-versions';
import { getGetMovieQueryKey } from '@/api/generated/endpoints/movies/movies';
import { ErrorCode, type MovieVersion } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  diffMovieVersion,
  movieVersionFormSchema,
  sameVersionCombo,
  type MovieVersionFormValues,
} from '@/features/movies/movie-version.schema';
import { tKey } from '@/i18n';

const DUPLICATE_MESSAGE = tKey(
  'This movie already has a version with the same format and languages.',
  'admin',
);

type MovieVersionFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  movieId: string;
  /** Set for edit mode; omit to create. */
  version?: MovieVersion;
  /** Every version of the movie for the client-side duplicate guard; may be incomplete. */
  allVersions: MovieVersion[] | undefined;
  /** True when `allVersions` is known to contain every version (page covered the total). */
  allVersionsComplete: boolean;
};

export function MovieVersionFormDialog({
  open,
  onOpenChange,
  movieId,
  version,
  allVersions,
  allVersionsComplete,
}: MovieVersionFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Remounting on each open resets the form without an effect. */}
      {open ? (
        <MovieVersionFormContent
          movieId={movieId}
          version={version}
          allVersions={allVersions}
          allVersionsComplete={allVersionsComplete}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function MovieVersionFormContent({
  movieId,
  version,
  allVersions,
  allVersionsComplete,
  onOpenChange,
}: {
  movieId: string;
  version?: MovieVersion;
  allVersions?: MovieVersion[];
  allVersionsComplete: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const isEdit = version !== undefined;

  const form = useForm<MovieVersionFormValues>({
    resolver: zodResolver(movieVersionFormSchema),
    defaultValues: {
      dimension: version?.dimension ?? '2D',
      experience: version?.experience ?? 'STANDARD',
      audioLanguageCode: version?.audioLanguageCode ?? '',
      subtitleLanguageCode: version?.subtitleLanguageCode ?? '',
      status: version?.status ?? 'active',
    },
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListMovieVersionsQueryKey(movieId) });
    void queryClient.invalidateQueries({ queryKey: getGetMovieQueryKey(movieId) });
  };

  // Hook-level onSuccess still runs after the form unmounts (mutate() callbacks are
  // dropped then), so invalidation + toast must live here, not in mutate().
  const savedToast = (message: string) => () => {
    toast.success(message);
    invalidate();
  };
  const createMutation = useCreateMovieVersion({
    mutation: { onSuccess: savedToast(t('Version created')) },
  });
  const updateMutation = useUpdateMovieVersion({
    mutation: { onSuccess: savedToast(t('Version updated')) },
  });

  const pending = createMutation.isPending || updateMutation.isPending;

  const watched = useWatch({ control: form.control });
  const currentValues: MovieVersionFormValues = {
    dimension: watched.dimension ?? '2D',
    experience: watched.experience ?? 'STANDARD',
    audioLanguageCode: watched.audioLanguageCode ?? '',
    subtitleLanguageCode: watched.subtitleLanguageCode ?? '',
    status: watched.status ?? 'active',
  };
  const noChanges = isEdit && Object.keys(diffMovieVersion(version, currentValues)).length === 0;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);

    // Client duplicate guard: only reliable when the full list was fetched.
    const combo = {
      dimension: values.dimension,
      experience: values.experience,
      audio: values.audioLanguageCode,
      subtitle: values.subtitleLanguageCode === '' ? null : values.subtitleLanguageCode,
    };
    if (
      allVersionsComplete &&
      allVersions?.some((v) => v.id !== version?.id && sameVersionCombo(v, combo))
    ) {
      setFormError(t(DUPLICATE_MESSAGE));
      return;
    }

    const handleError = (error: unknown) => {
      if (error instanceof ApiError && error.code === ErrorCode.MOVIE_VERSIONDUPLICATE) {
        setFormError(t(DUPLICATE_MESSAGE));
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.MOVIE_VERSIONIN_USE) {
        setFormError(
          t(
            "Screenings already use this version, so its format and languages can't change. Deactivate it and add a new version instead.",
          ),
        );
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.MOVIE_VERSIONSCHEDULED) {
        setFormError(
          t("This version has running or upcoming screenings, so it can't be deactivated."),
        );
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.MOVIE_VERSIONLAST_ACTIVE) {
        setFormError(t('A published movie must keep at least one active version.'));
        return;
      }
      if (
        error instanceof ApiError &&
        (error.code === ErrorCode.MOVIE_VERSIONNOT_FOUND || error.code === ErrorCode.MOVIENOT_FOUND)
      ) {
        toast.error(getErrorMessage(error));
        onOpenChange(false);
        invalidate();
        return;
      }
      const fieldErrors = toFieldErrors(error);
      let applied = false;
      for (const field of [
        'dimension',
        'experience',
        'audioLanguageCode',
        'subtitleLanguageCode',
        'status',
      ] as const) {
        if (fieldErrors[field]) {
          form.setError(field, { message: fieldErrors[field] });
          applied = true;
        }
      }
      if (!applied) setFormError(getErrorMessage(error));
    };

    if (isEdit) {
      const body = diffMovieVersion(version, values);
      // No-op edits produce an empty diff, so skip the PATCH.
      if (Object.keys(body).length === 0) {
        onOpenChange(false);
        return;
      }
      updateMutation.mutate(
        { id: version.id, data: body },
        { onSuccess: () => onOpenChange(false), onError: handleError },
      );
    } else {
      createMutation.mutate(
        {
          id: movieId,
          data: {
            dimension: values.dimension,
            experience: values.experience,
            audioLanguageCode: values.audioLanguageCode,
            subtitleLanguageCode:
              values.subtitleLanguageCode === '' ? null : values.subtitleLanguageCode,
            status: values.status,
          },
        },
        { onSuccess: () => onOpenChange(false), onError: handleError },
      );
    }
  });

  const formatLabel = (dimension: string, experience: string) => `${dimension} · ${experience}`;

  return (
    <DialogContent
      showCloseButton={!pending}
      onEscapeKeyDown={(e) => {
        if (pending) e.preventDefault();
      }}
      onInteractOutside={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {isEdit
            ? t('Edit version {{dimension}}', {
                dimension: formatLabel(version.dimension, version.experience),
              })
            : t('New version')}
        </DialogTitle>
        <DialogDescription>
          {isEdit
            ? t('Format and languages can change only while no screening uses this version.')
            : t('A version combines a format with audio and subtitle languages.')}
        </DialogDescription>
      </DialogHeader>

      {formError && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="dimension"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Dimension')} <span className="text-required">*</span>
                  </FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={pending}>
                    <FormControl>
                      <SelectTrigger aria-required="true">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {DIMENSIONS.map((d) => (
                        <SelectItem key={d} value={d}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="experience"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Experience')} <span className="text-required">*</span>
                  </FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={pending}>
                    <FormControl>
                      <SelectTrigger aria-required="true">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {EXPERIENCES.map((x) => (
                        <SelectItem key={x} value={x}>
                          {x}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="audioLanguageCode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Audio language')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="en"
                      autoComplete="off"
                      disabled={pending}
                      aria-required="true"
                      maxLength={2}
                      {...field}
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t('Two-letter ISO 639-1 code, e.g. vi, en')}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="subtitleLanguageCode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Subtitles')}</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="vi"
                      autoComplete="off"
                      disabled={pending}
                      maxLength={2}
                      {...field}
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t('Leave empty for no subtitles')}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Status')} <span className="text-required">*</span>
                </FormLabel>
                <Select value={field.value} onValueChange={field.onChange} disabled={pending}>
                  <FormControl>
                    <SelectTrigger aria-required="true">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="active">{t('Active')}</SelectItem>
                    <SelectItem value="inactive">{t('Inactive')}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t('Cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending || noChanges} aria-busy={pending || undefined}>
              {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
              {isEdit
                ? pending
                  ? t('Saving…')
                  : t('Save changes')
                : pending
                  ? t('Creating…')
                  : t('Create version')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
