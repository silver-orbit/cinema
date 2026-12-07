import { useCallback, useEffect, useRef, useState } from 'react';

/** Countdown in whole seconds for "Gửi lại mã (59s)" style buttons. */
export function useCountdown() {
  const [remaining, setRemaining] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const start = useCallback(
    (seconds: number) => {
      stop();
      setRemaining(seconds);
      intervalRef.current = setInterval(() => {
        setRemaining((current) => {
          if (current <= 1) {
            stop();
            return 0;
          }
          return current - 1;
        });
      }, 1000);
    },
    [stop],
  );

  const reset = useCallback(() => {
    stop();
    setRemaining(0);
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { remaining, isRunning: remaining > 0, start, reset };
}
