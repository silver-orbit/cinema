import { Check, Copy, ExternalLink } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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

function CopyField({
  label,
  copyLabel,
  value,
}: {
  label: string;
  copyLabel: string;
  value: string;
}) {
  const { t } = useTranslation('booking');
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
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-medium text-foreground">{value}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          aria-label={copyLabel}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(value)
              .then(() => {
                setCopied(true);
                if (timerRef.current !== null) clearTimeout(timerRef.current);
                timerRef.current = setTimeout(() => setCopied(false), 2000);
              })
              .catch(() => toast.error(t('Could not copy.')));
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
  const { t } = useTranslation('booking');
  const [generated, setGenerated] = useState<{ for: string; url: string } | null>(null);
  const expired = remainingMs <= 0;
  // Stale results are ignored by tagging the payload they were generated for.
  const dataUrl = generated?.for === qr.data ? generated.url : null;

  useEffect(() => {
    if (expired) return;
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
  }, [qr.data, expired]);

  if (expired) {
    return (
      <p role="status" className="text-center text-sm font-semibold text-warning">
        {t('This QR has expired')}
      </p>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-white/10 bg-panel/60 p-4">
      {dataUrl === null ? (
        <Skeleton className="size-[240px] rounded-xl" aria-label={t('Generating QR code')} />
      ) : dataUrl === '' ? (
        <div className="flex size-[240px] items-center justify-center rounded-xl border border-white/10 text-center text-xs text-muted-foreground">
          {t('Could not render the QR code. Use the payment page button below.')}
        </div>
      ) : (
        <img
          src={dataUrl}
          alt={t('Payment QR code')}
          width={240}
          height={240}
          className="rounded-xl bg-white p-2"
        />
      )}

      {qr.format === 'vietqr' && (
        <div className="flex w-full flex-col gap-1.5">
          {qr.accountName && (
            <CopyField label={t('Account')} copyLabel={t('Copy account')} value={qr.accountName} />
          )}
          {qr.accountNumber && (
            <CopyField
              label={t('Account number')}
              copyLabel={t('Copy account number')}
              value={qr.accountNumber}
            />
          )}
          {qr.transferNote && (
            <CopyField label={t('Note')} copyLabel={t('Copy note')} value={qr.transferNote} />
          )}
        </div>
      )}
      {qr.format === 'url' && (
        <p className="text-center text-xs text-muted-foreground">
          {t('Scan with your phone to open the payment page')}
        </p>
      )}

      <Button asChild variant="secondary" className="w-full">
        <a href={checkoutUrl}>
          <ExternalLink className="size-4" aria-hidden="true" />
          {t('Open payment page')}
        </a>
      </Button>

      <p className="text-center text-xs leading-5 text-muted-foreground">
        {t('Your booking is confirmed automatically once the payment arrives.')}
      </p>
    </div>
  );
}
