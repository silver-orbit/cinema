import { zodResolver } from '@hookform/resolvers/zod';
import { EXPERIENCES } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getGetCinemaQueryKey } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  getGetRoomQueryKey,
  getListRoomsQueryKey,
  useCreateRoom,
  useUpdateRoom,
} from '@/api/generated/endpoints/rooms/rooms';
import { ErrorCode, type Room } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { diffRoom, roomFormSchema, type RoomFormValues } from '@/features/rooms/room.schema';
import { tKey } from '@/i18n';

const SCHEDULED_EDIT_MESSAGE = tKey(
  'Running or upcoming screenings need the formats you removed. Keep them or reschedule those screenings first.',
  'admin',
);

type RoomFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cinemaId: string;
  /** Set for edit mode; omit to create. */
  room?: Room;
};

export function RoomFormDialog({ open, onOpenChange, cinemaId, room }: RoomFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Remounting on each open resets the form without an effect. */}
      {open ? (
        <RoomFormContent cinemaId={cinemaId} room={room} onOpenChange={onOpenChange} />
      ) : null}
    </Dialog>
  );
}

function RoomFormContent({
  cinemaId,
  room,
  onOpenChange,
}: {
  cinemaId: string;
  room?: Room;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const isEdit = room !== undefined;

  const form = useForm<RoomFormValues>({
    resolver: zodResolver(roomFormSchema),
    defaultValues: {
      code: room?.code ?? '',
      name: room?.name ?? '',
      experiences: room?.experiences ?? ['STANDARD'],
      supports3D: room?.supports3D ?? false,
    },
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListRoomsQueryKey(cinemaId) });
    void queryClient.invalidateQueries({ queryKey: getGetCinemaQueryKey(cinemaId) });
    if (room) {
      void queryClient.invalidateQueries({ queryKey: getGetRoomQueryKey(room.id) });
    }
  };

  // Hook-level onSuccess still runs after the form unmounts (mutate() callbacks are
  // dropped then), so invalidation + toast must live here, not in mutate().
  const savedToast = (message: string) => () => {
    toast.success(message);
    invalidate();
  };
  const createMutation = useCreateRoom({ mutation: { onSuccess: savedToast(t('Room created')) } });
  const updateMutation = useUpdateRoom({ mutation: { onSuccess: savedToast(t('Room updated')) } });

  const pending = createMutation.isPending || updateMutation.isPending;

  const watched = useWatch({ control: form.control });
  const currentValues: RoomFormValues = {
    code: watched.code ?? '',
    name: watched.name ?? '',
    experiences: watched.experiences ?? [],
    supports3D: watched.supports3D ?? false,
  };
  const noChanges = isEdit && Object.keys(diffRoom(room, currentValues)).length === 0;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);

    const handleError = (error: unknown) => {
      if (error instanceof ApiError && error.code === ErrorCode.ROOMCODE_TAKEN) {
        form.setError('code', { message: getErrorMessage(error) });
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.ROOMSCHEDULED) {
        setFormError(t(SCHEDULED_EDIT_MESSAGE));
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.ROOMCLOSED) {
        setFormError(getErrorMessage(error));
        return;
      }
      if (
        error instanceof ApiError &&
        (error.code === ErrorCode.ROOMNOT_FOUND || error.code === ErrorCode.CINEMANOT_FOUND)
      ) {
        toast.error(getErrorMessage(error));
        onOpenChange(false);
        invalidate();
        return;
      }
      const fieldErrors = toFieldErrors(error);
      let applied = false;
      for (const field of ['code', 'name', 'experiences', 'supports3D'] as const) {
        if (fieldErrors[field]) {
          form.setError(field, { message: fieldErrors[field] });
          applied = true;
        }
      }
      if (!applied) setFormError(getErrorMessage(error));
    };

    if (isEdit) {
      const body = diffRoom(room, values);
      // No-op edits produce an empty diff to skip the PATCH.
      if (Object.keys(body).length === 0) {
        onOpenChange(false);
        return;
      }
      updateMutation.mutate(
        { id: room.id, data: body },
        { onSuccess: () => onOpenChange(false), onError: handleError },
      );
    } else {
      createMutation.mutate(
        {
          id: cinemaId,
          data: {
            code: values.code,
            name: values.name,
            experiences: values.experiences,
            supports3D: values.supports3D,
          },
        },
        { onSuccess: () => onOpenChange(false), onError: handleError },
      );
    }
  });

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
          {isEdit ? t('Edit room {{code}}', { code: room.code }) : t('New room')}
        </DialogTitle>
        <DialogDescription>
          {isEdit
            ? t(
                'Formats and 3D support can only be narrowed while no running or upcoming screening needs them.',
              )
            : t('A room starts as a draft; activate it after its seat layout is published.')}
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
              name="code"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Code')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="P1"
                      autoComplete="off"
                      disabled={pending}
                      aria-required="true"
                      maxLength={50}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Name')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Phòng 1"
                      autoComplete="off"
                      disabled={pending}
                      aria-required="true"
                      maxLength={200}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="experiences"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Experiences')} <span className="text-required">*</span>
                </FormLabel>
                <div className="flex flex-wrap gap-4">
                  {EXPERIENCES.map((x) => {
                    const checked = field.value.includes(x);
                    return (
                      <label key={x} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={checked}
                          disabled={pending}
                          aria-label={x}
                          onCheckedChange={(next) =>
                            field.onChange(
                              next === true
                                ? [...field.value, x]
                                : field.value.filter((e) => e !== x),
                            )
                          }
                        />
                        {x}
                      </label>
                    );
                  })}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="supports3D"
            render={({ field }) => (
              <FormItem>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={field.value}
                    disabled={pending}
                    aria-label={t('Supports 3D')}
                    onCheckedChange={(next) => field.onChange(next === true)}
                  />
                  {t('Supports 3D screenings')}
                </label>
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
                  : t('Create room')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
