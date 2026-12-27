import { useLayoutEffect, useRef, useState } from 'react';
import { niceMax } from './nice-max';

export type ChartPoint = { date: string; value: number | null };

type TimeSeriesChartProps = {
  points: ChartPoint[];
  formatValue: (value: number) => string;
  /** compact form for y-axis ticks — defaults to 1.2M / 40K style */
  formatTick?: (value: number) => string;
  /** accessible name, e.g. "Revenue" */
  label: string;
  variant?: 'bar' | 'line';
};

const DEFAULT_WIDTH = 640;
const H = 220;
const PAD = { top: 8, right: 16, bottom: 26, left: 60 };
const MIN_LABEL_GAP = 56;

const compact = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const defaultTick = (v: number) => compact.format(v);
const PLOT_H = H - PAD.top - PAD.bottom;

/** One viewBox unit per CSS pixel, so SVG text keeps its size at every screen width. */
function useMeasuredWidth() {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

const ddmm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export function TimeSeriesChart({
  points,
  formatValue,
  formatTick = defaultTick,
  label,
  variant = 'bar',
}: TimeSeriesChartProps) {
  const { ref, width } = useMeasuredWidth();
  const n = points.length;
  const band = Math.max(width - PAD.left - PAD.right, 0) / Math.max(n, 1);
  const max = niceMax(Math.max(0, ...points.map((p) => p.value ?? 0)));
  const y = (v: number) => PAD.top + PLOT_H - (v / max) * PLOT_H;
  const x = (i: number) => PAD.left + i * band + band / 2;
  const ticks = [0, 1, 2, 3].map((i) => (max / 3) * i);
  const labelStep = Math.max(1, Math.ceil(MIN_LABEL_GAP / Math.max(band, 1)));
  const hasNull = points.some((p) => p.value === null);
  const allNull = n > 0 && points.every((p) => p.value === null);

  // consecutive non-null runs → line segments; nulls leave gaps
  const segments: { x: number; y: number }[][] = [];
  if (variant === 'line') {
    let run: { x: number; y: number }[] = [];
    points.forEach((p, i) => {
      if (p.value === null) {
        if (run.length) segments.push(run);
        run = [];
      } else {
        run.push({ x: x(i), y: y(p.value) });
      }
    });
    if (run.length) segments.push(run);
  }

  return (
    <figure ref={ref} className="space-y-1">
      <svg
        viewBox={`0 0 ${width} ${H}`}
        width="100%"
        height={H}
        role="img"
        aria-label={`${label} over ${n} days${allNull ? ', no screenings in this period' : ''}`}
        className="text-foreground"
      >
        {(allNull ? [] : ticks).map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(t)}
              y2={y(t)}
              className="stroke-border"
              strokeDasharray={t === 0 ? undefined : '2 4'}
            />
            <text
              x={PAD.left - 6}
              y={y(t)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-muted-foreground"
              fontSize="12"
            >
              {formatTick(t)}
            </text>
          </g>
        ))}

        {points.map((p, i) => {
          const cx = x(i);
          if (p.value === null) {
            return (
              <rect
                key={p.date}
                data-kind="null"
                x={cx - band * 0.3}
                y={PAD.top}
                width={band * 0.6}
                height={PLOT_H}
                fill="none"
                className="stroke-muted-foreground/40"
                strokeDasharray="3 3"
              >
                <title>{`${p.date}: no screenings`}</title>
              </rect>
            );
          }
          if (variant === 'bar') {
            const barH = (p.value / max) * PLOT_H;
            if (p.value === 0) {
              return (
                <rect
                  key={p.date}
                  data-kind="zero"
                  x={cx - band * 0.3}
                  y={PAD.top + PLOT_H - 2}
                  width={band * 0.6}
                  height={2}
                  className="fill-muted-foreground"
                >
                  <title>{`${p.date}: ${formatValue(0)}`}</title>
                </rect>
              );
            }
            return (
              <rect
                key={p.date}
                data-kind="value"
                x={cx - band * 0.3}
                y={PAD.top + PLOT_H - barH}
                width={band * 0.6}
                height={barH}
                rx={2}
                className="fill-primary"
              >
                <title>{`${p.date}: ${formatValue(p.value)}`}</title>
              </rect>
            );
          }
          return (
            <g key={p.date}>
              <circle
                data-kind={p.value === 0 ? 'zero' : 'value'}
                cx={cx}
                cy={y(p.value)}
                r={3}
                className="fill-primary"
              >
                <title>{`${p.date}: ${formatValue(p.value)}`}</title>
              </circle>
            </g>
          );
        })}

        {variant === 'line' &&
          segments.map((seg) =>
            seg.length === 1 ? null : (
              <polyline
                key={seg[0].x}
                points={seg.map((s) => `${s.x},${s.y}`).join(' ')}
                fill="none"
                className="stroke-primary"
                strokeWidth="2"
              />
            ),
          )}

        {points.map((p, i) =>
          i % labelStep === 0 ? (
            <text
              key={p.date}
              x={x(i)}
              y={H - 6}
              textAnchor="middle"
              className="fill-muted-foreground"
              fontSize="12"
            >
              {ddmm(p.date)}
            </text>
          ) : null,
        )}

        {allNull && (
          <text
            x={width / 2}
            y={H / 2}
            textAnchor="middle"
            className="fill-muted-foreground"
            fontSize="12"
          >
            No screenings in this period
          </text>
        )}
      </svg>

      <div className="sr-only">
        <table aria-label={`${label} data`}>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}>
                <td>{p.date}</td>
                <td>{p.value === null ? 'No screenings' : formatValue(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hasNull && (
        <figcaption className="text-xs text-muted-foreground">Dashed = no screenings</figcaption>
      )}
    </figure>
  );
}
