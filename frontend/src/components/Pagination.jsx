import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CustomSelect } from './CustomSelect';

const getPageItems = (currentPage, totalPages) => {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const middle = [currentPage - 1, currentPage, currentPage + 1].filter((page) => page > 1 && page < totalPages);
  return [
    1,
    ...(middle[0] > 2 ? ['gap-start'] : []),
    ...middle,
    ...(middle[middle.length - 1] < totalPages - 1 ? ['gap-end'] : []),
    totalPages,
  ];
};

const ARROW = 'inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30';

/** "แสดง 1–10 จาก 60" plus page buttons; page size is optional. */
export const Pagination = ({ currentPage, totalPages, totalCount, pageSize, onPageChange, onPrefetchPage, pageSizeOptions, onPageSizeChange }) => {
  if (totalCount === 0) return null;
  const first = (currentPage - 1) * pageSize + 1;
  const last = Math.min(currentPage * pageSize, totalCount);
  return (
    <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-slate-600">
        <p>แสดง <b className="font-semibold text-slate-900">{first.toLocaleString()}–{last.toLocaleString()}</b> จาก <b className="font-semibold text-slate-900">{totalCount.toLocaleString()}</b> รายการ</p>
        {pageSizeOptions && (
          <CustomSelect
            value={pageSize}
            onChange={onPageSizeChange}
            options={pageSizeOptions.map((size) => ({ value: size, label: `${size} รายการ/หน้า` }))}
            ariaLabel="จำนวนต่อหน้า"
            className="w-40"
          />
        )}
      </div>
      {totalPages > 1 && (
        <nav aria-label="เปลี่ยนหน้า" className="flex items-center gap-0.5">
          <button type="button" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage <= 1} aria-label="หน้าก่อนหน้า" className={ARROW}><ChevronLeft size={18} /></button>
          {getPageItems(currentPage, totalPages).map((page) => (typeof page === 'string' ? (
            <span key={page} className="px-1 text-slate-400">…</span>
          ) : (
            <button
              key={page}
              type="button"
              onClick={() => onPageChange(page)}
              aria-current={page === currentPage ? 'page' : undefined}
              className={`h-10 min-w-10 rounded-lg px-2 text-sm font-medium transition-colors ${page === currentPage ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {page}
            </button>
          )))}
          <button type="button" onClick={() => onPageChange(currentPage + 1)} onMouseEnter={() => onPrefetchPage?.(currentPage + 1)} disabled={currentPage >= totalPages} aria-label="หน้าถัดไป" className={ARROW}><ChevronRight size={18} /></button>
        </nav>
      )}
    </div>
  );
};
