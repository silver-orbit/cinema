import { useEffect, useRef, useState } from 'react';
import { RotateCwIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAllShowtimes } from '@/features/pricing/pricing.queries';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { NoCinemaAssigned, WorkingCinemaSelect } from '@/features/staff/working-cinema';
import { cn } from '@/lib/cn';
import { formatDateTime, formatTime } from '@/lib/format';
import {
  checkInTicket,
  normalizeTicketCode,
  parseScannedPayload,
  verifyTicket,
  type CheckInResult,
  type TicketSummary,
  type VerifyResult,
} from './check-in.api';
import {
  CameraError,
  createScanner,
  isBarcodeDetectorSupported,
  type TicketScanner,
} from './scanner';

export type CheckInPageProps = {
  /** Injectable for tests; defaults to the native BarcodeDetector scanner. */
  createTicketScanner?: (video: HTMLVideoElement, onCode: (raw: string) => void) => TicketScanner;
  cameraSupported?: () => boolean;
  verifyTicketFn?: typeof verifyTicket;
  checkInTicketFn?: typeof checkInTicket;
};

type Stage =
  | { kind: 'idle' }
  | { kind: 'busy'; action: 'verify' | 'check-in' }
  | { kind: 'verified'; result: VerifyResult }
  | { kind: 'checked_in'; ticket: TicketSummary; checkedInAt: string }
  | { kind: 'failed'; action: 'verify' | 'check-in' };

const ANY_SHOWTIME = '__any__';

const PANEL_STYLES = {
  good: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  warn: 'border-warning/30 bg-warning/10 text-warning',
  bad: 'border-error/30 bg-destructive/10 text-error',
} as const;

export function CheckInPage({
  createTicketScanner = createScanner,
  cameraSupported = isBarcodeDetectorSupported,
  verifyTicketFn = verifyTicket,
  checkInTicketFn = checkInTicket,
}: CheckInPageProps = {}) {
  const { working, cinemaId } = useWorkingCinema();
  const today = businessToday();
  const showtimesQuery = useAllShowtimes(
    { from: today, to: today, cinemaId: cinemaId ?? undefined },
    !!cinemaId,
  );
  const todayShowtimes = (showtimesQuery.data ?? []).filter((s) => s.status === 'published');

  const [mode, setMode] = useState<'camera' | 'manual'>(() =>
    cameraSupported() ? 'camera' : 'manual',
  );
  const [cameraMessage, setCameraMessage] = useState<string | null>(() =>
    cameraSupported()
      ? null
      : 'Camera scanning is not supported in this browser. Enter the code manually.',
  );
  const [showtimeId, setShowtimeId] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const inFlightRef = useRef(false);
  // Scanner callbacks read these refs so a mid-scan change is picked up.
  const cinemaIdRef = useRef(cinemaId);
  const showtimeIdRef = useRef(showtimeId);
  useEffect(() => {
    cinemaIdRef.current = cinemaId;
    showtimeIdRef.current = showtimeId;
  });
  const lastCodeRef = useRef<string>('');
  const pendingTicketRef = useRef<TicketSummary | null>(null);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  const handleCodeRef = useRef((raw: string) => {
    void raw;
  });

  // Scanner lifecycle: active only in camera mode while the gate is idle.
  useEffect(() => {
    if (mode !== 'camera' || !videoRef.current) return;
    if (stage.kind !== 'idle') return;
    const video = videoRef.current;
    const scanner = createTicketScanner(video, (raw) => handleCodeRef.current(raw));
    let cancelled = false;
    scanner.start().catch((error) => {
      if (cancelled) return;
      const denied = error instanceof CameraError && error.reason === 'denied';
      setCameraMessage(
        denied
          ? 'Camera access was denied. Enter the code manually.'
          : 'No camera is available. Enter the code manually.',
      );
      setMode('manual');
    });
    return () => {
      cancelled = true;
      scanner.stop();
    };
  }, [mode, stage.kind, createTicketScanner]);

  const verify = async (code: string) => {
    const activeCinemaId = cinemaIdRef.current;
    if (!activeCinemaId || inFlightRef.current) return;
    inFlightRef.current = true;
    lastCodeRef.current = code;
    setStage({ kind: 'busy', action: 'verify' });
    try {
      const result = await verifyTicketFn({
        code,
        cinemaId: activeCinemaId,
        showtimeId: showtimeIdRef.current || undefined,
      });
      if (result.status === 'valid') {
        pendingTicketRef.current = result.ticket;
        idempotencyKeyRef.current = crypto.randomUUID();
      } else {
        pendingTicketRef.current = null;
      }
      setStage({ kind: 'verified', result });
    } catch {
      setStage({ kind: 'failed', action: 'verify' });
    } finally {
      inFlightRef.current = false;
    }
  };

  const checkIn = async () => {
    const ticket = pendingTicketRef.current;
    if (!ticket || inFlightRef.current) return;
    inFlightRef.current = true;
    setStage({ kind: 'busy', action: 'check-in' });
    try {
      const result: CheckInResult = await checkInTicketFn({
        ticketId: ticket.ticketId,
        idempotencyKey: idempotencyKeyRef.current,
      });
      if (result.status === 'checked_in') {
        setStage({ kind: 'checked_in', ticket, checkedInAt: result.checkedInAt });
        setManualInput('');
      } else {
        setStage({
          kind: 'verified',
          result: { status: 'already_used', ticket, checkedInAt: result.checkedInAt },
        });
      }
    } catch {
      setStage({ kind: 'failed', action: 'check-in' });
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleCode = (raw: string) => {
    const code = parseScannedPayload(raw);
    if (!code || inFlightRef.current) return;
    void verify(code);
  };
  useEffect(() => {
    handleCodeRef.current = handleCode;
  });

  const retry = () => {
    if (stage.kind !== 'failed') return;
    if (stage.action === 'verify') void verify(lastCodeRef.current);
    else void checkIn();
  };

  const scanNext = () => {
    pendingTicketRef.current = null;
    lastCodeRef.current = '';
    setManualInput('');
    setStage({ kind: 'idle' });
  };

  if (working.mode === 'missing') return <NoCinemaAssigned />;

  const resultPanel = (
    <ResultPanel stage={stage} checkIn={checkIn} retry={retry} scanNext={scanNext} />
  );

  return (
    <div className="grid max-w-2xl gap-4">
      <h1 className="text-lg font-semibold">Ticket check-in</h1>
      <div className="flex flex-wrap items-end gap-3">
        <WorkingCinemaSelect />
        <div className="grid gap-1.5">
          <Label htmlFor="checkin-showtime">Showtime</Label>
          <Select
            value={showtimeId || ANY_SHOWTIME}
            onValueChange={(v) => setShowtimeId(v === ANY_SHOWTIME ? '' : v)}
            disabled={showtimesQuery.isLoading}
          >
            <SelectTrigger id="checkin-showtime" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_SHOWTIME}>Any showtime today</SelectItem>
              {todayShowtimes.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {formatTime(s.startAt)} — {s.movie.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {working.mode === 'select' && !cinemaId ? (
        <p className="text-sm text-muted-foreground">
          Select a working cinema to start checking tickets.
        </p>
      ) : (
        <>
          <Tabs value={mode} onValueChange={(v) => setMode(v as 'camera' | 'manual')}>
            <TabsList>
              <TabsTrigger value="camera" disabled={!cameraSupported()}>
                Camera
              </TabsTrigger>
              <TabsTrigger value="manual">Manual entry</TabsTrigger>
            </TabsList>
          </Tabs>

          {cameraMessage && <p className="text-sm text-muted-foreground">{cameraMessage}</p>}

          {mode === 'camera' ? (
            <div className="grid gap-2">
              <video
                ref={videoRef}
                muted
                playsInline
                aria-label="Ticket camera preview"
                className="aspect-video w-full max-w-md rounded-xl border border-border bg-black object-cover"
              />
              <p className="text-sm text-muted-foreground">
                Point the camera at the ticket QR code.
              </p>
            </div>
          ) : (
            <form
              className="flex max-w-md items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const code = normalizeTicketCode(manualInput);
                if (code) handleCode(code);
              }}
            >
              <div className="grid flex-1 gap-1.5">
                <Label htmlFor="ticket-code">Ticket code</Label>
                <Input
                  id="ticket-code"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="e.g. CTS-VALID-0001"
                  autoComplete="off"
                  aria-label="Ticket code"
                />
              </div>
              <Button type="submit" disabled={!manualInput.trim() || stage.kind === 'busy'}>
                Verify
              </Button>
            </form>
          )}

          <div aria-live="polite">
            {stage.kind === 'busy' && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <RotateCwIcon className="size-4 animate-spin" />
                {stage.action === 'verify' ? 'Verifying ticket…' : 'Checking in…'}
              </p>
            )}
            {resultPanel}
          </div>
        </>
      )}
    </div>
  );
}

function TicketDetails({ ticket }: { ticket: TicketSummary }) {
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Ticket</dt>
      <dd>•••• {ticket.ticketCodeSuffix}</dd>
      <dt className="text-muted-foreground">Guest</dt>
      <dd>{ticket.guestName}</dd>
      <dt className="text-muted-foreground">Movie</dt>
      <dd>{ticket.movieTitle}</dd>
      <dt className="text-muted-foreground">Showtime</dt>
      <dd>{formatDateTime(ticket.showtimeStartAt)}</dd>
      <dt className="text-muted-foreground">Room / seat</dt>
      <dd>
        {ticket.roomName} · {ticket.seatLabel} ({ticket.seatType})
      </dd>
    </dl>
  );
}

function ResultPanel({
  stage,
  checkIn,
  retry,
  scanNext,
}: {
  stage: Stage;
  checkIn: () => void;
  retry: () => void;
  scanNext: () => void;
}) {
  const actions = { checkIn, retry, scanNext };
  if (stage.kind === 'failed') {
    return (
      <Alert variant="warning">
        <AlertTitle>No response from server</AlertTitle>
        <AlertDescription>
          The request timed out or the connection dropped. Nothing was marked.
        </AlertDescription>
        <Button variant="outline" size="sm" className="mt-2 w-fit" onClick={actions.retry}>
          Check again
        </Button>
      </Alert>
    );
  }
  if (stage.kind === 'checked_in') {
    return (
      <div className={cn('rounded-xl border px-4 py-3', PANEL_STYLES.good)}>
        <h2 className="text-sm font-semibold">Checked in</h2>
        <p className="mt-1 text-sm">
          {stage.ticket.guestName} · seat {stage.ticket.seatLabel} ·{' '}
          {formatDateTime(stage.checkedInAt)}
        </p>
        <Button size="sm" className="mt-3" onClick={actions.scanNext}>
          Scan next ticket
        </Button>
      </div>
    );
  }
  if (stage.kind !== 'verified') return null;

  const { result } = stage;
  switch (result.status) {
    case 'valid':
      return (
        <div className={cn('rounded-xl border px-4 py-3', PANEL_STYLES.good)}>
          <h2 className="text-sm font-semibold">Valid ticket</h2>
          <TicketDetails ticket={result.ticket} />
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={actions.checkIn}>
              Check in
            </Button>
            <Button size="sm" variant="outline" onClick={actions.scanNext}>
              Scan next ticket
            </Button>
          </div>
        </div>
      );
    case 'already_used':
      return (
        <Alert variant="warning">
          <AlertTitle>Already checked in</AlertTitle>
          <AlertDescription>
            This ticket was checked in at {formatDateTime(result.checkedInAt)}.
          </AlertDescription>
          <TicketDetails ticket={result.ticket} />
          <Button size="sm" variant="outline" className="mt-3 w-fit" onClick={actions.scanNext}>
            Scan next ticket
          </Button>
        </Alert>
      );
    case 'cancelled':
      return (
        <Alert variant="error">
          <AlertTitle>Ticket cancelled</AlertTitle>
          <AlertDescription>This ticket was cancelled and cannot be used.</AlertDescription>
          <TicketDetails ticket={result.ticket} />
          <Button size="sm" variant="outline" className="mt-3 w-fit" onClick={actions.scanNext}>
            Scan next ticket
          </Button>
        </Alert>
      );
    case 'wrong_cinema':
      return (
        <Alert variant="error">
          <AlertTitle>Wrong cinema</AlertTitle>
          <AlertDescription>
            This ticket belongs to a different cinema. Do not admit the guest.
          </AlertDescription>
          <Button size="sm" variant="outline" className="mt-3 w-fit" onClick={actions.scanNext}>
            Scan next ticket
          </Button>
        </Alert>
      );
    case 'wrong_showtime':
      return (
        <Alert variant="warning">
          <AlertTitle>Wrong showtime</AlertTitle>
          <AlertDescription>
            This ticket is for {result.ticket.movieTitle} at{' '}
            {formatDateTime(result.ticket.showtimeStartAt)} ({result.ticket.roomName}).
          </AlertDescription>
          <Button size="sm" variant="outline" className="mt-3 w-fit" onClick={actions.scanNext}>
            Scan next ticket
          </Button>
        </Alert>
      );
    case 'invalid':
      return (
        <Alert variant="error">
          <AlertTitle>Invalid code</AlertTitle>
          <AlertDescription>
            No ticket matches this code. Check the code and try again.
          </AlertDescription>
          <Button size="sm" variant="outline" className="mt-3 w-fit" onClick={actions.scanNext}>
            Scan next ticket
          </Button>
        </Alert>
      );
  }
}
