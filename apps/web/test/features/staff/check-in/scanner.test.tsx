import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScanner } from '@/features/staff/check-in/scanner';

const detect = vi.fn<() => Promise<{ rawValue: string }[]>>();
const getSupportedFormats = vi.fn<() => Promise<string[]>>();
const getUserMedia = vi.fn<() => Promise<MediaStream>>();
const track = { stop: vi.fn() };
const stream = { getTracks: () => [track] } as unknown as MediaStream;
const callbacks = { onCode: vi.fn(), onBroken: vi.fn() };
const video = () =>
  ({ srcObject: null, play: vi.fn(async () => {}) }) as unknown as HTMLVideoElement;

beforeEach(() => {
  vi.useFakeTimers();
  detect.mockResolvedValue([{ rawValue: 'CODE1' }]);
  getSupportedFormats.mockResolvedValue(['qr_code']);
  getUserMedia.mockResolvedValue(stream);
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      static getSupportedFormats = getSupportedFormats;
      detect = detect;
    },
  );
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('createScanner', () => {
  it('reports codes until it is stopped, then releases the camera', async () => {
    const scanner = createScanner(video(), callbacks);
    await scanner.start();
    await vi.advanceTimersByTimeAsync(150);
    expect(callbacks.onCode.mock.calls).toEqual([['CODE1'], ['CODE1']]);

    scanner.stop();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(callbacks.onCode).toHaveBeenCalledTimes(2);
    expect(track.stop).toHaveBeenCalledTimes(1);
  });

  it('releases a camera that is granted after stop()', async () => {
    let grant!: (media: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    const scanner = createScanner(video(), callbacks);
    const started = scanner.start();
    await vi.advanceTimersByTimeAsync(0);
    scanner.stop();
    grant(stream);
    await started;
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(detect).not.toHaveBeenCalled();
  });

  it('ignores a frame that finishes after stop()', async () => {
    let finish!: (codes: { rawValue: string }[]) => void;
    detect.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const scanner = createScanner(video(), callbacks);
    const started = scanner.start();
    await vi.advanceTimersByTimeAsync(0);
    scanner.stop();
    finish([{ rawValue: 'CODE1' }]);
    await started;
    expect(callbacks.onCode).not.toHaveBeenCalled();
  });

  it.each([
    ['denied', () => getUserMedia.mockRejectedValue(new DOMException('', 'NotAllowedError'))],
    ['unavailable', () => getUserMedia.mockRejectedValue(new DOMException('', 'NotFoundError'))],
    ['unavailable', () => getSupportedFormats.mockResolvedValue([])],
  ])('rejects as %s when the camera or QR support is missing', async (reason, arrange) => {
    arrange();
    await expect(createScanner(video(), callbacks).start()).rejects.toMatchObject({ reason });
  });

  it('gives up after frames keep failing, but forgives a short glitch', async () => {
    detect.mockRejectedValueOnce(new Error('not ready'));
    const scanner = createScanner(video(), callbacks);
    await scanner.start();
    await vi.advanceTimersByTimeAsync(150);
    expect(callbacks.onCode).toHaveBeenCalledTimes(1);

    detect.mockRejectedValue(new Error('no service'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(callbacks.onBroken).toHaveBeenCalledTimes(1);
  });
});
