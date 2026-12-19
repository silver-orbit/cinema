import { EXPERIENCES } from '@repo/contracts';
import { z } from 'zod';
import type { Room, UpdateRoomRequest } from '@/api/generated/model';

export const roomFormSchema = z.object({
  code: z.string().trim().min(1, 'Code is required').max(50, 'Use 50 characters or fewer'),
  name: z.string().trim().min(1, 'Name is required').max(200, 'Use 200 characters or fewer'),
  experiences: z
    .array(z.enum(EXPERIENCES))
    .min(1, 'Pick at least one experience')
    .refine((xs) => new Set(xs).size === xs.length, 'Experiences must be unique'),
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
