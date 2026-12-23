/** Colours and Chart.js options shared by every dashboard chart. Brand: the coral of the sign-in page. */
export const PB_COLORS = {
  brand: '#ff4742',
  brandDeep: '#e2331f',
  brandSoft: 'rgba(255, 71, 66, 0.14)',
  male: '#3b82f6',
  maleSoft: 'rgba(59, 130, 246, 0.14)',
  female: '#ec4899',
  femaleSoft: 'rgba(236, 72, 153, 0.14)',
  green: '#10b981',
  amber: '#f59e0b',
  red: '#ef4444',
  slate: '#94a3b8',
  sky: '#0ea5e9',
  violet: '#8b5cf6',
  teal: '#14b8a6',
  orange: '#f97316',
  grid: 'rgba(148, 163, 184, 0.18)',
  text: '#64748b',
};

type Fmt = (v: any) => string;

const intTick: Fmt = (v: any) => (Number.isInteger(v) ? Number(v).toLocaleString('en-IN') : '');

/** Line / bar charts with x categories and a numeric y axis. */
export function axisOptions(opts: { legend?: boolean; format?: Fmt; autoSkip?: boolean; stacked?: boolean } = {}): any {
  const format = opts.format || intTick;
  const autoSkip = opts.autoSkip !== false;
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: !!opts.legend, position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, color: PB_COLORS.text } },
      tooltip: opts.format ? { callbacks: { label: (ctx: any) => ` ${ctx.dataset.label}: ${format(ctx.parsed.y)}` } } : {},
    },
    scales: {
      x: { stacked: !!opts.stacked, grid: { display: false }, ticks: { color: PB_COLORS.text, maxRotation: 0, autoSkip, maxTicksLimit: autoSkip ? 12 : undefined } },
      y: { stacked: !!opts.stacked, beginAtZero: true, grid: { color: PB_COLORS.grid }, border: { display: false }, ticks: { color: PB_COLORS.text, callback: format } },
    },
  };
}

/** Horizontal bars: category labels on y, every label shown. */
export function horizontalOptions(): any {
  return {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: 'y',
    plugins: { legend: { display: false } },
    scales: {
      x: { beginAtZero: true, grid: { color: PB_COLORS.grid }, border: { display: false }, ticks: { color: PB_COLORS.text, precision: 0 } },
      y: { grid: { display: false }, ticks: { color: PB_COLORS.text, autoSkip: false } },
    },
  };
}

/** One smooth line series (area when `fill`), never dipping below zero between points. */
export function lineDataset(label: string, data: number[], color: string, fill: string | false = false): any {
  return {
    label,
    data,
    borderColor: color,
    backgroundColor: fill || color,
    fill: !!fill,
    tension: 0.3,
    cubicInterpolationMode: 'monotone',
    borderWidth: 2,
    pointRadius: data.length > 40 ? 0 : 3,
    pointHoverRadius: 5,
  };
}

export function barDataset(label: string, data: number[], color: string | string[], thickness = 40): any {
  return { label, data, backgroundColor: color, borderRadius: 7, maxBarThickness: thickness };
}

export const hasData = (datasets: any[] | undefined): boolean =>
  (datasets || []).some((d: any) => (d.data || []).some((v: number) => Number(v) > 0));
