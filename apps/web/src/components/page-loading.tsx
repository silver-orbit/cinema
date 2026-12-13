/** Shown while the first lazy page of a visit is loading. */
export function PageLoading() {
  return (
    <p role="status" className="p-6 text-sm text-subtle-foreground">
      Loading…
    </p>
  );
}
