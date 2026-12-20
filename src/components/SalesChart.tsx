import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { CurrencyCode } from '../types/models';
import { formatCompactNumber, formatCurrency } from '../utils/formatters';

export interface ChartBucket {
  label: string;
  sales: number;
  expenses: number;
}

interface SalesChartProps {
  data: ChartBucket[];
  currency: CurrencyCode;
}

export const SalesChart: React.FC<SalesChartProps> = ({ data, currency }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-48 sm:h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center dark:border-slate-800 dark:bg-[#0E1729]/60">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <BarChart3 className="h-5 w-5" />
        </span>
        <p className="mt-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          No chart data for this date range
        </p>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          Record a sale or expense to see revenue versus spending trends.
        </p>
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.sales, d.expenses)));
  const activeBucket = hoveredIdx !== null ? data[hoveredIdx] : data[data.length - 1];

  const chartHeight = 176;
  const barGroupWidth = Math.max(38, Math.floor(640 / Math.max(data.length, 1)));
  const svgWidth = Math.max(500, data.length * barGroupWidth + 48);

  return (
    <div className="w-full space-y-2.5">
      <div className="flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 dark:bg-teal-400" />
            Sales Revenue
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#0F2544] dark:bg-sky-400" />
            Expenses
          </span>
        </div>

        {activeBucket && (
          <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 tabular-nums dark:border-slate-700/80 dark:bg-[#0E1729] dark:text-slate-300">
            <span className="font-semibold text-[#0F2544] dark:text-slate-100">
              {activeBucket.label}
            </span>
            <span className="text-teal-700 dark:text-teal-400">
              S: {formatCurrency(activeBucket.sales, currency)}
            </span>
            <span className="text-slate-600 dark:text-sky-300">
              E: {formatCurrency(activeBucket.expenses, currency)}
            </span>
          </div>
        )}
      </div>

      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${svgWidth} ${chartHeight + 36}`}
          className="h-48 w-full min-w-[420px] sm:h-56"
          role="img"
          aria-label="Sales and expenses performance chart"
        >
          <defs>
            <linearGradient id="ppSalesBarLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#14b8a6" />
              <stop offset="100%" stopColor="#0d9488" />
            </linearGradient>
            <linearGradient id="ppExpBarLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1e4378" />
              <stop offset="100%" stopColor="#0f2544" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((step) => {
            const y = chartHeight - step * (chartHeight - 16) + 8;
            const val = maxVal * step;
            return (
              <g key={step}>
                <line
                  x1={44}
                  x2={svgWidth - 12}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200/90 dark:stroke-slate-700/70"
                  strokeDasharray={step === 0 ? undefined : '3 3'}
                />
                <text
                  x={38}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {formatCompactNumber(val)}
                </text>
              </g>
            );
          })}

          {data.map((bucket, idx) => {
            const slotWidth = (svgWidth - 70) / data.length;
            const xBase = 54 + idx * slotWidth;
            const barWidth = Math.min(20, Math.max(8, slotWidth * 0.28));
            const salesHeight = (bucket.sales / maxVal) * (chartHeight - 16);
            const expHeight = (bucket.expenses / maxVal) * (chartHeight - 16);
            const baseY = chartHeight + 8;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={bucket.label}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(isHovered ? null : idx)}
                className="cursor-pointer"
              >
                <rect
                  x={xBase - 5}
                  y={8}
                  width={barWidth * 2 + 14}
                  height={chartHeight}
                  rx={6}
                  className={
                    isHovered
                      ? 'fill-teal-50/80 dark:fill-slate-800/80 transition-colors'
                      : 'fill-transparent'
                  }
                />
                <rect
                  x={xBase}
                  y={baseY - salesHeight}
                  width={barWidth}
                  height={Math.max(salesHeight, bucket.sales > 0 ? 3 : 0)}
                  rx={4}
                  fill="url(#ppSalesBarLight)"
                  className="dark:fill-teal-400 transition-opacity"
                  opacity={hoveredIdx === null || isHovered ? 1 : 0.6}
                />
                <rect
                  x={xBase + barWidth + 4}
                  y={baseY - expHeight}
                  width={barWidth}
                  height={Math.max(expHeight, bucket.expenses > 0 ? 3 : 0)}
                  rx={4}
                  fill="url(#ppExpBarLight)"
                  className="dark:fill-sky-400 transition-opacity"
                  opacity={hoveredIdx === null || isHovered ? 1 : 0.6}
                />
                <text
                  x={xBase + barWidth + 2}
                  y={chartHeight + 26}
                  textAnchor="middle"
                  className={`text-[10px] ${
                    isHovered
                      ? 'fill-[#0F2544] dark:fill-slate-100 font-semibold'
                      : 'fill-slate-500 dark:fill-slate-400'
                  }`}
                >
                  {bucket.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
