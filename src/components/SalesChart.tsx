import React, { useState } from 'react';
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
      <div className="flex h-52 sm:h-60 items-center justify-center text-sm text-slate-400 dark:text-slate-500">
        No transactions recorded for this period yet.
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.sales, d.expenses))
  );

  const chartHeight = 180;
  const barGroupWidth = Math.max(36, Math.floor(640 / Math.max(data.length, 1)));
  const svgWidth = Math.max(520, data.length * barGroupWidth + 48);

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-col gap-1.5 text-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#0D9488] dark:bg-teal-400" />
            Sales Revenue
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#0F2544] dark:bg-sky-400" />
            Expenses
          </span>
        </div>
        {hoveredIdx !== null && data[hoveredIdx] && (
          <div className="font-mono text-[11px] sm:text-xs text-slate-700 tabular-nums dark:text-slate-300">
            <span className="font-semibold text-[#0F2544] dark:text-slate-100">
              {data[hoveredIdx].label}:
            </span>{' '}
            Sales {formatCurrency(data[hoveredIdx].sales, currency)} · Expenses{' '}
            {formatCurrency(data[hoveredIdx].expenses, currency)}
          </div>
        )}
      </div>

      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${svgWidth} ${chartHeight + 36}`}
          className="h-52 w-full min-w-[440px] sm:h-60"
          role="img"
          aria-label="Sales and expenses performance chart"
        >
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
                  className="stroke-slate-200 dark:stroke-slate-700/80"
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
            const barWidth = Math.min(18, Math.max(7, slotWidth * 0.28));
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
                {isHovered && (
                  <rect
                    x={xBase - 4}
                    y={8}
                    width={barWidth * 2 + 12}
                    height={chartHeight}
                    rx={4}
                    className="fill-slate-100 dark:fill-slate-800/80"
                  />
                )}
                <rect
                  x={xBase}
                  y={baseY - salesHeight}
                  width={barWidth}
                  height={Math.max(salesHeight, bucket.sales > 0 ? 2 : 0)}
                  rx={3}
                  className="fill-[#0D9488] dark:fill-teal-400"
                />
                <rect
                  x={xBase + barWidth + 4}
                  y={baseY - expHeight}
                  width={barWidth}
                  height={Math.max(expHeight, bucket.expenses > 0 ? 2 : 0)}
                  rx={3}
                  className="fill-[#0F2544] dark:fill-sky-400"
                />
                <text
                  x={xBase + barWidth + 2}
                  y={chartHeight + 26}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px]"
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
