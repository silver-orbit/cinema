const STAFF_REQUEST_TIMEOUT_MS = 8_000;

/** Gives up on a hung server, so a queue of guests is not stuck behind one request. */
export const staffRequest = () => ({ signal: AbortSignal.timeout(STAFF_REQUEST_TIMEOUT_MS) });
