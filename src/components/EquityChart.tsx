import type { BacktestEquityPoint } from '../shared/apiTypes';

interface EquityChartProps {
  points: BacktestEquityPoint[];
  initialEquity: number;
}

export function EquityChart({ points, initialEquity }: EquityChartProps) {
  if (points.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-lg border border-[#1E2636] bg-[#121721] text-sm text-slate-400">
        Run a backtest to plot the equity curve and drawdown profile.
      </div>
    );
  }

  const width = 820;
  const height = 240;
  const padLeft = 14;
  const padRight = 68;
  const padTop = 16;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const equities = points.map((p) => p.equity);
  const minEq = Math.min(initialEquity, ...equities);
  const maxEq = Math.max(initialEquity, ...equities);
  const span = Math.max(maxEq - minEq, initialEquity * 0.005);
  const yMin = minEq - span * 0.1;
  const yMax = maxEq + span * 0.1;

  const xOf = (i: number) =>
    padLeft + (i / Math.max(1, points.length - 1)) * plotW;
  const yOf = (eq: number) =>
    padTop + ((yMax - eq) / Math.max(1e-9, yMax - yMin)) * plotH;

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(idx).toFixed(1)} ${yOf(p.equity).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${xOf(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(
    1
  )} L ${padLeft} ${(padTop + plotH).toFixed(1)} Z`;

  const lastEquity = points[points.length - 1].equity;
  const isPositive = lastEquity >= initialEquity;
  const strokeColor = isPositive ? '#16A34A' : '#DC2626';

  return (
    <div className="rounded-lg border border-[#1E2636] bg-[#121721] p-4">
      <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
        <span className="font-display text-sm font-semibold text-slate-100">
          Equity Curve (USDT)
        </span>
        <span className="font-mono-num text-slate-300">
          Start ${initialEquity.toLocaleString()} · End ${lastEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-56 w-full"
        role="img"
        aria-label="Backtest equity curve"
      >
        <defs>
          <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + frac * plotH;
          const val = yMax - frac * (yMax - yMin);
          return (
            <g key={frac}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#1E2636" />
              <text
                x={width - padRight + 6}
                y={y + 4}
                fill="#64748B"
                fontSize="10"
                className="font-mono-num"
              >
                ${val.toFixed(0)}
              </text>
            </g>
          );
        })}

        {/* Baseline initial equity */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={yOf(initialEquity)}
          y2={yOf(initialEquity)}
          stroke="#475569"
          strokeDasharray="4 4"
        />

        <path d={areaPath} fill="url(#eqFill)" />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2" />
      </svg>
    </div>
  );
}
