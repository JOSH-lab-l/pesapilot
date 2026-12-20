import React from 'react';
import type { DateRangeFilter } from '../types/models';
import { toLocalDateInputValue } from '../utils/formatters';

interface DateRangeControlProps {
  value: DateRangeFilter;
  onChange: (next: DateRangeFilter) => void;
}

const PRESETS: { id: DateRangeFilter['preset']; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'month', label: 'Month' },
  { id: 'all', label: 'All' },
  { id: 'custom', label: 'Custom' },
];

export const DateRangeControl: React.FC<DateRangeControlProps> = ({ value, onChange }) => {
  const handlePreset = (preset: DateRangeFilter['preset']) => {
    const today = toLocalDateInputValue();
    onChange({
      preset,
      startDate: value.startDate || today,
      endDate: value.endDate || today,
    });
  };

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700/80 dark:bg-[#0E1729]">
        {PRESETS.map((p) => {
          const active = value.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePreset(p.id)}
              aria-pressed={active}
              className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all sm:px-3 sm:text-xs ${
                active
                  ? 'bg-white text-[#0F2544] shadow-xs dark:bg-[#1E2E4A] dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {value.preset === 'custom' && (
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Start date"
            value={value.startDate}
            onChange={(e) => onChange({ ...value, startDate: e.target.value })}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100"
          />
          <span className="text-xs text-slate-400 dark:text-slate-500">to</span>
          <input
            type="date"
            aria-label="End date"
            value={value.endDate}
            onChange={(e) => onChange({ ...value, endDate: e.target.value })}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100"
          />
        </div>
      )}
    </div>
  );
};
