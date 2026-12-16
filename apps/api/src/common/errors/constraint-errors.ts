/** Map SQLSTATE and constraint name to a module code, message and optional field. */
export type ConstraintErrors<Code extends string> = Readonly<
  Record<string, Readonly<Record<string, readonly [Code, string, string?]>>>
>;

/** Leave unknown errors to the shared HTTP error handler. */
export function fromConstraint<Code extends string, E extends Error>(
  err: unknown,
  errors: ConstraintErrors<Code>,
  Exception: new (code: Code, message: string, field?: string, cause?: unknown) => E,
): E | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  if (typeof code !== 'string' || typeof constraint !== 'string') return undefined;
  const group = errors[code];
  if (!group || !Object.hasOwn(group, constraint)) return undefined;
  const [errorCode, message, field] = group[constraint];
  return new Exception(errorCode, message, field, err);
}
