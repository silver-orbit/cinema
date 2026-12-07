// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCountdown } from '@/hooks/use-countdown';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useCountdown', () => {
  it('counts down to zero and stops', () => {
    const { result } = renderHook(() => useCountdown());

    act(() => result.current.start(3));
    expect(result.current.isRunning).toBe(true);
    expect(result.current.remaining).toBe(3);

    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.remaining).toBe(2);

    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.remaining).toBe(0);
    expect(result.current.isRunning).toBe(false);
  });

  it('can be started again after finishing', () => {
    const { result } = renderHook(() => useCountdown());

    act(() => result.current.start(1));
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.isRunning).toBe(false);

    act(() => result.current.start(2));
    expect(result.current.remaining).toBe(2);
    expect(result.current.isRunning).toBe(true);
  });

  it('reset stops the countdown at zero', () => {
    const { result } = renderHook(() => useCountdown());

    act(() => result.current.start(10));
    act(() => result.current.reset());

    expect(result.current.remaining).toBe(0);
    expect(result.current.isRunning).toBe(false);
  });
});
