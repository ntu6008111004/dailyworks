import React from 'react';

/** A count that also filters the list below when pressed. */
export const FilterTile = ({ label, value, color, active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={`flex min-h-[52px] items-center gap-2.5 rounded-xl border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-4 focus-visible:ring-blue-500/20 ${active ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}
  >
    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
    <span className={`min-w-0 flex-1 text-sm leading-tight ${active ? 'font-semibold text-blue-900' : 'text-slate-600'}`}>{label}</span>
    <span className={`shrink-0 text-lg font-semibold ${value === 0 ? 'text-slate-400' : 'text-slate-900'}`}>{value.toLocaleString()}</span>
  </button>
);

export const FilterTileGrid = ({ children }) => (
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(165px,1fr))]">{children}</div>
);
