import React, { useState } from 'react';
import {
  format, startOfMonth, endOfMonth, addMonths, subMonths,
  startOfWeek, endOfWeek, eachDayOfInterval, isSameDay, isSameMonth,
} from 'date-fns';
import { th } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { apiService } from '../services/api';
import { BRIEFING_STATUSES, normalizeBriefingStatus } from '../utils/briefingStatus';
import { MonthCalendar, StatusLegend } from './MonthCalendar';

const OVERDUE = 'เกินกำหนด';

export const BriefingTimeline = ({ briefings, onBriefingClick }) => {
  const [baseDate, setBaseDate] = useState(new Date());
  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(baseDate), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(baseDate), { weekStartsOn: 0 }),
  });

  const items = briefings.filter((briefing) => briefing.DueDate && !Number.isNaN(new Date(briefing.DueDate).getTime())).map((briefing) => ({
    id: briefing.ID,
    due: new Date(briefing.DueDate),
    title: briefing.Title || briefing.Detail,
    detail: `${briefing.RunningID}${briefing.Title ? ` · ${briefing.Detail}` : ''}`,
    status: apiService.isBriefingOverdue(briefing) ? OVERDUE : normalizeBriefingStatus(briefing.Status),
    briefing,
  }));
  const inMonth = new Set(items.filter((item) => isSameMonth(item.due, baseDate)).map((item) => item.status));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-slate-800">ปฏิทินกำหนดส่งงานบรีฟ</h3>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => setBaseDate(subMonths(baseDate, 1))} className="rounded-lg p-2.5 text-slate-600 hover:bg-slate-100"><ChevronLeft size={18} /></button>
          <span className="min-w-[140px] text-center font-semibold text-slate-800">{format(baseDate, 'MMMM yyyy', { locale: th })}</span>
          <button type="button" aria-label="เดือนถัดไป" onClick={() => setBaseDate(addMonths(baseDate, 1))} className="rounded-lg p-2.5 text-slate-600 hover:bg-slate-100"><ChevronRight size={18} /></button>
          <button type="button" onClick={() => setBaseDate(new Date())} className="ml-1 rounded-lg px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50">เดือนนี้</button>
        </div>
      </div>
      <StatusLegend statuses={[OVERDUE, ...BRIEFING_STATUSES].filter((status) => inMonth.has(status))} />
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <MonthCalendar
          days={days}
          baseDate={baseDate}
          getItems={(day) => items.filter((item) => isSameDay(item.due, day))}
          onItemClick={(item) => onBriefingClick(item.briefing)}
        />
      </div>
    </div>
  );
};
