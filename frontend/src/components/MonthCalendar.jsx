import React, { useState } from 'react';
import { format, isSameDay, isSameMonth, isToday } from 'date-fns';
import { th } from 'date-fns/locale';
import { X } from 'lucide-react';
import { StatusPill } from './StatusSelect';
import { getStatusStyle } from '../utils/statusStyles';

const DAY_NAMES = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

/** Colour key for the statuses that are actually on screen. */
export const StatusLegend = ({ statuses }) => (
  <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-600">
    {statuses.map((status) => (
      <span key={status} className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: getStatusStyle(status).color }} />{status}
      </span>
    ))}
  </div>
);

const DayPanel = ({ day, items, onItemClick, onClose, className = '' }) => (
  <section className={`border-t border-slate-200 p-4 ${className}`}>
    <div className="mb-2 flex items-center justify-between gap-3">
      <h4 className="font-semibold text-slate-900">{format(day, 'EEEEที่ d MMMM yyyy', { locale: th })} <span className="font-normal text-slate-500">· {items.length} งาน</span></h4>
      {onClose && <button type="button" onClick={onClose} aria-label="ปิดรายการของวันนี้" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>}
    </div>
    {items.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">ไม่มีงานในวันนี้</p> : (
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => onItemClick(item)} className="flex w-full items-start gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-slate-50">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-slate-900">{item.title}</span>
                {item.detail && <span className="line-clamp-2 text-sm text-slate-500">{item.detail}</span>}
              </span>
              <StatusPill status={item.status} />
            </button>
          </li>
        ))}
      </ul>
    )}
  </section>
);

/**
 * Month (or week) grid. A phone has no room for words in seven columns, so it
 * shows coloured dots and lists the tapped day underneath. On a computer the
 * day number and "+N" open the same list, so no work is ever hidden.
 *
 * getItems(day) returns [{ id, title, detail, status }].
 */
export const MonthCalendar = ({ days, baseDate, getItems, onItemClick, maxPerDay = 3, week = false }) => {
  const [selectedDay, setSelectedDay] = useState(null);
  // A day picked in another month is not on this grid any more.
  const picked = selectedDay && days.some((day) => isSameDay(day, selectedDay)) ? selectedDay : null;
  const phoneDay = picked || days.find((day) => isToday(day)) || days.find((day) => isSameMonth(day, baseDate));

  return (
    <div>
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
        {DAY_NAMES.map((name) => <div key={name} className="py-2 text-center text-sm font-medium text-slate-600">{name}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-px bg-slate-200">
        {days.map((day) => {
          const items = getItems(day);
          const dimmed = !week && !isSameMonth(day, baseDate);
          const today = isToday(day);
          const highlighted = picked && isSameDay(day, picked);
          const label = `${format(day, 'd MMMM', { locale: th })} มี ${items.length} งาน`;
          const numberClass = `flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-sm font-semibold ${today ? 'bg-blue-600 text-white' : dimmed ? 'text-slate-400' : 'text-slate-800'}`;
          return (
            <div key={day.toISOString()} className={`min-w-0 ${highlighted ? 'bg-blue-50' : dimmed ? 'bg-slate-50' : 'bg-white'}`}>
              <button type="button" aria-label={label} onClick={() => setSelectedDay(day)} className="flex min-h-16 w-full flex-col items-center gap-1.5 pt-1.5 sm:hidden">
                <span className={numberClass}>{format(day, 'd')}</span>
                <span className="flex max-w-9 flex-wrap justify-center gap-1">
                  {items.slice(0, 5).map((item) => <span key={item.id} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: getStatusStyle(item.status).color }} />)}
                  {items.length > 5 && <span className="text-xs leading-none text-slate-500">+</span>}
                </span>
              </button>

              <div className={`hidden p-1.5 sm:block ${week ? 'min-h-[300px]' : 'min-h-[112px]'} ${dimmed ? 'opacity-60' : ''}`}>
                <button type="button" aria-label={label} onClick={() => setSelectedDay(day)} className={`${numberClass} mb-1 ${today ? '' : 'hover:bg-slate-200'}`}>{format(day, 'd')}</button>
                <div className="space-y-1">
                  {items.slice(0, maxPerDay).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onItemClick(item)}
                      title={`${item.title}${item.detail ? ` — ${item.detail}` : ''} (${item.status})`}
                      className={`block w-full rounded border-l-4 px-1.5 py-0.5 text-left text-xs font-medium hover:brightness-95 ${week ? 'line-clamp-3 break-words' : 'truncate'} ${getStatusStyle(item.status).chip}`}
                    >
                      {item.title}
                    </button>
                  ))}
                  {items.length > maxPerDay && (
                    <button type="button" onClick={() => setSelectedDay(day)} className="w-full rounded px-1.5 py-0.5 text-left text-xs font-medium text-blue-700 hover:bg-blue-50">ดูอีก {items.length - maxPerDay} งาน</button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {phoneDay && <DayPanel day={phoneDay} items={getItems(phoneDay)} onItemClick={onItemClick} className="sm:hidden" />}
      {picked && <DayPanel day={picked} items={getItems(picked)} onItemClick={onItemClick} onClose={() => setSelectedDay(null)} className="hidden sm:block" />}
    </div>
  );
};
