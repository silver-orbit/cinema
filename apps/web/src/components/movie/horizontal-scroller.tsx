import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

const EDGE_TOLERANCE = 2;

type HorizontalScrollerProps = {
  /** Accessible label used for the previous/next buttons, for example "Now Showing". */
  label: string;
  children: ReactNode;
  className?: string;
};

/**
 * Horizontally scrollable movie shelf that supports touch swipe and previous/next buttons.
 * Navigation buttons hide automatically once the shelf reaches either edge.
 */
export function HorizontalScroller({ label, children, className }: HorizontalScrollerProps) {
  const { t } = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ canPrev: false, canNext: false });

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const canPrev = el.scrollLeft > EDGE_TOLERANCE;
    const canNext = el.scrollLeft + el.clientWidth < el.scrollWidth - EDGE_TOLERANCE;
    setEdges((prev) =>
      prev.canPrev === canPrev && prev.canNext === canNext ? prev : { canPrev, canNext },
    );
  }, []);

  useEffect(() => {
    const trackEl = trackRef.current;
    const contentEl = contentRef.current;
    if (!trackEl) return;

    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(trackEl);
    if (contentEl) observer.observe(contentEl);
    window.addEventListener('resize', updateEdges);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateEdges);
    };
  }, [updateEdges]);

  const scrollByStep = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(el.clientWidth * 0.8, 240);
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const buttonClass =
    'absolute top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-foreground shadow-lg backdrop-blur-md transition-colors hover:bg-black/80';

  return (
    <div className={cn('relative', className)}>
      <div
        ref={trackRef}
        onScroll={updateEdges}
        className="scrollbar-none overflow-x-auto scroll-smooth"
      >
        <div ref={contentRef} className="flex w-max items-stretch gap-4 pt-2 pb-3 lg:gap-5">
          {children}
        </div>
      </div>

      {edges.canPrev && (
        <button
          type="button"
          aria-label={t('Scroll {{label}} left', { label })}
          onClick={() => scrollByStep(-1)}
          className={cn(buttonClass, 'left-2 md:left-3')}
        >
          <ChevronLeftIcon className="size-5" aria-hidden="true" />
        </button>
      )}

      {edges.canNext && (
        <button
          type="button"
          aria-label={t('Scroll {{label}} right', { label })}
          onClick={() => scrollByStep(1)}
          className={cn(buttonClass, 'right-2 md:right-3')}
        >
          <ChevronRightIcon className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
