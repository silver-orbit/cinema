import type {
  BookingTicketEmail,
  EmailTemplate,
  EmailTemplateDataMap,
  LatePaymentReason,
  OtpEmailData,
  OtpEmailTemplate,
  RefundAccountNeededEmail,
  RefundCompletedEmail,
  RefundRequestedEmail,
} from '@repo/backend';
import type { MailAttachment } from '@/mail';
import { renderQrPng } from './qr-code';

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
  attachments?: MailAttachment[];
};

type TemplateCopy = {
  subject: string;
  heading: string;
  intro: string;
  ignoreNote: string;
};

const TEMPLATE_COPY: Record<OtpEmailTemplate | 'booking-lookup-otp', TemplateCopy> = {
  'booking-lookup-otp': {
    subject: 'Your Cinema booking lookup code',
    heading: 'Find your tickets',
    intro: 'Enter this code to view your guest bookings.',
    ignoreNote: 'If you did not request this code, you can ignore this email.',
  },
  'email-verification': {
    subject: 'Verify your Cinema email address',
    heading: 'Verify your email address',
    intro:
      'Use the verification code below to confirm your email address and activate your Cinema account.',
    ignoreNote: 'If you did not create a Cinema account, you can safely ignore this email.',
  },
  'password-reset': {
    subject: 'Reset your Cinema password',
    heading: 'Reset your password',
    intro: 'Use the verification code below to reset the password for your Cinema account.',
    ignoreNote:
      'If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.',
  },
  'email-change': {
    subject: 'Confirm your new Cinema email address',
    heading: 'Confirm your new email address',
    intro:
      'Use the verification code below to confirm changing your Cinema account to this email address.',
    ignoreNote: 'If you did not request an email change, please secure your account immediately.',
  },
};

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const VIETNAM_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const VND_NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Formats an integer VND amount using dot separators (e.g. `184.000 VND`). */
export function formatVnd(amount: number): string {
  return `${VND_NUMBER_FORMATTER.format(amount)} VND`;
}

/** Formats an ISO timestamp in Vietnam time (`Asia/Ho_Chi_Minh`, `HH:mm, DD/MM/YYYY (GMT+7)`). */
export function formatVietnamDateTime(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  const parts = VIETNAM_DATE_TIME_FORMATTER.formatToParts(parsed);
  const lookup = new Map(parts.map((part) => [part.type, part.value]));
  const hour = lookup.get('hour') ?? '00';
  const minute = lookup.get('minute') ?? '00';
  const day = lookup.get('day') ?? '01';
  const month = lookup.get('month') ?? '01';
  const year = lookup.get('year') ?? '1970';
  return `${hour}:${minute}, ${day}/${month}/${year} (GMT+7)`;
}

export function renderEmailTemplate<T extends EmailTemplate>(
  template: T,
  data: EmailTemplateDataMap[T],
  recipient?: string,
): RenderedEmail {
  if (template === 'booking-ticket') {
    return renderBookingTicketEmail(data as BookingTicketEmail, recipient);
  }
  if (template === 'refund-requested') {
    return renderRefundRequestedEmail(data as RefundRequestedEmail, recipient);
  }
  if (template === 'refund-completed') {
    return renderRefundCompletedEmail(data as RefundCompletedEmail, recipient);
  }
  if (template === 'refund-account-needed') {
    return renderRefundAccountNeededEmail(data as RefundAccountNeededEmail, recipient);
  }
  if (template === 'booking-lookup-otp')
    return renderOtpEmail(
      template,
      { ...(data as EmailTemplateDataMap['booking-lookup-otp']), fullName: 'Guest' },
      recipient,
    );
  return renderOtpEmail(template as OtpEmailTemplate, data as OtpEmailData, recipient);
}

function renderOtpEmail(
  template: OtpEmailTemplate | 'booking-lookup-otp',
  data: OtpEmailData,
  recipient?: string,
): RenderedEmail {
  const copy = TEMPLATE_COPY[template];
  const expiresLabel = formatMinutes(data.expiresInMinutes);

  const textLines = [
    'Cinema',
    '',
    copy.heading,
    '',
    `Hi ${data.fullName},`,
    '',
    copy.intro,
    '',
    `Verification code: ${data.code}`,
    `This code expires in ${expiresLabel}. Do not share it with anyone.`,
    '',
    copy.ignoreNote,
    ...(recipient ? ['', `Sent to ${recipient}`] : []),
  ];

  const html = renderOtpHtmlLayout({
    heading: copy.heading,
    fullName: data.fullName,
    intro: copy.intro,
    code: data.code,
    expiresLabel,
    ignoreNote: copy.ignoreNote,
    recipient,
  });

  return {
    subject: copy.subject,
    text: textLines.join('\n'),
    html,
  };
}

function formatMinutes(minutes: number): string {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

type PreparedTicketView = {
  index: number;
  seatLabel: string;
  ticketCode: string;
  cid?: string;
  filename?: string;
};

function renderBookingTicketEmail(data: BookingTicketEmail, recipient?: string): RenderedEmail {
  const attachments: MailAttachment[] = [];
  const preparedTickets: PreparedTicketView[] = data.tickets.map((ticket, idx) => {
    const index = idx + 1;
    const qrPayload = ticket.qrPayload?.trim();
    if (!qrPayload) {
      return { index, seatLabel: ticket.seatLabel, ticketCode: ticket.ticketCode };
    }

    try {
      const png = renderQrPng(qrPayload);
      const cid = `ticket-qr-${index}@cinema.local`;
      const filename = `ticket-qr-${index}.png`;
      attachments.push({
        filename,
        content: png,
        contentType: 'image/png',
        cid,
        contentDisposition: 'inline',
      });
      return {
        index,
        seatLabel: ticket.seatLabel,
        ticketCode: ticket.ticketCode,
        cid,
        filename,
      };
    } catch {
      return { index, seatLabel: ticket.seatLabel, ticketCode: ticket.ticketCode };
    }
  });

  const showtime = formatVietnamDateTime(data.screening.startsAt);

  const ticketTextLines = preparedTickets.flatMap((ticket) => {
    const qrLine = ticket.filename
      ? `  QR: Attached inline (${ticket.filename}) - if images do not load, present ticket code ${ticket.ticketCode}`
      : `  QR: Unavailable - present ticket code ${ticket.ticketCode} at admission`;
    return [
      `- Ticket #${ticket.index}: Seat ${ticket.seatLabel} | Ticket code: ${ticket.ticketCode}`,
      qrLine,
    ];
  });

  const textLines = [
    'Cinema',
    '',
    'Your electronic tickets',
    '',
    'Hello,',
    '',
    'Your booking is confirmed. Present the QR code or ticket code below at cinema admission.',
    '',
    `Booking code: ${data.bookingCode}`,
    `Movie: ${data.screening.movieTitle}`,
    `Cinema: ${data.screening.cinemaName}`,
    `Room: ${data.screening.roomName}`,
    `Showtime: ${showtime}`,
    '',
    `Tickets (${preparedTickets.length}):`,
    ...ticketTextLines,
    '',
    'If QR images do not load in your mail client, use the booking code and ticket code above at the counter or kiosk.',
    ...(recipient ? ['', `Sent to ${recipient}`] : []),
  ];

  const html = renderBookingTicketHtmlLayout({
    bookingCode: data.bookingCode,
    movieTitle: data.screening.movieTitle,
    cinemaName: data.screening.cinemaName,
    roomName: data.screening.roomName,
    showtime,
    tickets: preparedTickets,
    recipient,
  });

  return {
    subject: `Your Cinema e-tickets (${sanitizeHeaderValue(data.bookingCode)})`,
    text: textLines.join('\n'),
    html,
    attachments,
  };
}

function renderOtpHtmlLayout(params: {
  heading: string;
  fullName: string;
  intro: string;
  code: string;
  expiresLabel: string;
  ignoreNote: string;
  recipient?: string;
}): string {
  const safeHeading = escapeHtml(params.heading);
  const safeName = escapeHtml(params.fullName);
  const safeIntro = escapeHtml(params.intro);
  const safeCode = escapeHtml(params.code);
  const safeExpires = escapeHtml(params.expiresLabel);
  const safeIgnore = escapeHtml(params.ignoreNote);
  const recipientLine = params.recipient
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Sent to ${escapeHtml(params.recipient)}</p>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    '<tr><td style="padding:28px;">',
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">${safeHeading}</h1>`,
    `<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Hi ${safeName},</p>`,
    `<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">${safeIntro}</p>`,
    '<div style="margin:0 0 20px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;">',
    `<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.25em;color:#111827;">${safeCode}</span>`,
    '</div>',
    `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:#374151;">This code expires in <strong>${safeExpires}</strong>. Do not share it with anyone.</p>`,
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${safeIgnore}</p>`,
    '</td></tr>',
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Cinema automated notification</p>',
    recipientLine,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

function renderBookingTicketHtmlLayout(params: {
  bookingCode: string;
  movieTitle: string;
  cinemaName: string;
  roomName: string;
  showtime: string;
  tickets: PreparedTicketView[];
  recipient?: string;
}): string {
  const safeBookingCode = escapeHtml(params.bookingCode);
  const safeMovieTitle = escapeHtml(params.movieTitle);
  const safeCinemaName = escapeHtml(params.cinemaName);
  const safeRoomName = escapeHtml(params.roomName);
  const safeShowtime = escapeHtml(params.showtime);
  const recipientLine = params.recipient
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Sent to ${escapeHtml(params.recipient)}</p>`
    : '';

  const ticketCardsHtml = params.tickets
    .map((ticket) => {
      const safeSeat = escapeHtml(ticket.seatLabel);
      const safeTicketCode = escapeHtml(ticket.ticketCode);
      const qrBlock = ticket.cid
        ? [
            `<div style="margin:12px 0;text-align:center;">`,
            `<img src="cid:${escapeHtml(ticket.cid)}" alt="QR code for seat ${safeSeat} - Ticket code ${safeTicketCode}" width="180" height="180" style="display:block;margin:0 auto;width:180px;height:180px;border:0;" />`,
            `<p style="margin:8px 0 0;font-size:12px;line-height:18px;color:#6b7280;">Can&#39;t view QR image? Present ticket code <strong style="color:#111827;">${safeTicketCode}</strong> at admission.</p>`,
            `</div>`,
          ].join('')
        : [
            `<div style="margin:12px 0;padding:12px;background-color:#fffbeb;border:1px dashed #d97706;border-radius:6px;text-align:center;">`,
            `<p style="margin:0;font-size:13px;line-height:18px;color:#92400e;">QR image unavailable. Present ticket code <strong>${safeTicketCode}</strong> at the counter or kiosk.</p>`,
            `</div>`,
          ].join('');

      return [
        `<div data-ticket-card="${ticket.index}" style="margin:0 0 16px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">`,
        `<div style="margin:0 0 8px;font-size:13px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">Ticket #${ticket.index}</div>`,
        `<p style="margin:0 0 6px;font-size:15px;line-height:22px;color:#111827;word-break:break-word;overflow-wrap:anywhere;">Seat: <strong>${safeSeat}</strong></p>`,
        `<p style="margin:0 0 8px;font-size:14px;line-height:20px;color:#374151;word-break:break-word;overflow-wrap:anywhere;">Ticket code: <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:15px;font-weight:700;color:#111827;">${safeTicketCode}</span></p>`,
        qrBlock,
        `</div>`,
      ].join('');
    })
    .join('');

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    '<tr><td style="padding:28px;">',
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Your electronic tickets</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Hello,</p>',
    '<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">Your booking is confirmed. Present the QR code or ticket code below at cinema admission.</p>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">',
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;width:120px;vertical-align:top;">Booking code</td><td style="padding:4px 0;font-size:14px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeBookingCode}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Movie</td><td style="padding:4px 0;font-size:14px;font-weight:600;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeMovieTitle}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Cinema</td><td style="padding:4px 0;font-size:14px;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeCinemaName}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Room</td><td style="padding:4px 0;font-size:14px;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeRoomName}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Showtime</td><td style="padding:4px 0;font-size:14px;font-weight:600;color:#111827;">${safeShowtime}</td></tr>`,
    '</table>',
    `<h2 style="margin:0 0 12px;font-size:16px;line-height:24px;color:#111827;">Tickets (${params.tickets.length})</h2>`,
    ticketCardsHtml,
    '<p style="margin:8px 0 0;font-size:13px;line-height:20px;color:#6b7280;">If QR images do not load in your mail client, use your booking code and ticket code at the counter or kiosk.</p>',
    '</td></tr>',
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Cinema automated notification</p>',
    recipientLine,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

const REFUND_LOOKUP_GUIDANCE =
  'To view your refund status or update your bank account details, open your Orders page or look up your booking using your email address and booking code.';

const LATE_PAYMENT_COPY: Record<LatePaymentReason, string> = {
  order_expired:
    'Your payment arrived after the order expired, so no tickets were issued. We will refund 100% of the amount you paid.',
  seats_released:
    'Your payment arrived after the order expired and the seats were released, so no tickets were issued. We will refund 100% of the amount you paid.',
  order_cancelled:
    'Your payment arrived after the order was cancelled. We will refund 100% of the amount you paid.',
  additional_payment:
    'We received a duplicate payment for your booking. Your existing tickets remain valid, and we will refund the extra payment.',
};

function renderEmailShell(bodyHtml: string, recipient?: string): string {
  const recipientLine = recipient
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Sent to ${escapeHtml(recipient)}</p>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    `<tr><td style="padding:28px;">${bodyHtml}</td></tr>`,
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Cinema automated notification</p>',
    recipientLine,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

function renderSummaryRows(
  rows: Array<[label: string, value: string, options?: { mono?: boolean; bold?: boolean }]>,
): string {
  return [
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">',
    ...rows.map(([label, value, options]) => {
      const fontWeight = options?.bold ? '700' : '400';
      const fontFamily = options?.mono
        ? 'font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;'
        : '';
      return `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;width:140px;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:4px 0;font-size:14px;font-weight:${fontWeight};${fontFamily}color:#111827;word-break:break-word;overflow-wrap:anywhere;">${escapeHtml(value)}</td></tr>`;
    }),
    '</table>',
  ].join('');
}

function renderRefundRequestedEmail(data: RefundRequestedEmail, recipient?: string): RenderedEmail {
  const showtime = formatVietnamDateTime(data.screening.startsAt);
  const formattedAmount = formatVnd(data.amount);
  const percentLabel = `${data.percent}%`;

  const textLines = [
    'Cinema',
    '',
    'Refund request received',
    '',
    'Hello,',
    '',
    'We have received your refund request. Our staff will transfer the amount below to your bank account.',
    '',
    `Booking code: ${data.bookingCode}`,
    `Movie: ${data.screening.movieTitle}`,
    `Cinema: ${data.screening.cinemaName}`,
    `Room: ${data.screening.roomName}`,
    `Showtime: ${showtime}`,
    `Refund amount: ${formattedAmount} (${percentLabel})`,
    `Receiving account: ${data.accountNumberMasked}`,
    '',
    REFUND_LOOKUP_GUIDANCE,
    ...(recipient ? ['', `Sent to ${recipient}`] : []),
  ];

  const bodyHtml = [
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Refund request received</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Hello,</p>',
    '<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">We have received your refund request. Our staff will transfer the amount below to your bank account.</p>',
    renderSummaryRows([
      ['Booking code', data.bookingCode, { mono: true, bold: true }],
      ['Movie', data.screening.movieTitle, { bold: true }],
      ['Cinema', data.screening.cinemaName],
      ['Room', data.screening.roomName],
      ['Showtime', showtime, { bold: true }],
      ['Refund amount', `${formattedAmount} (${percentLabel})`, { bold: true }],
      ['Receiving account', data.accountNumberMasked, { mono: true }],
    ]),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${escapeHtml(REFUND_LOOKUP_GUIDANCE)}</p>`,
  ].join('');

  return {
    subject: `Refund request received (${sanitizeHeaderValue(data.bookingCode)})`,
    text: textLines.join('\n'),
    html: renderEmailShell(bodyHtml, recipient),
  };
}

function renderRefundCompletedEmail(data: RefundCompletedEmail, recipient?: string): RenderedEmail {
  const formattedAmount = formatVnd(data.amount);

  const textLines = [
    'Cinema',
    '',
    'Refund completed',
    '',
    'Hello,',
    '',
    'Your refund transfer has been completed. Please check your bank account using the transaction reference below.',
    '',
    `Booking code: ${data.bookingCode}`,
    `Refund amount: ${formattedAmount}`,
    `Receiving account: ${data.accountNumberMasked}`,
    `Transaction reference: ${data.transactionRef}`,
    '',
    REFUND_LOOKUP_GUIDANCE,
    ...(recipient ? ['', `Sent to ${recipient}`] : []),
  ];

  const bodyHtml = [
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Refund completed</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Hello,</p>',
    '<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">Your refund transfer has been completed. Please check your bank account using the transaction reference below.</p>',
    renderSummaryRows([
      ['Booking code', data.bookingCode, { mono: true, bold: true }],
      ['Refund amount', formattedAmount, { bold: true }],
      ['Receiving account', data.accountNumberMasked, { mono: true }],
      ['Transaction ref', data.transactionRef, { mono: true, bold: true }],
    ]),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${escapeHtml(REFUND_LOOKUP_GUIDANCE)}</p>`,
  ].join('');

  return {
    subject: `Refund completed (${sanitizeHeaderValue(data.bookingCode)})`,
    text: textLines.join('\n'),
    html: renderEmailShell(bodyHtml, recipient),
  };
}

function renderRefundAccountNeededEmail(
  data: RefundAccountNeededEmail,
  recipient?: string,
): RenderedEmail {
  const formattedAmount = formatVnd(data.amount);
  const intro = data.latePaymentReason
    ? LATE_PAYMENT_COPY[data.latePaymentReason]
    : 'We could not complete your refund transfer with the bank account details provided. Please enter your bank account details so we can send your refund.';

  const reasonLines = data.reason ? [`Reason: ${data.reason}`] : [];
  const reasonRows: Array<[string, string, { mono?: boolean; bold?: boolean }?]> = data.reason
    ? [['Reason', data.reason]]
    : [];

  const textLines = [
    'Cinema',
    '',
    'Bank account details needed for your refund',
    '',
    'Hello,',
    '',
    intro,
    '',
    `Booking code: ${data.bookingCode}`,
    `Refund amount: ${formattedAmount}`,
    ...reasonLines,
    '',
    REFUND_LOOKUP_GUIDANCE,
    ...(recipient ? ['', `Sent to ${recipient}`] : []),
  ];

  const bodyHtml = [
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Bank account details needed for your refund</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Hello,</p>',
    `<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">${escapeHtml(intro)}</p>`,
    renderSummaryRows([
      ['Booking code', data.bookingCode, { mono: true, bold: true }],
      ['Refund amount', formattedAmount, { bold: true }],
      ...reasonRows,
    ]),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${escapeHtml(REFUND_LOOKUP_GUIDANCE)}</p>`,
  ].join('');

  return {
    subject: `Action needed: bank account for refund (${sanitizeHeaderValue(data.bookingCode)})`,
    text: textLines.join('\n'),
    html: renderEmailShell(bodyHtml, recipient),
  };
}
