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
    subject: 'Mã tra cứu vé Cinema của bạn',
    heading: 'Tra cứu vé của bạn',
    intro: 'Nhập mã này để xem các đơn đặt vé của bạn.',
    ignoreNote: 'Nếu bạn không yêu cầu mã này, vui lòng bỏ qua email.',
  },
  'email-verification': {
    subject: 'Xác thực email tài khoản Cinema',
    heading: 'Xác thực email của bạn',
    intro: 'Dùng mã xác thực bên dưới để xác nhận email và kích hoạt tài khoản Cinema của bạn.',
    ignoreNote: 'Nếu bạn không tạo tài khoản Cinema, vui lòng bỏ qua email này.',
  },
  'password-reset': {
    subject: 'Đặt lại mật khẩu Cinema',
    heading: 'Đặt lại mật khẩu',
    intro: 'Dùng mã xác thực bên dưới để đặt lại mật khẩu tài khoản Cinema của bạn.',
    ignoreNote:
      'Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này. Mật khẩu của bạn vẫn giữ nguyên.',
  },
  'email-change': {
    subject: 'Xác nhận email mới cho tài khoản Cinema',
    heading: 'Xác nhận email mới',
    intro: 'Dùng mã xác thực bên dưới để đổi email tài khoản Cinema sang địa chỉ này.',
    ignoreNote: 'Nếu bạn không yêu cầu đổi email, vui lòng kiểm tra và bảo vệ tài khoản ngay.',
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
      { ...(data as EmailTemplateDataMap['booking-lookup-otp']), fullName: 'bạn' },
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
    `Xin chào ${data.fullName},`,
    '',
    copy.intro,
    '',
    `Mã xác thực: ${data.code}`,
    `Mã có hiệu lực trong ${expiresLabel}. Không chia sẻ mã này với bất kỳ ai.`,
    '',
    copy.ignoreNote,
    ...(recipient ? ['', `Gửi đến ${recipient}`] : []),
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
  return `${minutes} phút`;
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
      ? `  QR: Đính kèm trong email (${ticket.filename}) - nếu không xem được ảnh, hãy đưa mã vé ${ticket.ticketCode}`
      : `  QR: Không có - hãy đưa mã vé ${ticket.ticketCode} khi soát vé`;
    return [`- Vé #${ticket.index}: Ghế ${ticket.seatLabel} | Mã vé: ${ticket.ticketCode}`, qrLine];
  });

  const textLines = [
    'Cinema',
    '',
    'Vé điện tử của bạn',
    '',
    'Xin chào,',
    '',
    'Bạn đã đặt vé thành công. Hãy đưa mã QR hoặc mã vé bên dưới khi soát vé tại rạp.',
    '',
    `Mã đặt chỗ: ${data.bookingCode}`,
    `Phim: ${data.screening.movieTitle}`,
    `Rạp: ${data.screening.cinemaName}`,
    `Phòng chiếu: ${data.screening.roomName}`,
    `Suất chiếu: ${showtime}`,
    '',
    `Số vé (${preparedTickets.length}):`,
    ...ticketTextLines,
    '',
    'Nếu không xem được ảnh QR, hãy đưa mã đặt chỗ và mã vé ở trên cho nhân viên tại quầy.',
    ...(recipient ? ['', `Gửi đến ${recipient}`] : []),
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
    subject: `Vé điện tử Cinema của bạn (${sanitizeHeaderValue(data.bookingCode)})`,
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
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Gửi đến ${escapeHtml(params.recipient)}</p>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="vi">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    '<tr><td style="padding:28px;">',
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">${safeHeading}</h1>`,
    `<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Xin chào ${safeName},</p>`,
    `<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">${safeIntro}</p>`,
    '<div style="margin:0 0 20px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;">',
    `<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.25em;color:#111827;">${safeCode}</span>`,
    '</div>',
    `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:#374151;">Mã có hiệu lực trong <strong>${safeExpires}</strong>. Không chia sẻ mã này với bất kỳ ai.</p>`,
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${safeIgnore}</p>`,
    '</td></tr>',
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Email tự động từ Cinema</p>',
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
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Gửi đến ${escapeHtml(params.recipient)}</p>`
    : '';

  const ticketCardsHtml = params.tickets
    .map((ticket) => {
      const safeSeat = escapeHtml(ticket.seatLabel);
      const safeTicketCode = escapeHtml(ticket.ticketCode);
      const qrBlock = ticket.cid
        ? [
            `<div style="margin:12px 0;text-align:center;">`,
            `<img src="cid:${escapeHtml(ticket.cid)}" alt="Mã QR ghế ${safeSeat} - Mã vé ${safeTicketCode}" width="180" height="180" style="display:block;margin:0 auto;width:180px;height:180px;border:0;" />`,
            `<p style="margin:8px 0 0;font-size:12px;line-height:18px;color:#6b7280;">Không xem được mã QR? Hãy đưa mã vé <strong style="color:#111827;">${safeTicketCode}</strong> khi soát vé.</p>`,
            `</div>`,
          ].join('')
        : [
            `<div style="margin:12px 0;padding:12px;background-color:#fffbeb;border:1px dashed #d97706;border-radius:6px;text-align:center;">`,
            `<p style="margin:0;font-size:13px;line-height:18px;color:#92400e;">Không có ảnh QR. Hãy đưa mã vé <strong>${safeTicketCode}</strong> cho nhân viên tại quầy.</p>`,
            `</div>`,
          ].join('');

      return [
        `<div data-ticket-card="${ticket.index}" style="margin:0 0 16px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">`,
        `<div style="margin:0 0 8px;font-size:13px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">Vé #${ticket.index}</div>`,
        `<p style="margin:0 0 6px;font-size:15px;line-height:22px;color:#111827;word-break:break-word;overflow-wrap:anywhere;">Ghế: <strong>${safeSeat}</strong></p>`,
        `<p style="margin:0 0 8px;font-size:14px;line-height:20px;color:#374151;word-break:break-word;overflow-wrap:anywhere;">Mã vé: <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:15px;font-weight:700;color:#111827;">${safeTicketCode}</span></p>`,
        qrBlock,
        `</div>`,
      ].join('');
    })
    .join('');

  return [
    '<!DOCTYPE html>',
    '<html lang="vi">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    '<tr><td style="padding:28px;">',
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Vé điện tử của bạn</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Xin chào,</p>',
    '<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">Bạn đã đặt vé thành công. Hãy đưa mã QR hoặc mã vé bên dưới khi soát vé tại rạp.</p>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;padding:16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">',
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;width:120px;vertical-align:top;">Mã đặt chỗ</td><td style="padding:4px 0;font-size:14px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeBookingCode}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Phim</td><td style="padding:4px 0;font-size:14px;font-weight:600;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeMovieTitle}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Rạp</td><td style="padding:4px 0;font-size:14px;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeCinemaName}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Phòng chiếu</td><td style="padding:4px 0;font-size:14px;color:#111827;word-break:break-word;overflow-wrap:anywhere;">${safeRoomName}</td></tr>`,
    `<tr><td style="padding:4px 0;font-size:13px;color:#6b7280;vertical-align:top;">Suất chiếu</td><td style="padding:4px 0;font-size:14px;font-weight:600;color:#111827;">${safeShowtime}</td></tr>`,
    '</table>',
    `<h2 style="margin:0 0 12px;font-size:16px;line-height:24px;color:#111827;">Số vé (${params.tickets.length})</h2>`,
    ticketCardsHtml,
    '<p style="margin:8px 0 0;font-size:13px;line-height:20px;color:#6b7280;">Nếu không xem được ảnh QR, hãy đưa mã đặt chỗ và mã vé cho nhân viên tại quầy.</p>',
    '</td></tr>',
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Email tự động từ Cinema</p>',
    recipientLine,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

const REFUND_LOOKUP_GUIDANCE =
  'Để xem trạng thái hoàn tiền hoặc cập nhật tài khoản nhận tiền, hãy mở Lịch sử đặt vé trong tài khoản hoặc tra cứu vé bằng email và mã đặt chỗ.';

const LATE_PAYMENT_COPY: Record<LatePaymentReason, string> = {
  order_expired:
    'Chúng tôi nhận được thanh toán sau khi đơn hàng hết hạn nên không thể xuất vé. Bạn sẽ được hoàn 100% số tiền đã thanh toán.',
  seats_released:
    'Chúng tôi nhận được thanh toán sau khi đơn hàng hết hạn và ghế không còn được giữ nên không thể xuất vé. Bạn sẽ được hoàn 100% số tiền đã thanh toán.',
  order_cancelled:
    'Chúng tôi nhận được thanh toán sau khi đơn hàng đã hủy. Bạn sẽ được hoàn 100% số tiền đã thanh toán.',
  additional_payment:
    'Đơn hàng của bạn được thanh toán hai lần. Vé của bạn vẫn có hiệu lực và chúng tôi sẽ hoàn lại khoản thanh toán thừa.',
};

function renderEmailShell(bodyHtml: string, recipient?: string): string {
  const recipientLine = recipient
    ? `<p style="margin:8px 0 0;font-size:12px;color:#6b7280;">Gửi đến ${escapeHtml(recipient)}</p>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="vi">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#111827;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.02em;">Cinema</td></tr>',
    `<tr><td style="padding:28px;">${bodyHtml}</td></tr>`,
    '<tr><td style="padding:16px 28px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Email tự động từ Cinema</p>',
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
    'Đã nhận yêu cầu hoàn tiền',
    '',
    'Xin chào,',
    '',
    'Chúng tôi đã nhận được yêu cầu hoàn tiền của bạn. Nhân viên rạp sẽ chuyển số tiền bên dưới vào tài khoản của bạn.',
    '',
    `Mã đặt chỗ: ${data.bookingCode}`,
    `Phim: ${data.screening.movieTitle}`,
    `Rạp: ${data.screening.cinemaName}`,
    `Phòng chiếu: ${data.screening.roomName}`,
    `Suất chiếu: ${showtime}`,
    `Số tiền hoàn: ${formattedAmount} (${percentLabel})`,
    `Tài khoản nhận tiền: ${data.accountNumberMasked}`,
    '',
    REFUND_LOOKUP_GUIDANCE,
    ...(recipient ? ['', `Gửi đến ${recipient}`] : []),
  ];

  const bodyHtml = [
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Đã nhận yêu cầu hoàn tiền</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Xin chào,</p>',
    '<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">Chúng tôi đã nhận được yêu cầu hoàn tiền của bạn. Nhân viên rạp sẽ chuyển số tiền bên dưới vào tài khoản của bạn.</p>',
    renderSummaryRows([
      ['Mã đặt chỗ', data.bookingCode, { mono: true, bold: true }],
      ['Phim', data.screening.movieTitle, { bold: true }],
      ['Rạp', data.screening.cinemaName],
      ['Phòng chiếu', data.screening.roomName],
      ['Suất chiếu', showtime, { bold: true }],
      ['Số tiền hoàn', `${formattedAmount} (${percentLabel})`, { bold: true }],
      ['Tài khoản nhận tiền', data.accountNumberMasked, { mono: true }],
    ]),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${escapeHtml(REFUND_LOOKUP_GUIDANCE)}</p>`,
  ].join('');

  return {
    subject: `Đã nhận yêu cầu hoàn tiền (${sanitizeHeaderValue(data.bookingCode)})`,
    text: textLines.join('\n'),
    html: renderEmailShell(bodyHtml, recipient),
  };
}

function renderRefundCompletedEmail(data: RefundCompletedEmail, recipient?: string): RenderedEmail {
  const formattedAmount = formatVnd(data.amount);

  const textLines = [
    'Cinema',
    '',
    'Đã hoàn tiền',
    '',
    'Xin chào,',
    '',
    'Chúng tôi đã chuyển tiền hoàn cho bạn. Vui lòng kiểm tra tài khoản theo mã giao dịch bên dưới.',
    '',
    `Mã đặt chỗ: ${data.bookingCode}`,
    `Số tiền hoàn: ${formattedAmount}`,
    `Tài khoản nhận tiền: ${data.accountNumberMasked}`,
    `Mã giao dịch: ${data.transactionRef}`,
    '',
    REFUND_LOOKUP_GUIDANCE,
    ...(recipient ? ['', `Gửi đến ${recipient}`] : []),
  ];

  const bodyHtml = [
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Đã hoàn tiền</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Xin chào,</p>',
    '<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">Chúng tôi đã chuyển tiền hoàn cho bạn. Vui lòng kiểm tra tài khoản theo mã giao dịch bên dưới.</p>',
    renderSummaryRows([
      ['Mã đặt chỗ', data.bookingCode, { mono: true, bold: true }],
      ['Số tiền hoàn', formattedAmount, { bold: true }],
      ['Tài khoản nhận tiền', data.accountNumberMasked, { mono: true }],
      ['Mã giao dịch', data.transactionRef, { mono: true, bold: true }],
    ]),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${escapeHtml(REFUND_LOOKUP_GUIDANCE)}</p>`,
  ].join('');

  return {
    subject: `Đã hoàn tiền (${sanitizeHeaderValue(data.bookingCode)})`,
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
    : 'Chúng tôi chưa thể chuyển tiền hoàn vào tài khoản bạn đã cung cấp. Vui lòng nhập lại thông tin tài khoản để nhận tiền.';

  const reasonLines = data.reason ? [`Lý do: ${data.reason}`] : [];
  const reasonRows: Array<[string, string, { mono?: boolean; bold?: boolean }?]> = data.reason
    ? [['Lý do', data.reason]]
    : [];

  const textLines = [
    'Cinema',
    '',
    'Cần thông tin tài khoản để hoàn tiền',
    '',
    'Xin chào,',
    '',
    intro,
    '',
    `Mã đặt chỗ: ${data.bookingCode}`,
    `Số tiền hoàn: ${formattedAmount}`,
    ...reasonLines,
    '',
    REFUND_LOOKUP_GUIDANCE,
    ...(recipient ? ['', `Gửi đến ${recipient}`] : []),
  ];

  const bodyHtml = [
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#111827;">Cần thông tin tài khoản để hoàn tiền</h1>',
    '<p style="margin:0 0 12px;font-size:15px;line-height:22px;">Xin chào,</p>',
    `<p style="margin:0 0 20px;font-size:15px;line-height:22px;color:#374151;">${escapeHtml(intro)}</p>`,
    renderSummaryRows([
      ['Mã đặt chỗ', data.bookingCode, { mono: true, bold: true }],
      ['Số tiền hoàn', formattedAmount, { bold: true }],
      ...reasonRows,
    ]),
    `<p style="margin:0;font-size:13px;line-height:20px;color:#6b7280;">${escapeHtml(REFUND_LOOKUP_GUIDANCE)}</p>`,
  ].join('');

  return {
    subject: `Cần bổ sung tài khoản nhận tiền hoàn (${sanitizeHeaderValue(data.bookingCode)})`,
    text: textLines.join('\n'),
    html: renderEmailShell(bodyHtml, recipient),
  };
}
