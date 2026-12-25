import { AnswerWatch } from '@/modules/ai/services/answer-watch';
import { describe, expect, it } from 'vitest';

const TEXT = 'data: {"type":"text-delta","id":"0","delta":"Có"}\n\n';

function hasText(...chunks: string[]): boolean {
  const watch = new AnswerWatch();
  chunks.forEach((chunk) => watch.see(Buffer.from(chunk)));
  return watch.hasText;
}

describe('AnswerWatch', () => {
  it('sees answer text', () => {
    expect(hasText('data: {"type":"start"}\n\n', TEXT, 'data: [DONE]\n\n')).toBe(true);
  });

  it('sees text whose event is split anywhere over two chunks', () => {
    for (let cut = 1; cut < TEXT.length; cut++) {
      expect(hasText(TEXT.slice(0, cut), TEXT.slice(cut))).toBe(true);
    }
  });

  it('does not take lookups, errors or quoted data for an answer', () => {
    const quoted = JSON.stringify({ type: 'tool-output-available', output: TEXT });
    expect(hasText(`data: ${quoted}\n\n`, 'data: {"type":"error","errorText":"x"}\n\n')).toBe(
      false,
    );
  });
});
