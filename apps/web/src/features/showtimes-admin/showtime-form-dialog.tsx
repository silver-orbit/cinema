import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { useListCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import { useListMovieVersions } from '@/api/generated/endpoints/movie-versions/movie-versions';
import { useListMovies } from '@/api/generated/endpoints/movies/movies';
import { useListRooms } from '@/api/generated/endpoints/rooms/rooms';
import {
  getGetShowtimeQueryKey,
  getListShowtimesQueryKey,
  getPreviewShowtimePricesQueryKey,
  useCreateShowtime,
  useUpdateShowtime,
} from '@/api/generated/endpoints/showtimes/showtimes';
import {
  CinemaAdminStatus,
  ErrorCode,
  type MovieAdmin,
  type ShowtimeAdmin,
} from '@/api/generated/model';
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
import { useSession } from '@/features/auth/session';
import {
  diffShowtime,
  showtimeFormDefaults,
  showtimeFormSchema,
  vnLocalToIso,
  type ShowtimeFormValues,
} from '@/features/showtimes-admin/showtime.schema';
import { tKey } from '@/i18n';
import { formatScreeningVersion } from '@/lib/format';

const CINEMA_STATE_NAMES = {
  draft: tKey('draft', 'admin'),
  active: tKey('active', 'admin'),
  inactive: tKey('inactive', 'admin'),
  closed: tKey('closed', 'admin'),
} as const;

const CONFLICT_MESSAGE = tKey(
  'This room is already booked at this time (including cleanup). Choose another time or room.',
  'admin',
);

/** Maps an API field to a form field; everything else lands on the top alert. */
const FIELD_MAP: Record<string, keyof ShowtimeFormValues> = {
  roomId: 'roomId',
  movieVersionId: 'movieVersionId',
  startAt: 'time',
  prerollMinutes: 'prerollMinutes',
  salesOpenAt: 'salesOpen',
};

type ShowtimeFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Draft screening for edit mode; omit to create. */
  showtime?: ShowtimeAdmin;
  /** Movie title shown for the preselected movie in edit mode. */
  movieTitle?: string;
};

export function ShowtimeFormDialog({
  open,
  onOpenChange,
  showtime,
  movieTitle,
}: ShowtimeFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ShowtimeFormContent
          showtime={showtime}
          movieTitle={movieTitle}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function ShowtimeFormContent({
  showtime,
  movieTitle,
  onOpenChange,
}: {
  showtime?: ShowtimeAdmin;
  movieTitle?: string;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = showtime !== undefined;
  const [formError, setFormError] = useState<string | null>(null);
  const cinemaLocked = user?.role !== 'admin' && !!user?.cinemaId;

  const form = useForm<ShowtimeFormValues>({
    resolver: zodResolver(showtimeFormSchema),
    // Manager/staff are pinned to their own cinema.
    defaultValues: showtimeFormDefaults(
      showtime,
      cinemaLocked ? (user?.cinemaId ?? undefined) : undefined,
    ),
  });

  const watched = useWatch({ control: form.control });
  const cinemaId = watched.cinemaId ?? '';
  const movieId = watched.movieId ?? '';

  const cinemasQuery = useListCinemas({ limit: 100, status: 'active' });
  const cinemas = cinemasQuery.data?.data ?? [];
  const roomsQuery = useListRooms(
    cinemaId,
    { status: 'active', limit: 100 },
    { query: { enabled: !!cinemaId } },
  );
  const rooms = roomsQuery.data?.data ?? [];

  const [movieSearch, setMovieSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    debounceRef.current = setTimeout(() => setDebouncedQ(movieSearch.trim()), 300);
    return () => clearTimeout(debounceRef.current);
  }, [movieSearch]);
  const moviesQuery = useListMovies(
    { status: 'published', q: debouncedQ || undefined, limit: 20 },
    { query: { enabled: !movieId } },
  );
  const movies = moviesQuery.data?.data ?? [];

  const versionsQuery = useListMovieVersions(
    movieId,
    { status: 'active', limit: 100 },
    { query: { enabled: !!movieId } },
  );
  const versions = versionsQuery.data?.data ?? [];

  const selectedRoom = rooms.find((r) => r.id === watched.roomId);
  const selectedVersion = versions.find((v) => v.id === watched.movieVersionId);
  const formatMismatch =
    !!selectedRoom &&
    !!selectedVersion &&
    (!selectedRoom.experiences.includes(selectedVersion.experience) ||
      (selectedVersion.dimension === '3D' && !selectedRoom.supports3D));

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListShowtimesQueryKey() });
    if (showtime) {
      void queryClient.invalidateQueries({ queryKey: getGetShowtimeQueryKey(showtime.id) });
      void queryClient.invalidateQueries({
        queryKey: getPreviewShowtimePricesQueryKey(showtime.id),
      });
    }
  };

  const createMutation = useCreateShowtime({
    mutation: {
      onSuccess: (res) => {
        toast.success(t('Screening scheduled as a draft'));
        invalidate();
        onOpenChange(false);
        navigate(`/admin/showtimes/${res.data.id}`);
      },
    },
  });
  const updateMutation = useUpdateShowtime({
    mutation: {
      onSuccess: () => {
        toast.success(t('Screening updated'));
        invalidate();
        onOpenChange(false);
      },
    },
  });
  const pending = createMutation.isPending || updateMutation.isPending;

  const currentValues = watched as ShowtimeFormValues;
  const noChanges =
    isEdit && !!showtime && Object.keys(diffShowtime(showtime, currentValues)).length === 0;

  const handleError = (error: unknown) => {
    if (!(error instanceof ApiError)) {
      setFormError(getErrorMessage(error));
      return;
    }
    if (error.code === ErrorCode.SHOWTIMEDUPLICATE_START) {
      const message = getErrorMessage(error);
      form.setError('time', { message }, { shouldFocus: true });
      setFormError(message);
      return;
    }
    if (error.code === ErrorCode.SHOWTIMESCHEDULE_CONFLICT) {
      form.setError('time', { message: CONFLICT_MESSAGE });
      setFormError(t(CONFLICT_MESSAGE));
      return;
    }
    if (error.code === ErrorCode.SHOWTIMEROOM_NOT_FOUND) {
      form.setError('roomId', { message: getErrorMessage(error) });
      return;
    }
    if (error.code === ErrorCode.SHOWTIMEVERSION_NOT_FOUND) {
      form.setError('movieVersionId', { message: getErrorMessage(error) });
      return;
    }
    const fields = toFieldErrors(error);
    let mapped = false;
    for (const [field, message] of Object.entries(fields)) {
      const target = FIELD_MAP[field];
      if (target) {
        form.setError(target, { message });
        mapped = true;
      }
    }
    setFormError(mapped ? t('Check the highlighted fields.') : getErrorMessage(error));
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await form.handleSubmit((values) => {
        setFormError(null);
        const salesOpenAt = values.salesOpen
          ? vnLocalToIso(values.salesOpen.slice(0, 10), values.salesOpen.slice(11, 16))
          : null;
        if (isEdit && showtime) {
          const patch = diffShowtime(showtime, values);
          if (Object.keys(patch).length === 0) {
            onOpenChange(false);
            return;
          }
          return updateMutation.mutateAsync({ id: showtime.id, data: patch }).catch(handleError);
        }
        return createMutation
          .mutateAsync({
            data: {
              roomId: values.roomId,
              movieVersionId: values.movieVersionId,
              startAt: vnLocalToIso(values.date, values.time),
              prerollMinutes: values.prerollMinutes,
              ...(salesOpenAt ? { salesOpenAt } : {}),
            },
          })
          .catch(handleError);
      })(e);
    } finally {
      inFlight.current = false;
    }
  };

  const [pickedTitle, setPickedTitle] = useState<string | undefined>(movieTitle);
  const inFlight = useRef(false);
  const pickMovie = (movie: MovieAdmin) => {
    form.setValue('movieId', movie.id, { shouldValidate: true });
    form.setValue('movieVersionId', '');
    setPickedTitle(movie.title);
    setMovieSearch('');
  };

  const selectedMovieTitle = movies.find((m) => m.id === movieId)?.title ?? pickedTitle;

  return (
    <DialogContent
      className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
      showCloseButton={!pending}
      onEscapeKeyDown={(e) => pending && e.preventDefault()}
      onInteractOutside={(e) => pending && e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle>{isEdit ? t('Edit draft screening') : t('New screening')}</DialogTitle>
        <DialogDescription>
          {isEdit
            ? t('Only changed fields are sent. Missing fields keep their current values.')
            : t('The screening is created as a draft. Publish it when it is ready to go on sale.')}
        </DialogDescription>
      </DialogHeader>
      <Form {...form}>
        <form noValidate onSubmit={onSubmit} className="space-y-4">
          {formError && (
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="text-error">{formError}</AlertDescription>
            </Alert>
          )}

          <FormField
            control={form.control}
            name="cinemaId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Cinema')}</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={(v) => {
                    field.onChange(v);
                    form.setValue('roomId', '');
                  }}
                  disabled={cinemaLocked || pending}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={t('Select a cinema')} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {cinemas.map((c) => (
                      <SelectItem
                        key={c.id}
                        value={c.id}
                        disabled={c.status !== CinemaAdminStatus.active}
                      >
                        {c.name}
                        {c.status !== CinemaAdminStatus.active
                          ? ` (${t(CINEMA_STATE_NAMES[c.status])})`
                          : ''}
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
            name="roomId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Room')}</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!cinemaId || pending}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue
                        placeholder={cinemaId ? t('Select a room') : t('Select a cinema first')}
                      />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {rooms.map((r) => (
                      <SelectItem key={r.id} value={r.id} disabled={!r.publishedLayout}>
                        {r.name}
                        {r.publishedLayout
                          ? ` · ${t('Layout v{{layoutVersion}}', { layoutVersion: r.publishedLayout.version })}`
                          : ` · ${t('No published layout')}`}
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
            name="movieId"
            render={() => (
              <FormItem>
                <FormLabel>{t('Movie')}</FormLabel>
                {movieId && selectedMovieTitle ? (
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
                      {selectedMovieTitle}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => {
                        form.setValue('movieId', '');
                        form.setValue('movieVersionId', '');
                      }}
                    >
                      {t('Change')}
                    </Button>
                  </div>
                ) : (
                  <>
                    <FormControl>
                      <Input
                        placeholder={t('Search published movies…')}
                        value={movieSearch}
                        onChange={(e) => setMovieSearch(e.target.value)}
                        disabled={pending}
                      />
                    </FormControl>
                    <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1">
                      {moviesQuery.isPending ? (
                        <li className="px-2 py-1.5 text-sm text-muted-foreground">
                          {t('Searching…')}
                        </li>
                      ) : moviesQuery.isError ? (
                        <li className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm text-error">
                          {getErrorMessage(moviesQuery.error)}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => moviesQuery.refetch()}
                          >
                            {t('Try again')}
                          </Button>
                        </li>
                      ) : movies.length === 0 ? (
                        <li className="px-2 py-1.5 text-sm text-muted-foreground">
                          {t('No published movies found.')}
                        </li>
                      ) : (
                        movies.map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
                              onClick={() => pickMovie(m)}
                            >
                              {m.title}
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  </>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="movieVersionId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Version')}</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!movieId || pending}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue
                        placeholder={movieId ? t('Select a version') : t('Select a movie first')}
                      />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {formatScreeningVersion(v)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formatMismatch && (
                  <p className="text-xs text-amber-400">
                    {t('This room may not support the selected format. The server will confirm.')}
                  </p>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-2 gap-3">
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Date')}</FormLabel>
                  <FormControl>
                    <Input type="date" disabled={pending} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="time"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Start time')}</FormLabel>
                  <FormControl>
                    <Input type="time" step={300} disabled={pending} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="prerollMinutes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Preroll minutes')}</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min={0}
                    max={30}
                    disabled={pending}
                    {...field}
                    onChange={(e) => field.onChange(e.target.valueAsNumber)}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="salesOpen"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Sales open at (optional)')}</FormLabel>
                <FormControl>
                  <Input type="datetime-local" disabled={pending} {...field} />
                </FormControl>
                <p className="text-xs text-muted-foreground">
                  {t('Leave empty to let the server apply its default when publishing.')}
                </p>
                <FormMessage />
              </FormItem>
            )}
          />

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={pending}>
                {t('Cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending || noChanges}>
              {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
              {isEdit ? t('Save changes') : t('Schedule screening')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
