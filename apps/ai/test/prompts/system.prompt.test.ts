import { describe, expect, it } from 'vitest';
import { describeCalendar } from '@/prompts/calendar';
import { buildSystemPrompt } from '@/prompts/system.prompt';

describe('describeCalendar', () => {
  it('gives the time in Vietnam and names the coming days', () => {
    const calendar = describeCalendar(new Date('2026-12-24T18:30:00.000Z'));
    expect(calendar).toContain('Now: Friday 2026-12-25, 01:30.');
    expect(calendar).toContain('Sunday 2026-12-27');
    expect(calendar).toContain('Thursday 2026-12-31');
  });
});

describe('buildSystemPrompt', () => {
  it('only changes at the end, so the provider can cache it', () => {
    const [first, second] = ['2026-12-25T08:00:00Z', '2026-12-26T09:00:00Z'].map((now) =>
      buildSystemPrompt(new Date(now)),
    );
    const start = (prompt: string) => prompt.slice(0, prompt.indexOf('Now:'));
    expect(start(first!)).toBe(start(second!));
    expect(start(first!).length / first!.length).toBeGreaterThan(0.9);
  });
});
