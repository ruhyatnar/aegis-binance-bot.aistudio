import { useMemo, useState } from 'react';
import type { Kline } from '../shared/apiTypes';

interface PriceChartProps {
  symbol: string;
  interval: string;
  klines: Kline[];
  fastPeriod?: number;
  slowPeriod?: number;
}

function calcEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function PriceChart({
  symbol,
  interval,
  klines,
  fastPeriod = 9,
  slowPeriod = 21,
}: PriceChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const visible = useMemo(() => klines.slice(-72), [klines]);

  const { minPrice, maxPrice, fastEma, slowEma } = useMemo(() => {
    if (visible.length === 0) {
      return { minPrice: 0, maxPrice: 1, fastEma: [] as number[], slowEma: [] as number[] };
    }
    const closes = visible.map((c) => c.close);
    const f = calcEma(closes, fastPeriod);
    const s = calcEma(closes, slowPeriod);
    let min = Infinity;
    let max = -Infinity;
    for (const c of visible) {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
    }
    const pad = Math.max((max - min) * 0.08, max * 0.0005);
    return { minPrice: min - pad, maxPrice: max + pad, fastEma: f, slowEma: s };
  }, [visible, fastPeriod, slowPeriod]);

  if (visible.length === 0) {
    return (
      <div className="flex h-72 items-center justify-center border border-[#1E2636] bg-[#121721] text-sm text-slate-400">
        Waiting for {symbol} {interval} kline stream...
      </div>
    );
  }

  const width = 820;
  const height = 276;
  const padLeft = 12;
  const padRight = 68;
  const padTop = 14;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yOf = (price: number) =>
    padTop + ((maxPrice - price) / Math.max(1e-9, maxPrice - minPrice)) * plotH;
  const stepX = plotW / Math.max(1, visible.length);
  const xOf = (idx: number) => padLeft + idx * stepX + stepX / 2;

  const buildPath = (series: number[]) =>
    series
      .map((val, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(idx).toFixed(1)} ${yOf(val).toFixed(1)}`)
      .join(' ');

  const activeCandle =
    hoverIdx !== null && visible[hoverIdx] ? visible[hoverIdx] : visible[visible.length - 1];
  const gridLevels = 4;

  return (
    <div className="rounded-lg border border-[#1E2636] bg-[#121721] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-display text-sm font-semibold text-slate-100">{symbol}</span>
          <span aria-hidden="true">·</span>
          <span>{interval} Candlesticks</span>
          <span aria-hidden="true">·</span>
          <span className="text-amber-400">EMA {fastPeriod}</span>
          <span aria-hidden="true">/</span>
          <span className="text-sky-400">EMA {slowPeriod}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono-num text-xs text-slate-300">
          <span>O {activeCandle.open.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
          <span>H {activeCandle.high.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
          <span>L {activeCandle.low.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
          <span
            className={
              activeCandle.close >= activeCandle.open ? 'text-emerald-400' : 'text-red-400'
            }
          >
            C {activeCandle.close.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </span>
          <span className="text-slate-400">Vol {activeCandle.volume.toFixed(2)}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full select-none"
        role="img"
        aria-label={`${symbol} candlestick price chart`}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal price grid */}
        {Array.from({ length: gridLevels + 1 }).map((_, idx) => {
          const frac = idx / gridLevels;
          const y = padTop + frac * plotH;
          const val = maxPrice - frac * (maxPrice - minPrice);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#1E2636"
                strokeWidth="1"
              />
              <text
                x={width - padRight + 6}
                y={y + 4}
                fill="#64748B"
                fontSize="10"
                className="font-mono-num"
              >
                {val >= 1000 ? val.toFixed(0) : val.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* Candles */}
        {visible.map((c, idx) => {
          const cx = xOf(idx);
          const up = c.close >= c.open;
          const color = up ? '#16A34A' : '#DC2626';
          const bodyTop = yOf(Math.max(c.open, c.close));
          const bodyBottom = yOf(Math.min(c.open, c.close));
          const bodyH = Math.max(1.5, bodyBottom - bodyTop);
          const candleW = Math.max(2.5, stepX * 0.62);

          return (
            <g
              key={c.openTime}
              onMouseEnter={() => setHoverIdx(idx)}
              className="cursor-crosshair"
            >
              <rect
                x={cx - stepX / 2}
                y={padTop}
                width={stepX}
                height={plotH}
                fill={hoverIdx === idx ? 'rgba(148, 163, 184, 0.06)' : 'transparent'}
              />
              <line
                x1={cx}
                x2={cx}
                y1={yOf(c.high)}
                y2={yOf(c.low)}
                stroke={color}
                strokeWidth="1.2"
              />
              <rect
                x={cx - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={color}
                rx="0.5"
              />
            </g>
          );
        })}

        {/* EMA overlays */}
        <path
          d={buildPath(slowEma)}
          fill="none"
          stroke="#38BDF8"
          strokeWidth="1.4"
          strokeOpacity="0.85"
        />
        <path
          d={buildPath(fastEma)}
          fill="none"
          stroke="#F59E0B"
          strokeWidth="1.6"
        />
      </svg>
    </div>
  );
}
