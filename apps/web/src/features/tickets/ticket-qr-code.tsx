import type { TicketStatus } from '@repo/contracts';
import { BanIcon, CheckCircle2Icon, QrCodeIcon } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';
import { getTicketStatusMeta } from './ticket-format';

type TicketQrCodeProps = {
  payload: string | null;
  seatLabel: string;
  status: TicketStatus;
};

export function TicketQrCode({ payload, seatLabel, status }: TicketQrCodeProps) {
  const { t } = useTranslation('account');
  const [generated, setGenerated] = useState<{ forPayload: string; dataUrl: string } | null>(null);
  const canRenderQr = status === 'issued' && payload !== null && payload.length > 0;
  // Tag generated data URL with the exact payload so stale QRs never flash across seats/orders.
  const dataUrl = canRenderQr && generated?.forPayload === payload ? generated.dataUrl : null;

  useEffect(() => {
    if (!canRenderQr || !payload) {
      return;
    }

    let active = true;
    const currentPayload = payload;
    void QRCode.toDataURL(currentPayload, {
      margin: 2,
      width: 220,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setGenerated({ forPayload: currentPayload, dataUrl: url });
      })
      .catch(() => {
        if (active) setGenerated({ forPayload: currentPayload, dataUrl: '' });
      });

    return () => {
      active = false;
    };
  }, [canRenderQr, payload]);

  if (!canRenderQr) {
    const meta = getTicketStatusMeta(status);
    const Icon =
      status === 'checked_in' ? CheckCircle2Icon : status === 'cancelled' ? BanIcon : QrCodeIcon;

    return (
      <div className="flex size-[220px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-white/15 bg-panel/70 p-5 text-center">
        <Icon className="size-8 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-semibold text-foreground">
          {/* i18n-dynamic */}
          {t(meta.unavailableTitle)}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {/* i18n-dynamic */}
          {t(meta.unavailableDescription)}
        </p>
      </div>
    );
  }

  if (dataUrl === null) {
    return (
      <Skeleton
        className="size-[220px] rounded-xl"
        aria-label={t('Generating QR code for seat {{seat}}', { seat: seatLabel })}
      />
    );
  }

  if (dataUrl === '') {
    return (
      <div
        role="alert"
        className="flex size-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-warning/35 bg-warning/10 p-5 text-center"
      >
        <QrCodeIcon className="size-7 text-warning" aria-hidden="true" />
        <p className="text-sm font-semibold text-warning">{t('QR image unavailable')}</p>
        <p className="text-xs leading-relaxed text-soft-foreground">
          {t('Show the manual 16-character ticket code below at cinema check-in.')}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white p-3 shadow-md">
      <img
        src={dataUrl}
        alt={t('Entry QR code for seat {{seat}}', { seat: seatLabel })}
        width={220}
        height={220}
        className="block size-[220px]"
      />
    </div>
  );
}
