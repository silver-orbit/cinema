import { MovieException, type MovieErrorCode } from '../movies.errors';

/** `{ sqlstate: { constraint: [code, message, field?] } }`, names from the catalog migration. */
export type ConstraintErrors = Readonly<
  Record<string, Readonly<Record<string, readonly [MovieErrorCode, string, string?]>>>
>;

/** The error a client can act on for a known constraint violation, otherwise undefined. */
export function fromConstraint(err: unknown, errors: ConstraintErrors): MovieException | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  if (typeof code !== 'string' || typeof constraint !== 'string') return undefined;
  const match = errors[code]?.[constraint];
  if (!match) return undefined;
  const [errorCode, message, field] = match;
  return new MovieException(errorCode, message, field, err);
}
