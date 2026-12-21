/** Camera QR scanning on the native BarcodeDetector — no extra dependency. */

export type TicketScanner = {
  /** Requests the camera and starts polling frames. Rejects on camera errors. */
  start: () => Promise<void>;
  /** Stops polling and releases every media track. Safe to call twice. */
  stop: () => void;
};

export class CameraError extends Error {
  constructor(public readonly reason: 'denied' | 'unavailable') {
    super(reason === 'denied' ? 'Camera access was denied' : 'No camera available');
    this.name = 'CameraError';
  }
}

type BarcodeDetectorLike = {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
};

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export function isBarcodeDetectorSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function';
}

const POLL_MS = 150;
/** The same code within this window counts as the same physical ticket. */
const DEDUPE_MS = 3_000;

export function createScanner(
  video: HTMLVideoElement,
  onCode: (rawValue: string) => void,
): TicketScanner {
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = true;
  let lastCode: string | null = null;
  let lastAt = 0;

  const stop = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
  };

  const start = async () => {
    const Detector = window.BarcodeDetector;
    if (!Detector) throw new CameraError('unavailable');
    stopped = false;
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      throw new CameraError(name === 'NotAllowedError' ? 'denied' : 'unavailable');
    }
    // stop() may have run while the permission prompt was pending.
    if (stopped) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = media;
    video.srcObject = media;
    await video.play().catch(() => {});
    if (stopped) {
      stop();
      return;
    }

    const detector = new Detector({ formats: ['qr_code'] });
    timer = setInterval(() => {
      void detector
        .detect(video)
        .then((codes) => {
          if (stopped || !timer) return;
          for (const { rawValue } of codes) {
            const now = Date.now();
            if (!rawValue || (rawValue === lastCode && now - lastAt < DEDUPE_MS)) continue;
            lastCode = rawValue;
            lastAt = now;
            onCode(rawValue);
          }
        })
        .catch(() => {});
    }, POLL_MS);
  };

  return { start, stop };
}
