export type TicketScanner = {
  /** Asks for the camera and starts reading frames. Rejects with a `CameraError`. */
  start: () => Promise<void>;
  /** Releases the camera. Safe to call twice, or while `start` is still pending. */
  stop: () => void;
};

export type ScannerCallbacks = {
  /** Runs for every frame that shows a code, so the same code repeats while it stays in view. */
  onCode: (rawValue: string) => void;
  /** Runs once when the camera works but the browser keeps failing to read frames. */
  onBroken: () => void;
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
    BarcodeDetector?: {
      new (options?: { formats?: string[] }): BarcodeDetectorLike;
      getSupportedFormats: () => Promise<string[]>;
    };
  }
}

export function isBarcodeDetectorSupported(): boolean {
  return typeof window.BarcodeDetector === 'function';
}

const POLL_MS = 150;
const MAX_FAILED_FRAMES = 20;
const QR_FORMAT = 'qr_code';

export function createScanner(
  video: HTMLVideoElement,
  { onCode, onBroken }: ScannerCallbacks,
): TicketScanner {
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = true;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    video.srcObject = null;
  };

  const start = async () => {
    stopped = false;
    const Detector = window.BarcodeDetector;
    // Some browsers ship the API without any QR support behind it.
    const formats = await Detector?.getSupportedFormats().catch((): string[] => []);
    if (!Detector || !formats?.includes(QR_FORMAT)) throw new CameraError('unavailable');

    const media = await openCamera();
    // stop() may have run while the permission prompt was open.
    if (stopped) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = media;
    video.srcObject = media;
    await video.play().catch(() => {});

    const detector = new Detector({ formats: [QR_FORMAT] });
    let failedFrames = 0;
    const readFrame = async () => {
      try {
        const [code] = await detector.detect(video);
        failedFrames = 0;
        if (!stopped && code?.rawValue) onCode(code.rawValue);
      } catch {
        failedFrames += 1;
      }
      if (stopped) return;
      if (failedFrames >= MAX_FAILED_FRAMES) onBroken();
      else timer = setTimeout(readFrame, POLL_MS);
    };
    if (!stopped) await readFrame();
  };

  return { start, stop };
}

async function openCamera() {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  } catch (error) {
    const denied = error instanceof DOMException && error.name === 'NotAllowedError';
    throw new CameraError(denied ? 'denied' : 'unavailable');
  }
}
