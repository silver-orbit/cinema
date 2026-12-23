import { randomUUID } from 'node:crypto';
import { ticketCodeSchema } from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import {
  formatTicketCode,
  generateTicketCode,
  parseScannedInput,
  toQrPayload,
} from '@/modules/tickets';

// Made-up codes in the ticket alphabet; never real tickets.
const CODE = 'ABCDEFGH23456789';

describe('generateTicketCode', () => {
  it('makes 16-character codes the shared contract accepts, without repeats', () => {
    const codes = Array.from({ length: 2000 }, generateTicketCode);
    for (const code of codes) expect(ticketCodeSchema.safeParse(code).success).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('never uses the look-alike characters 0, 1, I or O', () => {
    const joined = Array.from({ length: 500 }, generateTicketCode).join('');
    expect(joined).not.toMatch(/[01IO]/);
  });
});

describe('parseScannedInput', () => {
  it.each([
    [CODE, CODE],
    ['abcdefgh23456789', CODE],
    ['ABCD-EFGH-2345-6789', CODE],
    ['  abcd efgh 2345 6789\n', CODE],
    [formatTicketCode(CODE), CODE],
  ])('reads %j as ticket %s', (raw, code) => {
    expect(parseScannedInput(raw)).toEqual({ kind: 'ticket', code });
  });

  it('tells booking codes and order IDs apart from ticket codes', () => {
    expect(parseScannedInput('c8a3-b4j5x2')).toEqual({ kind: 'booking', code: 'C8A3B4J5X2' });
    const id = randomUUID();
    expect(parseScannedInput(id.toUpperCase())).toEqual({ kind: 'order', id });
  });

  it.each([
    '',
    'ABCDEFGH2345678', // 15 characters
    'ABCDEFGH234567890', // 17 characters
    'ABCDEFGH2345678O', // letter O is not in the alphabet
    'ABCDEFGH23456781', // digit 1 is not in the alphabet
    'ABCDEFGH_2345678',
    'https://evil.example/ABCDEFGH23456789',
  ])('rejects %j as invalid', (raw) => {
    expect(parseScannedInput(raw)).toEqual({ kind: 'invalid' });
  });
});

describe('QR payload', () => {
  it('carries only the ticket code and round-trips through the scanner input', () => {
    const payload = toQrPayload(CODE);
    expect(payload).toBe(CODE);
    expect(parseScannedInput(payload)).toEqual({ kind: 'ticket', code: CODE });
  });

  it('refuses anything that is not a ticket code', () => {
    expect(() => toQrPayload('C8A3B4J5X2')).toThrow();
    expect(() => toQrPayload('abcdefgh23456789')).toThrow();
  });

  it('formats the fallback text in groups of four', () => {
    expect(formatTicketCode(CODE)).toBe('ABCD-EFGH-2345-6789');
  });
});
