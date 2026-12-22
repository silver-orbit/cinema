import { Check, Copy, ExternalLink } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { OrderPaymentResponseDataQr } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

type PaymentQrPanelProps = {
  qr: NonNullable<OrderPaymentResponseDataQr>;
  checkoutUrl: string;
  /** Milliseconds until the link's effective expiry; at or below 0 the QR is treated as expired. */
  remainingMs: number;
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-medium text-foreground">{value}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(value)
              .then(() => {
                setCopied(true);
                if (timerRef.current !== null) clearTimeout(timerRef.current);
                timerRef.current = setTimeout(() => setCopied(false), 2000);
              })
              .catch(() => toast.error('Could not copy.'));
          }}
        >
          {copied ? (
            <Check className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
        </Button>
      </span>
    </div>
  );
}

export function PaymentQrPanel({ qr, checkoutUrl, remainingMs }: PaymentQrPanelProps) {
  const [generated, setGenerated] = useState<{ for: string; url: string } | null>(null);
  const expired = remainingMs <= 0;
  // Stale results are ignored by tagging the payload they were generated for.
  const dataUrl = generated?.for === qr.data ? generated.url : null;

  useEffect(() => {
    let active = true;
    const payload = qr.data;
    void QRCode.toDataURL(payload, { margin: 1, width: 240 })
      .then((url) => {
        if (active) setGenerated({ for: payload, url });
      })
      .catch(() => {
        if (active) setGenerated({ for: payload, url: '' });
      });
    return () => {
      active = false;
    };
  }, [qr.data]);

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-white/10 bg-panel/60 p-4">
      {dataUrl === null ? (
        <Skeleton className="size-[240px] rounded-xl" aria-label="Generating QR code" />
      ) : dataUrl === '' ? (
        <div className="flex size-[240px] items-center justify-center rounded-xl border border-white/10 text-center text-xs text-muted-foreground">
          Could not render the QR code. Use the payment page button below.
        </div>
      ) : (
        <img
          src={dataUrl}
          alt="Payment QR code"
          width={240}
          height={240}
          className={`rounded-xl bg-white p-2 ${expired ? 'opacity-30 grayscale' : ''}`}
        />
      )}

      <div aria-live="polite" className="w-full">
        {expired && (
          <p className="text-center text-sm font-semibold text-warning">This QR has expired</p>
        )}
      </div>

      {qr.format === 'vietqr' && !expired && (
        <div className="flex w-full flex-col gap-1.5">
          {qr.accountName && <CopyField label="Account" value={qr.accountName} />}
          {qr.accountNumber && <CopyField label="Account number" value={qr.accountNumber} />}
          {qr.transferNote && <CopyField label="Note" value={qr.transferNote} />}
        </div>
      )}
      {qr.format === 'url' && !expired && (
        <p className="text-center text-xs text-muted-foreground">
          Scan with your phone to open the payment page
        </p>
      )}

      <Button asChild variant="secondary" className="w-full">
        <a href={checkoutUrl}>
          <ExternalLink className="size-4" aria-hidden="true" />
          Open payment page
        </a>
      </Button>

      <p className="text-center text-xs leading-5 text-muted-foreground">
        Your booking is confirmed automatically once the payment arrives.
      </p>
    </div>
  );
}
