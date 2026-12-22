import { inflateSync } from 'node:zlib';
import type { EmailTemplate } from '@repo/backend';
import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  formatVietnamDateTime,
  renderEmailTemplate,
} from '@/services/emails.templates';

function decodeQrPng(png: Buffer): string {
  let offset = 8; // Skip PNG signature
  let width = 0;
  let height = 0;
  const idatChunks: Buffer[] = [];

  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    const data = png.subarray(offset + 8, offset + 8 + length);

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }

    offset += 12 + length;
  }

  const raw = inflateSync(Buffer.concat(idatChunks));
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rowStride = 1 + width;

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowStride + 1;
    for (let x = 0; x < width; x += 1) {
      const gray = raw[rowStart + x] ?? 255;
      const rgbaIdx = (y * width + x) * 4;
      rgba[rgbaIdx] = gray;
      rgba[rgbaIdx + 1] = gray;
      rgba[rgbaIdx + 2] = gray;
      rgba[rgbaIdx + 3] = 255;
    }
  }

  const decoded = jsQR(rgba, width, height);
  if (!decoded) {
    throw new Error('Failed to decode QR code from PNG buffer');
  }
  return decoded.data;
}

describe('renderEmailTemplate', () => {
  it.each<{ template: EmailTemplate; expectedSubject: string; expectedPhrase: string }>([
    {
      template: 'email-verification',
      expectedSubject: 'Verify your Cinema email address',
      expectedPhrase: 'activate your Cinema account',
    },
    {
      template: 'password-reset',
      expectedSubject: 'Reset your Cinema password',
      expectedPhrase: 'reset the password',
    },
    {
      template: 'email-change',
      expectedSubject: 'Confirm your new Cinema email address',
      expectedPhrase: 'confirm changing your Cinema account',
    },
  ])(
    'renders subject, HTML layout, and plain text for $template',
    ({ template, expectedSubject, expectedPhrase }) => {
      const rendered = renderEmailTemplate(
        template,
        { fullName: 'Nguyen Van A', code: '482910', expiresInMinutes: 10 },
        'user@cinema.local',
      );

      expect(rendered.subject).toBe(expectedSubject);
      expect(rendered.html).toContain('<!DOCTYPE html>');
      expect(rendered.html).toContain('Cinema');
      expect(rendered.html).toContain('Hi Nguyen Van A,');
      expect(rendered.html).toContain('482910');
      expect(rendered.html).toContain('10 minutes');
      expect(rendered.html).toContain(expectedPhrase);
      expect(rendered.html).toContain('Sent to user@cinema.local');

      expect(rendered.text).toContain('Hi Nguyen Van A,');
      expect(rendered.text).toContain('Verification code: 482910');
      expect(rendered.text).toContain('This code expires in 10 minutes.');
      expect(rendered.text).toContain(expectedPhrase);
      expect(rendered.text).toContain('Sent to user@cinema.local');
    },
  );

  it('uses singular minute wording when expiresInMinutes is 1', () => {
    const rendered = renderEmailTemplate('email-verification', {
      fullName: 'An',
      code: '123456',
      expiresInMinutes: 1,
    });

    expect(rendered.html).toContain('<strong>1 minute</strong>');
    expect(rendered.text).toContain('This code expires in 1 minute.');
  });

  it('escapes HTML tags and quotes in fullName, recipient email, and code', () => {
    const maliciousName = '<script>alert("xss")</script> & \'Admin\'';
    const maliciousRecipient = '"attacker"<svg/onload=alert(1)>@cinema.local';

    const rendered = renderEmailTemplate(
      'password-reset',
      { fullName: maliciousName, code: '<123456>', expiresInMinutes: 10 },
      maliciousRecipient,
    );

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<svg');
    expect(rendered.html).toContain(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;Admin&#39;',
    );
    expect(rendered.html).toContain('&lt;123456&gt;');
    expect(rendered.html).toContain('&quot;attacker&quot;&lt;svg/onload=alert(1)&gt;@cinema.local');
    // Plain text preserves readable characters without HTML entity encoding.
    expect(rendered.text).toContain(`Hi ${maliciousName},`);
  });

  it('escapes special HTML characters directly via escapeHtml', () => {
    expect(escapeHtml(`& < > " '`)).toBe('&amp; &lt; &gt; &quot; &#39;');
  });
});

describe('renderEmailTemplate (booking-ticket)', () => {
  it('renders a single ticket with Vietnam showtime, inline QR, and readable decoded payload', () => {
    const rendered = renderEmailTemplate(
      'booking-ticket',
      {
        bookingCode: 'BK26DEC25A',
        screening: {
          movieTitle: 'Dune: Part Two',
          cinemaName: 'Cinema District 1',
          roomName: 'IMAX Hall 1',
          startsAt: '2026-12-25T12:30:00.000Z',
        },
        tickets: [
          {
            seatLabel: 'E08',
            ticketCode: 'TCK26DEC25SEATE8',
            qrPayload: 'TCK26DEC25SEATE8',
          },
        ],
      },
      'minh@cinema.local',
    );

    expect(rendered.subject).toBe('Your Cinema e-tickets (BK26DEC25A)');
    expect(rendered.html).toContain('BK26DEC25A');
    expect(rendered.html).toContain('Dune: Part Two');
    expect(rendered.html).toContain('Cinema District 1');
    expect(rendered.html).toContain('IMAX Hall 1');
    expect(rendered.html).toContain('19:30, 25/12/2026 (GMT+7)');
    expect(rendered.html).toContain('E08');
    expect(rendered.html).toContain('TCK26DEC25SEATE8');
    expect(rendered.html).toContain('src="cid:ticket-qr-1@cinema.local"');
    expect(rendered.html).toContain('Sent to minh@cinema.local');

    expect(rendered.text).toContain('19:30, 25/12/2026 (GMT+7)');
    expect(rendered.text).toContain('Seat E08 | Ticket code: TCK26DEC25SEATE8');

    expect(rendered.attachments).toHaveLength(1);
    const attachment = rendered.attachments![0]!;
    expect(attachment).toMatchObject({
      filename: 'ticket-qr-1.png',
      contentType: 'image/png',
      cid: 'ticket-qr-1@cinema.local',
      contentDisposition: 'inline',
    });
    expect(decodeQrPng(attachment.content as Buffer)).toBe('TCK26DEC25SEATE8');
  });

  it('renders multiple tickets including couple seats without mixing QR attachments', () => {
    const rendered = renderEmailTemplate('booking-ticket', {
      bookingCode: 'BKMULTI002',
      screening: {
        movieTitle: 'Spider-Man: Across the Spider-Verse — Extended Collector Edition',
        cinemaName: 'Cinema Landmark',
        roomName: 'Room 04',
        startsAt: '2026-12-25T16:45:00+07:00',
      },
      tickets: [
        {
          seatLabel: 'F05',
          ticketCode: 'TCKMULTIF0500001',
          qrPayload: 'TCKMULTIF0500001',
        },
        {
          seatLabel: 'H12-H13',
          ticketCode: 'TCKMULTIH12H1302',
          qrPayload: 'TCKMULTIH12H1302',
        },
      ],
    });

    expect(rendered.html).toContain('16:45, 25/12/2026 (GMT+7)');
    expect(rendered.html).toContain(
      'Spider-Man: Across the Spider-Verse — Extended Collector Edition',
    );
    expect(rendered.html).toContain('H12-H13');
    expect(rendered.html).toContain('src="cid:ticket-qr-1@cinema.local"');
    expect(rendered.html).toContain('src="cid:ticket-qr-2@cinema.local"');
    expect(rendered.attachments).toHaveLength(2);

    expect(rendered.attachments![0]!.cid).toBe('ticket-qr-1@cinema.local');
    expect(rendered.attachments![1]!.cid).toBe('ticket-qr-2@cinema.local');
    expect(decodeQrPng(rendered.attachments![0]!.content as Buffer)).toBe('TCKMULTIF0500001');
    expect(decodeQrPng(rendered.attachments![1]!.content as Buffer)).toBe('TCKMULTIH12H1302');
  });

  it('renders fallback instructions when qrPayload is missing without breaking other tickets', () => {
    const rendered = renderEmailTemplate('booking-ticket', {
      bookingCode: 'BKNOQR0003',
      screening: {
        movieTitle: 'Inside Out 2',
        cinemaName: 'Cinema Go Vap',
        roomName: 'Room 02',
        startsAt: '2026-12-26T02:00:00.000Z',
      },
      tickets: [
        {
          seatLabel: 'A01',
          ticketCode: 'TCKNOQRA01000001',
        },
        {
          seatLabel: 'A02',
          ticketCode: 'TCKWITHQRA020002',
          qrPayload: 'TCKWITHQRA020002',
        },
      ],
    });

    expect(rendered.html).toContain(
      'QR image unavailable. Present ticket code <strong>TCKNOQRA01000001</strong>',
    );
    expect(rendered.html).not.toContain('cid:ticket-qr-1@cinema.local');
    expect(rendered.html).toContain('src="cid:ticket-qr-2@cinema.local"');
    expect(rendered.text).toContain(
      'QR: Unavailable - present ticket code TCKNOQRA01000001 at admission',
    );
    expect(rendered.attachments).toHaveLength(1);
    expect(rendered.attachments![0]!.cid).toBe('ticket-qr-2@cinema.local');
    expect(decodeQrPng(rendered.attachments![0]!.content as Buffer)).toBe('TCKWITHQRA020002');
  });

  it('escapes HTML tags and quotes across all dynamic booking-ticket fields', () => {
    const xss = '<script>alert("xss")</script> & \'test\'';
    const rendered = renderEmailTemplate(
      'booking-ticket',
      {
        bookingCode: 'BK-<XSS>',
        screening: {
          movieTitle: `Long Movie ${xss}`,
          cinemaName: `Cinema ${xss}`,
          roomName: `Room ${xss}`,
          startsAt: '2026-12-25T10:00:00.000Z',
        },
        tickets: [
          {
            seatLabel: 'B<1>',
            ticketCode: 'TCK-"001"',
            qrPayload: 'SAFE-QR-XSS-TEST',
          },
        ],
      },
      '"guest"<svg>@cinema.local',
    );

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).not.toContain('<svg>');
    expect(rendered.html).toContain(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;',
    );
    expect(rendered.html).toContain('BK-&lt;XSS&gt;');
    expect(rendered.html).toContain('B&lt;1&gt;');
    expect(rendered.html).toContain('TCK-&quot;001&quot;');
    expect(rendered.text).toContain(`Movie: Long Movie ${xss}`);
  });

  it('formats Vietnam time cleanly across UTC midnight boundaries', () => {
    expect(formatVietnamDateTime('2026-12-25T17:15:00.000Z')).toBe('00:15, 26/12/2026 (GMT+7)');
  });
});

it('renders guest verification separately from account verification', () => {
  const rendered = renderEmailTemplate('booking-lookup-otp', {
    code: '012345',
    expiresInMinutes: 10,
  });
  expect(rendered.text).toContain('012345');
  expect(rendered.html).toContain('012345');
  expect(rendered.text).not.toContain('undefined');
});

it('keeps each seat paired with its own QR for a full eight-seat booking', () => {
  const tickets = Array.from({ length: 8 }, (_, index) => {
    const ticketCode = 'TCKFULLBOOKING0' + (index + 1);
    return { seatLabel: 'A0' + (index + 1), ticketCode, qrPayload: ticketCode };
  });
  const email = renderEmailTemplate('booking-ticket', {
    bookingCode: 'BKFULL0001',
    screening: {
      movieTitle: 'Inside Out 2',
      cinemaName: 'Cinema Go Vap',
      roomName: 'Room 02',
      startsAt: '2026-12-26T02:00:00.000Z',
    },
    tickets,
  });
  expect(email.attachments).toHaveLength(tickets.length);
  tickets.forEach(({ seatLabel, ticketCode }, index) => {
    const image = email.attachments![index]!;
    expect(email.text).toContain(`Seat ${seatLabel} | Ticket code: ${ticketCode}`);
    expect(email.html).toContain(`src="cid:${image.cid}"`);
    expect(decodeQrPng(image.content as Buffer)).toBe(ticketCode);
  });
});
