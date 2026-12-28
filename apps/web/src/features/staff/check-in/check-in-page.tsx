import type { TFunction } from 'i18next';
import { Loader2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { checkInTicket, verifyTicket } from '@/api/generated/endpoints/tickets/tickets';
import { ErrorCode, type VerifyTicketDto } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { staffRequest } from '@/features/staff/request-timeout';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { NoCinemaAssigned, WorkingCinemaSelect } from '@/features/staff/working-cinema';
import { tKey } from '@/i18n';
import { ResultCard, VerifyResult, type ScannedTicket } from './check-in-result';
import {
  CameraError,
  createScanner,
  isBarcodeDetectorSupported,
  type ScannerCallbacks,
} from './scanner';
import { ShowtimeSelect } from './showtime-select';

type Stage =
  | { kind: 'idle' }
  | { kind: 'busy'; label: string }
  | { kind: 'verified'; code: string; verified: VerifyTicketDto }
  | { kind: 'checked_in'; ticket: ScannedTicket; checkedInAt: string }
  | { kind: 'failed'; code: string; title: string; description: string };

const MAX_CODE_LENGTH = 64;
/** A code left in view counts as the same guest until it has been gone for this long. */
const SAME_CODE_MS = 3_000;

/** The ticket changed since it was verified, so verifying again tells staff what happened. */
const STALE_TICKET_CODES = new Set<string>([
  ErrorCode.TICKETALREADY_USED,
  ErrorCode.TICKETCANCELLED,
  ErrorCode.TICKETWRONG_SHOWTIME,
  ErrorCode.TICKETOUTSIDE_CHECK_IN_WINDOW,
  ErrorCode.TICKETNOT_FOUND,
]);

export function CheckInPage() {
  const { t } = useTranslation('staff');
  const { working, cinemaId } = useWorkingCinema();
  if (working.mode === 'missing') return <NoCinemaAssigned />;

  return (
    <div className="grid max-w-2xl gap-4">
      <h1 className="text-lg font-semibold">{t('Ticket check-in')}</h1>
      <WorkingCinemaSelect />
      {cinemaId ? (
        <CheckInGate key={cinemaId} cinemaId={cinemaId} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('Select a working cinema to start checking tickets.')}
        </p>
      )}
    </div>
  );
}

function CheckInGate({ cinemaId }: { cinemaId: string }) {
  const { t } = useTranslation('staff');
  const [mode, setMode] = useState<'camera' | 'manual'>(
    isBarcodeDetectorSupported() ? 'camera' : 'manual',
  );
  const [cameraIssue, setCameraIssue] = useState(
    isBarcodeDetectorSupported() ? '' : tKey('This browser cannot scan QR codes.', 'staff'),
  );
  const [showtimeId, setShowtimeId] = useState<string>();
  const [manualCode, setManualCode] = useState('');
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSeen = useRef({ code: '', at: 0 });

  const verify = async (code: string) => {
    if (code.length > MAX_CODE_LENGTH) {
      const verified = { result: 'not_found', ticket: null, checkedInAt: null } as const;
      setStage({ kind: 'verified', code, verified });
      return;
    }
    setStage({ kind: 'busy', label: tKey('Verifying ticket', 'staff') });
    try {
      const { data } = await verifyTicket({ code, showtimeId }, staffRequest());
      setStage({ kind: 'verified', code, verified: data });
    } catch (error) {
      setStage({ kind: 'failed', code, ...describeFailure(t, error) });
    }
  };

  const checkIn = async (code: string, ticket: ScannedTicket) => {
    setStage({ kind: 'busy', label: tKey('Checking in', 'staff') });
    try {
      const { data } = await checkInTicket(ticket.ticketId, { showtimeId }, staffRequest());
      setStage({ kind: 'checked_in', ticket, checkedInAt: data.checkedInAt });
    } catch (error) {
      if (error instanceof ApiError && STALE_TICKET_CODES.has(error.code)) {
        await verify(code);
        return;
      }
      setStage({ kind: 'failed', code, ...describeFailure(t, error, true) });
    }
  };

  const handleScan = (raw: string) => {
    const code = raw.trim();
    const now = Date.now();
    const stillInView = code === lastSeen.current.code && now - lastSeen.current.at < SAME_CODE_MS;
    if (stillInView) lastSeen.current.at = now;
    if (!code || stillInView || stage.kind !== 'idle') return;
    lastSeen.current = { code, at: now };
    void verify(code);
  };

  const scanNext = () => {
    setManualCode('');
    setStage({ kind: 'idle' });
    inputRef.current?.focus();
  };

  return (
    <>
      <ShowtimeSelect cinemaId={cinemaId} value={showtimeId} onChange={setShowtimeId} />
      <Tabs
        value={mode}
        onValueChange={(value) => {
          setCameraIssue('');
          setMode(value as typeof mode);
        }}
      >
        <TabsList>
          <TabsTrigger value="camera" disabled={!isBarcodeDetectorSupported()}>
            {t('Camera')}
          </TabsTrigger>
          <TabsTrigger value="manual">{t('Manual entry')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {cameraIssue && (
        <p role="status" className="text-sm text-warning">
          {t(cameraIssue)} {t('Enter the code manually.')}
        </p>
      )}

      {mode === 'camera' ? (
        <CameraPreview
          onCode={handleScan}
          onUnavailable={(issue) => {
            setCameraIssue(issue);
            setMode('manual');
          }}
        />
      ) : (
        <form
          className="flex max-w-md items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void verify(manualCode.trim());
          }}
        >
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="ticket-code">{t('Ticket code')}</Label>
            <Input
              ref={inputRef}
              id="ticket-code"
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              placeholder={t('e.g. K7M2 P9XQ 4TBC DEFG')}
              autoComplete="off"
            />
          </div>
          <Button type="submit" disabled={!manualCode.trim() || stage.kind === 'busy'}>
            {t('Verify')}
          </Button>
        </form>
      )}

      <div aria-live="polite">
        {stage.kind === 'busy' && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            {t(stage.label)}…
          </p>
        )}
        {stage.kind === 'verified' && (
          <VerifyResult
            verified={stage.verified}
            onCheckIn={() => {
              if (stage.verified.ticket) void checkIn(stage.code, stage.verified.ticket);
            }}
            onNext={scanNext}
          />
        )}
        {stage.kind === 'checked_in' && (
          <ResultCard
            tone="good"
            title={t('Checked in')}
            ticket={stage.ticket}
            checkedInAt={stage.checkedInAt}
          >
            <Button onClick={scanNext}>{t('Scan next ticket')}</Button>
          </ResultCard>
        )}
        {stage.kind === 'failed' && (
          <ResultCard tone="warn" title={stage.title} description={stage.description}>
            <Button onClick={() => void verify(stage.code)}>{t('Check again')}</Button>
            <Button variant="outline" onClick={scanNext}>
              {t('Scan next ticket')}
            </Button>
          </ResultCard>
        )}
      </div>
    </>
  );
}

type CameraPreviewProps = {
  onCode: ScannerCallbacks['onCode'];
  onUnavailable: (issue: string) => void;
};

function CameraPreview({ onCode, onUnavailable }: CameraPreviewProps) {
  const { t } = useTranslation('staff');
  const videoRef = useRef<HTMLVideoElement>(null);
  // The camera stays open between tickets, so it must always call the latest handlers.
  const handlers = useRef({ onCode, onUnavailable });
  useEffect(() => {
    handlers.current = { onCode, onUnavailable };
  });

  useEffect(() => {
    let active = true;
    const fail = (issue: string) => {
      if (active) handlers.current.onUnavailable(issue);
    };
    const scanner = createScanner(videoRef.current!, {
      onCode: (raw) => handlers.current.onCode(raw),
      onBroken: () =>
        fail(tKey('The camera is on but this browser cannot read QR codes.', 'staff')),
    });
    scanner.start().catch((error: unknown) => {
      const denied = error instanceof CameraError && error.reason === 'denied';
      fail(
        denied
          ? tKey('Camera access was denied.', 'staff')
          : tKey('No camera is available.', 'staff'),
      );
    });
    return () => {
      active = false;
      scanner.stop();
    };
  }, []);

  return (
    <div className="grid gap-2">
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label={t('Ticket camera preview')}
        className="aspect-video w-full max-w-md rounded-xl border border-border bg-black object-cover"
      />
      <p className="text-sm text-muted-foreground">
        {t('Point the camera at the ticket QR code.')}
      </p>
    </div>
  );
}

function describeFailure(t: TFunction<'staff'>, error: unknown, checkingIn = false) {
  if (error instanceof ApiError && error.status > 0)
    return { title: t('Could not check this ticket'), description: getErrorMessage(error) };
  return {
    title: t('No response from server'),
    description: checkingIn
      ? t('The guest may already be checked in. Check the ticket again before letting them in.')
      : t('Check the connection, then check the ticket again.'),
  };
}
