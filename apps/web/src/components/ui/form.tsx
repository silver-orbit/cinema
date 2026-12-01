import { Slot } from '@radix-ui/react-slot';
import { createContext, use, useId, type ComponentProps } from 'react';
import {
  Controller,
  FormProvider,
  useFormContext,
  useFormState,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/cn';

// shadcn/ui form parts on top of react-hook-form. Usage:
// <Form {...form}><form onSubmit={form.handleSubmit(onSubmit)}>
//   <FormField control={form.control} name="email" render={({ field }) => (
//     <FormItem><FormLabel>Email</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
//   )} />
// </form></Form>

export const Form = FormProvider;

const FieldNameContext = createContext<string | null>(null);
const ItemIdContext = createContext<string | null>(null);

export function FormField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>(props: ControllerProps<TFieldValues, TName>) {
  return (
    <FieldNameContext value={props.name}>
      <Controller {...props} />
    </FieldNameContext>
  );
}

/** Ids and error state of the field around the caller. */
function useFormField() {
  const name = use(FieldNameContext);
  const id = use(ItemIdContext);
  const { getFieldState } = useFormContext();
  const formState = useFormState({ name: name ?? undefined });

  if (!name || !id) throw new Error('Form parts must be used inside <FormField> and <FormItem>');

  return {
    ...getFieldState(name, formState),
    inputId: `${id}-input`,
    descriptionId: `${id}-description`,
    messageId: `${id}-message`,
  };
}

export function FormItem({ className, ...props }: ComponentProps<'div'>) {
  return (
    <ItemIdContext value={useId()}>
      <div className={cn('grid gap-2', className)} {...props} />
    </ItemIdContext>
  );
}

export function FormLabel({ className, ...props }: ComponentProps<typeof Label>) {
  const { error, inputId } = useFormField();
  return (
    <Label htmlFor={inputId} className={cn(error && 'text-destructive', className)} {...props} />
  );
}

export function FormControl(props: ComponentProps<typeof Slot>) {
  const { error, inputId, descriptionId, messageId } = useFormField();
  return (
    <Slot
      id={inputId}
      aria-describedby={error ? `${descriptionId} ${messageId}` : descriptionId}
      aria-invalid={!!error}
      {...props}
    />
  );
}

export function FormDescription({ className, ...props }: ComponentProps<'p'>) {
  const { descriptionId } = useFormField();
  return (
    <p id={descriptionId} className={cn('text-sm text-muted-foreground', className)} {...props} />
  );
}

export function FormMessage({ className, children, ...props }: ComponentProps<'p'>) {
  const { error, messageId } = useFormField();
  const body = error?.message ?? children;
  if (!body) return null;

  return (
    <p id={messageId} className={cn('text-sm text-destructive', className)} {...props}>
      {body}
    </p>
  );
}
