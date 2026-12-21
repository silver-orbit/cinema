import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScanner } from '@/features/staff/check-in/scanner';

function fakeTrack() {
  return { stop: vi.fn(), kind: 'video', readyState: 'live' } as unknown as MediaStreamTrack;
}

function fakeStream(tracks: MediaStreamTrack[]) {
  return { getTracks: () => tracks } as unknown as MediaStream;
}

function fakeVideo() {
  return {
    srcObject: null,
    play: vi.fn(async () => {}),
  } as unknown as HTMLVideoElement;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function stubDetector(results: { rawValue: string }[][]) {
  const detect = vi.fn();
  let call = 0;
  detect.mockImplementation(() => Promise.resolve(results[Math.min(call++, results.length - 1)]));
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      constructor() {}
      detect = detect;
    },
  );
  return detect;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('createScanner', () => {
  it('releases tracks granted after stop() during a pending getUserMedia', async () => {
    vi.useFakeTimers();
    const track = fakeTrack();
    const gum = deferred<MediaStream>();
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn(() => gum.promise) },
    });
    stubDetector([]);

    const video = fakeVideo();
    const onCode = vi.fn();
    const scanner = createScanner(video, onCode);

    const started = scanner.start();
    scanner.stop();
    gum.resolve(fakeStream([track]));
    await started;

    expect(track.stop).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(onCode).not.toHaveBeenCalled();
  });

  it('ignores detect() results that resolve after stop()', async () => {
    vi.useFakeTimers();
    const detectPromise = deferred<{ rawValue: string }[]>();
    const detect = vi.fn(() => detectPromise.promise);
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        constructor() {}
        detect = detect;
      },
    );
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(async () => fakeStream([fakeTrack()])),
      },
    });

    const video = fakeVideo();
    const onCode = vi.fn();
    const scanner = createScanner(video, onCode);
    await scanner.start();

    await vi.advanceTimersByTimeAsync(200);
    expect(detect).toHaveBeenCalled();
    scanner.stop();
    detectPromise.resolve([{ rawValue: 'CODE1' }]);
    await vi.advanceTimersByTimeAsync(10);

    expect(onCode).not.toHaveBeenCalled();
  });

  it('dedupes the same code within 3s and accepts it again afterwards', async () => {
    vi.useFakeTimers();
    stubDetector([[{ rawValue: 'CODE1' }]]);
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(async () => fakeStream([fakeTrack()])),
      },
    });

    const video = fakeVideo();
    const onCode = vi.fn();
    const scanner = createScanner(video, onCode);
    await scanner.start();

    await vi.advanceTimersByTimeAsync(200); // first poll
    await vi.advanceTimersByTimeAsync(400); // same code within 3s
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(onCode).toHaveBeenLastCalledWith('CODE1');

    await vi.advanceTimersByTimeAsync(3200); // past the dedupe window
    expect(onCode).toHaveBeenCalledTimes(2);
    scanner.stop();
  });
});
