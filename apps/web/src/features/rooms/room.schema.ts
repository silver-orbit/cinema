import { EXPERIENCES } from '@repo/contracts';
import { z } from 'zod';
import type { Room, UpdateRoomRequest } from '@/api/generated/model';
import { tKey } from '@/i18n';

export const roomFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, tKey('Code is required', 'admin'))
    .max(50, tKey('Use 50 characters or fewer', 'admin')),
  name: z
    .string()
    .trim()
    .min(1, tKey('Name is required', 'admin'))
    .max(200, tKey('Use 200 characters or fewer', 'admin')),
  experiences: z
    .array(z.enum(EXPERIENCES))
    .min(1, tKey('Pick at least one experience', 'admin'))
    .refine((xs) => new Set(xs).size === xs.length, tKey('Experiences must be unique', 'admin')),
  supports3D: z.boolean(),
});

export type RoomFormValues = z.infer<typeof roomFormSchema>;

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** PATCH body: only the fields that differ from the original room. */
export function diffRoom(original: Room, values: RoomFormValues): UpdateRoomRequest {
  const patch: UpdateRoomRequest = {};
  const code = values.code.trim();
  const name = values.name.trim();
  if (code !== original.code) patch.code = code;
  if (name !== original.name) patch.name = name;
  if (!sameSet(values.experiences, original.experiences)) {
    patch.experiences = [...values.experiences];
  }
  if (values.supports3D !== original.supports3D) patch.supports3D = values.supports3D;
  return patch;
}
