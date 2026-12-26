import { useEffect, useRef, useState } from 'react';

const NEAR_BOTTOM_PX = 80;

/** Follows new content, unless the reader has scrolled up. */
export function useStickToBottom(messages: unknown, status: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    if (atBottom) scrollToEnd(ref.current);
  }, [messages, status, atBottom]);

  function onScroll() {
    if (ref.current) setAtBottom(isNearEnd(ref.current));
  }

  function scrollToBottom() {
    // Set here too: a message added right after would push the end away before `onScroll` runs.
    setAtBottom(true);
    scrollToEnd(ref.current);
  }

  return { ref, atBottom, onScroll, scrollToBottom };
}

function scrollToEnd(element: HTMLElement | null) {
  element?.scrollTo({ top: element.scrollHeight });
}

function isNearEnd({ scrollHeight, scrollTop, clientHeight }: HTMLElement): boolean {
  return scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM_PX;
}
