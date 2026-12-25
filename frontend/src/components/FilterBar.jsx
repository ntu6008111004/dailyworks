import React, { useState } from 'react';
import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';

/** One labelled filter. */
export const FilterField = ({ label, className = '', children }) => (
  <div className={`min-w-0 ${className}`}>
    <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
    {children}
  </div>
);

/**
 * The filter panel above every list. The search box gets its own row so it is
 * never squeezed by the filters, and on a phone the filters stay folded behind
 * one button that says how many are in use.
 */
export const FilterBar = ({ search, onSearch, searchPlaceholder = 'ค้นหา...', activeCount = 0, onClear, actions, children }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasSearch = typeof onSearch === 'function';
  const canClear = onClear && (activeCount > 0 || Boolean(search));
  return (
    <section aria-label="ตัวกรอง" className="panel p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        {hasSearch && (
          <div className="group relative min-w-0 flex-1 basis-40 sm:basis-64">
            <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-500" />
            <input
              type="text"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pl-11 pr-4 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
            />
          </div>
        )}
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((current) => !current)}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3 text-sm font-medium sm:hidden ${activeCount > 0 ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-700'}`}
        >
          <SlidersHorizontal size={16} />
          ตัวกรอง{activeCount > 0 ? ` (${activeCount})` : ''}
        </button>
        {canClear && (
          <button
            type="button"
            onClick={onClear}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-red-600 hover:bg-red-50 ${hasSearch ? '' : 'sm:hidden'}`}
          >
            <RotateCcw size={15} />
            ล้างตัวกรอง
          </button>
        )}
        {actions}
      </div>
      <div className={`${isExpanded ? 'mt-3 grid' : 'hidden'} grid-cols-2 items-end gap-3 sm:grid sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))] ${hasSearch ? 'sm:mt-3' : ''}`}>
        {children}
        {canClear && !hasSearch && (
          <button
            type="button"
            onClick={onClear}
            className="hidden min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium text-red-600 hover:bg-red-50 sm:inline-flex"
          >
            <RotateCcw size={15} />
            ล้างตัวกรอง
          </button>
        )}
      </div>
    </section>
  );
};
