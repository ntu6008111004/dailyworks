import React, { useState } from 'react';
import { format } from 'date-fns';
import { th } from 'date-fns/locale';
import { BarChart3, Table2 } from 'lucide-react';
import { getStatusStyle } from '../utils/statusStyles';

// Charts drawn with plain HTML: they are bars, and this way no chart library
// (~100 KB) is downloaded before the first number shows.

const DONE_COLOR = getStatusStyle('เสร็จสิ้น').color;
const OPEN_COLOR = getStatusStyle('ยังไม่เริ่ม').color;

const Dot = ({ color }) => <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;

const Tooltip = ({ children, className = '' }) => (
  <span role="tooltip" className={`pointer-events-none invisible absolute z-20 w-max max-w-60 rounded-lg bg-slate-900 px-3 py-2 text-left text-xs text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 ${className}`}>
    {children}
  </span>
);

const percentLabel = ({ count, percent }) => (count > 0 && percent === 0 ? '<1%' : `${percent}%`);

/** The whole split into statuses, then every status with its number. */
export const StatusBreakdown = ({ summary, onSelect, columns = 'grid-cols-2 lg:grid-cols-4' }) => {
  const visible = summary.items.filter((item) => item.count > 0);
  const Row = onSelect ? 'button' : 'div';
  return (
    <div>
      <div
        role="img"
        aria-label={summary.items.map((item) => `${item.status} ${item.count} งาน ${percentLabel(item)}`).join(', ')}
        className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-slate-100"
      >
        {visible.map((item) => (
          <span key={item.status} title={`${item.status} ${item.count} งาน (${percentLabel(item)})`} className="h-full min-w-1" style={{ flexGrow: item.count, flexBasis: 0, backgroundColor: item.color }} />
        ))}
      </div>
      <div className={`mt-4 grid gap-2 ${columns}`}>
        {summary.items.map((item) => (
          <Row
            key={item.status}
            {...(onSelect ? { type: 'button', onClick: () => onSelect(item.status), 'aria-label': `ดูรายการงานสถานะ${item.status} ${item.count} งาน` } : {})}
            className={`rounded-xl border border-slate-200 px-3.5 py-3 text-left ${onSelect ? 'outline-none transition-colors hover:border-blue-400 hover:bg-blue-50/50 focus-visible:ring-4 focus-visible:ring-blue-500/20' : ''}`}
          >
            <span className="flex items-center gap-2 text-sm text-slate-600"><Dot color={item.color} />{item.status}</span>
            <span className="mt-1 flex items-baseline justify-between gap-2">
              <span className={`text-2xl font-semibold ${item.count === 0 ? 'text-slate-400' : 'text-slate-900'}`}>{item.count.toLocaleString()}</span>
              <span className="text-sm text-slate-500">{percentLabel(item)}</span>
            </span>
          </Row>
        ))}
      </div>
    </div>
  );
};

const formatMonth = (key, pattern) => format(new Date(`${key}-01T00:00:00`), pattern, { locale: th });

/** How much work started each month, and how much of it is finished. */
export const MonthlyTrend = ({ months }) => {
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...months.map((month) => month.total));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-4 text-sm text-slate-600">
          <span className="flex items-center gap-2"><Dot color={DONE_COLOR} />เสร็จสิ้น</span>
          <span className="flex items-center gap-2"><Dot color={OPEN_COLOR} />ยังไม่เสร็จ</span>
        </div>
        <button type="button" onClick={() => setShowTable((current) => !current)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50">
          {showTable ? <BarChart3 size={16} /> : <Table2 size={16} />}
          {showTable ? 'ดูเป็นกราฟ' : 'ดูเป็นตาราง'}
        </button>
      </div>
      {showTable ? (
        <div className="custom-scrollbar max-h-64 overflow-auto rounded-xl border border-slate-200">
          <table className="data-table">
            <thead><tr><th>เดือน</th><th className="num">เสร็จสิ้น</th><th className="num">ยังไม่เสร็จ</th><th className="num">รวม</th></tr></thead>
            <tbody>{[...months].reverse().map((month) => (
              <tr key={month.key}><td>{formatMonth(month.key, 'MMMM yyyy')}</td><td className="num">{month.done.toLocaleString()}</td><td className="num">{month.open.toLocaleString()}</td><td className="num font-semibold text-slate-900">{month.total.toLocaleString()}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-1 border-b border-slate-200 sm:gap-2">
          {months.map((month, index) => (
            <div key={month.key} className="flex min-w-0 flex-1 flex-col items-center">
              <div
                tabIndex={0}
                role="img"
                aria-label={`${formatMonth(month.key, 'MMMM yyyy')} เสร็จสิ้น ${month.done} ยังไม่เสร็จ ${month.open} รวม ${month.total} งาน`}
                className="group relative flex h-48 w-full flex-col items-center justify-end rounded-t-lg outline-none hover:bg-slate-50 focus-visible:bg-slate-50"
              >
                <span className={`mb-1 text-xs ${month.total === 0 ? 'text-slate-400' : 'font-medium text-slate-700'}`}>{month.total.toLocaleString()}</span>
                <span className="flex w-full max-w-6 flex-col justify-end gap-0.5 overflow-hidden rounded-t" style={{ height: `${(month.total / max) * 85}%` }}>
                  {month.open > 0 && <span style={{ flexGrow: month.open, flexBasis: 0, backgroundColor: OPEN_COLOR }} />}
                  {month.done > 0 && <span style={{ flexGrow: month.done, flexBasis: 0, backgroundColor: DONE_COLOR }} />}
                </span>
                <Tooltip className={`bottom-full mb-1 ${index < 2 ? 'left-0' : index > months.length - 3 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>
                  <span className="block font-semibold">{formatMonth(month.key, 'MMMM yyyy')}</span>
                  <span className="block">{month.done.toLocaleString()} เสร็จสิ้น</span>
                  <span className="block">{month.open.toLocaleString()} ยังไม่เสร็จ</span>
                </Tooltip>
              </div>
            </div>
          ))}
        </div>
      )}
      {!showTable && (
        <div className="mt-2 flex gap-1 sm:gap-2" aria-hidden="true">
          {months.map((month, index) => (
            <span key={month.key} className="min-w-0 flex-1 text-center text-xs leading-tight text-slate-500">
              {formatMonth(month.key, 'MMM')}
              {(index === 0 || month.key.endsWith('-01')) && <span className="block text-slate-400">{month.key.slice(0, 4)}</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const VISIBLE_PEOPLE = 8;

/** Unfinished work per person on one shared scale. */
export const WorkloadByPerson = ({ people, onSelect }) => {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? people : people.slice(0, VISIBLE_PEOPLE);
  const max = Math.max(1, ...people.map((person) => person.total));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
        {(people[0]?.segments || []).map((segment) => <span key={segment.status} className="flex items-center gap-2"><Dot color={segment.color} />{segment.status}</span>)}
      </div>
      <ul className={showAll ? 'custom-scrollbar max-h-96 overflow-y-auto' : ''}>
        {shown.map((person) => (
          <li key={person.name}>
            <button
              type="button"
              onClick={() => onSelect(person.name)}
              title={`${person.name}: ${person.segments.filter((segment) => segment.count > 0).map((segment) => `${segment.status} ${segment.count}`).join(', ')} — กดเพื่อดูเฉพาะคนนี้`}
              className="grid w-full grid-cols-[minmax(0,8.5rem)_1fr_2.5rem] items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-slate-50 focus-visible:ring-4 focus-visible:ring-blue-500/20"
            >
              <span className="truncate text-sm text-slate-700">{person.name}</span>
              <span className="flex h-3.5 gap-0.5 overflow-hidden rounded-r" style={{ width: `${(person.total / max) * 100}%` }}>
                {person.segments.filter((segment) => segment.count > 0).map((segment) => (
                  <span key={segment.status} className="h-full min-w-0.5" style={{ flexGrow: segment.count, flexBasis: 0, backgroundColor: segment.color }} />
                ))}
              </span>
              <span className="text-right text-sm font-semibold tabular-nums text-slate-900">{person.total.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ul>
      {people.length > VISIBLE_PEOPLE && (
        <button type="button" onClick={() => setShowAll((current) => !current)} className="mt-2 rounded-lg px-2 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50">
          {showAll ? 'แสดงเฉพาะ 8 คนแรก' : `ดูทั้งหมด ${people.length} คน`}
        </button>
      )}
    </div>
  );
};
