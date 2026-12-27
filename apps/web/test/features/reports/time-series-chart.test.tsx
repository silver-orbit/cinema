import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { niceMax } from '@/features/reports/charts/nice-max';
import { TimeSeriesChart } from '@/features/reports/charts/time-series-chart';

const POINTS = [
  { date: '2026-04-01', value: 100 },
  { date: '2026-04-02', value: 0 },
  { date: '2026-04-03', value: null },
  { date: '2026-04-04', value: 250 },
  { date: '2026-04-05', value: 80 },
];

const fmt = (v: number) => `${v}`;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TimeSeriesChart', () => {
  it('renders one slot per point with distinct kinds for value/zero/null', () => {
    const { container } = render(
      <TimeSeriesChart label="Tickets" points={POINTS} formatValue={fmt} />,
    );
    expect(container.querySelectorAll('[data-kind="value"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-kind="zero"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-kind="null"]')).toHaveLength(1);
    expect(screen.getByRole('img', { name: /Tickets over 5 days/ })).toBeInTheDocument();
  });

  it('exposes values through an accessible data table', () => {
    render(<TimeSeriesChart label="Revenue" points={POINTS} formatValue={fmt} />);
    const table = screen.getByRole('table', { name: 'Revenue data' });
    const rows = table.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(5);
    expect(rows[1].textContent).toContain('0');
    expect(rows[2].textContent).toContain('No screenings');
    expect(rows[3].textContent).toContain('250');
  });

  it('scales y ticks to a nice max', () => {
    const { container } = render(
      <TimeSeriesChart label="Revenue" points={POINTS} formatValue={fmt} />,
    );
    // max data 250 → nice max 250? niceMax rounds to 250? → ticks top label present
    expect(niceMax(250)).toBe(250);
    const labels = [...container.querySelectorAll('svg text')].map((t) => t.textContent);
    expect(labels).toContain('250');
    expect(labels).toContain('0');
  });

  it('draws bar heights proportional to values, zero as a baseline tick', () => {
    const { container } = render(
      <TimeSeriesChart label="Tickets" points={POINTS} formatValue={fmt} />,
    );
    const bars = [...container.querySelectorAll<SVGRectElement>('[data-kind="value"]')];
    const height = (r: SVGRectElement) => Number(r.getAttribute('height'));
    // order: 100, 0, null, 250, 80 → heights must follow 250 > 100 > 80
    expect(height(bars[1])).toBeGreaterThan(height(bars[0])); // 250 > 100
    expect(height(bars[0])).toBeGreaterThan(height(bars[2])); // 100 > 80
    const zero = container.querySelector<SVGRectElement>('[data-kind="zero"]')!;
    expect(Number(zero.getAttribute('height'))).toBe(2);
  });

  it('renders a line variant with gaps at null points', () => {
    const { container } = render(
      <TimeSeriesChart label="Occupancy" points={POINTS} formatValue={fmt} variant="line" />,
    );
    // two non-null runs: [100,0] and [250,80] → two polylines
    expect(container.querySelectorAll('polyline')).toHaveLength(2);
    expect(container.querySelectorAll('[data-kind="null"]')).toHaveLength(1);
  });

  it('shows the no-screenings message when every point is null', () => {
    render(
      <TimeSeriesChart
        label="Revenue"
        points={[
          { date: '2026-04-01', value: null },
          { date: '2026-04-02', value: null },
        ]}
        formatValue={fmt}
      />,
    );
    expect(screen.getByText('No screenings in this period')).toBeInTheDocument();
    expect(screen.getByText('Dashed = no screenings')).toBeInTheDocument();
  });

  it('thins x labels on dense ranges', () => {
    const dense = Array.from({ length: 31 }, (_, i) => ({
      date: `2026-04-${String(i + 1).padStart(2, '0')}`,
      value: i,
    }));
    const { container } = render(
      <TimeSeriesChart label="Revenue" points={dense} formatValue={fmt} />,
    );
    const xLabels = [...container.querySelectorAll('svg text')].filter((t) =>
      /^\d{2}\/\d{2}$/.test(t.textContent ?? ''),
    );
    expect(xLabels.length).toBeLessThanOrEqual(8);
    expect(xLabels.length).toBeLessThan(31);
  });

  it('draws at the container width and thins x labels further on narrow screens', () => {
    let resize = (_width: number) => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resize = (width) =>
            callback(
              [{ contentRect: { width } } as ResizeObserverEntry],
              this as unknown as ResizeObserver,
            );
        }
        observe() {}
        disconnect() {}
      },
    );
    const month = Array.from({ length: 31 }, (_, i) => ({
      date: `2026-05-${String(i + 1).padStart(2, '0')}`,
      value: i,
    }));
    const { container } = render(
      <TimeSeriesChart label="Revenue" points={month} formatValue={fmt} />,
    );
    const chart = screen.getByRole('img', { name: /Revenue over 31 days/ });
    const xLabels = () =>
      [...container.querySelectorAll('svg text')].filter((t) =>
        /^\d{2}\/\d{2}$/.test(t.textContent ?? ''),
      ).length;

    act(() => resize(260));
    expect(chart).toHaveAttribute('viewBox', '0 0 260 220');
    const narrow = xLabels();
    expect(narrow).toBeGreaterThan(1);

    act(() => resize(900));
    expect(chart).toHaveAttribute('viewBox', '0 0 900 220');
    expect(xLabels()).toBeGreaterThan(narrow);
  });
});
