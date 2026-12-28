type ServerTimeSample = { data?: { timestamp: string }; dataUpdatedAt: number };

// dataUpdatedAt is local. Only elapsed time since receipt belongs on the server timeline.
export function serverTime(sample: ServerTimeSample, localNow = Date.now()) {
  const receivedAt = Date.parse(sample.data?.timestamp ?? '');
  if (!Number.isFinite(receivedAt) || !sample.dataUpdatedAt) return localNow;
  return receivedAt + Math.max(0, localNow - sample.dataUpdatedAt);
}

// Schedule one local timer from the same timestamp used to display server time.
export function localDeadline(sample: ServerTimeSample, deadline: number) {
  return sample.dataUpdatedAt + (deadline - serverTime(sample, sample.dataUpdatedAt));
}
