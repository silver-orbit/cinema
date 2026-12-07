// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput } from '@/components/ui/otp-input';
import { sanitizeOtp } from '@/lib/otp';

function Harness({ onComplete }: { onComplete?: (value: string) => void }) {
  const [value, setValue] = useState('');
  return <OtpInput value={value} onChange={setValue} onComplete={onComplete} />;
}

const boxes = () => screen.getAllByRole('textbox');

afterEach(cleanup);

describe('sanitizeOtp', () => {
  it('strips non-digit characters', () => {
    expect(sanitizeOtp('12a3-45 6')).toBe('123456');
    expect(sanitizeOtp('ab12-34cd56')).toBe('123456');
  });

  it('truncates to the given length', () => {
    expect(sanitizeOtp('123456789')).toBe('123456');
    expect(sanitizeOtp('123456789', 4)).toBe('1234');
  });

  it('returns an empty string for empty input', () => {
    expect(sanitizeOtp('')).toBe('');
  });
});

describe('OtpInput', () => {
  it('fills a box on typing and moves focus to the next box', () => {
    render(<Harness />);

    fireEvent.change(boxes()[0], { target: { value: '5' } });

    expect(boxes()[0]).toHaveValue('5');
    expect(document.activeElement).toBe(boxes()[1]);
  });

  it('ignores non-digit input', () => {
    render(<Harness />);

    fireEvent.change(boxes()[0], { target: { value: 'a' } });

    expect(boxes()[0]).toHaveValue('');
  });

  it('fills all boxes on paste and calls onComplete', () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);

    fireEvent.paste(boxes()[0], {
      clipboardData: { getData: () => '123456' },
    });

    for (const [i, box] of boxes().entries()) {
      expect(box).toHaveValue(String(i + 1));
    }
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('sanitizes pasted content', () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);

    fireEvent.paste(boxes()[0], {
      clipboardData: { getData: () => 'ab12-34cd56' },
    });

    expect(
      boxes()
        .map((b) => (b as HTMLInputElement).value)
        .join(''),
    ).toBe('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('moves focus back and clears the previous box on Backspace in an empty box', () => {
    render(<Harness />);
    fireEvent.change(boxes()[0], { target: { value: '1' } });
    fireEvent.change(boxes()[1], { target: { value: '2' } });

    boxes()[2].focus();
    fireEvent.keyDown(boxes()[2], { key: 'Backspace' });

    expect(boxes()[1]).toHaveValue('');
    expect(document.activeElement).toBe(boxes()[1]);
  });
});
