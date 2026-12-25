import React, { useEffect, useMemo, useState } from 'react';
import { X, Calendar } from 'lucide-react';
import { format } from 'date-fns';
import th from 'date-fns/locale/th';
import { apiService } from '../services/api';
import { Pagination } from './Pagination';
import { StatusPill } from './StatusSelect';

export const StatusTasksModal = ({ isOpen, onClose, status, tasks, userRole }) => {
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const totalPages = Math.ceil((tasks?.length || 0) / itemsPerPage);
  
  const paginatedTasks = useMemo(() => {
    if (!tasks) return [];
    const start = (currentPage - 1) * itemsPerPage;
    return tasks.slice(start, start + itemsPerPage);
  }, [tasks, currentPage]);

  // The dashboard only loads the small columns it counts with; the detail
  // text of the 10 rows on this page is fetched when the page is shown.
  const [details, setDetails] = useState({});
  useEffect(() => {
    if (!isOpen) return undefined;
    const missing = paginatedTasks
      .filter(t => t.Detail === undefined && !details[t.ID])
      .map(t => t.ID);
    if (missing.length === 0) return undefined;
    let alive = true;
    apiService.getTaskSummariesByIds(missing)
      .then(rows => {
        if (!alive) return;
        setDetails(prev => ({ ...prev, ...Object.fromEntries((rows || []).map(r => [r.ID, r])) }));
      })
      .catch(error => console.warn('[StatusTasksModal] details failed', error));
    return () => { alive = false; };
  }, [isOpen, paginatedTasks, details]);

  const shownTasks = useMemo(
    () => paginatedTasks.map(t => (details[t.ID] ? { ...t, ...details[t.ID] } : t)),
    [paginatedTasks, details],
  );

  const groupedTasks = useMemo(() => {
    if (!shownTasks || shownTasks.length === 0) return {};

    // For Staff, or if viewing a single user filter, don't group, just use 'งานของคุณ'
    if (userRole === 'Staff') {
      return { 'งานของคุณ': shownTasks };
    }

    // For Head / Admin / HR seeing multiple people, group by StaffName
    const groups = {};
    shownTasks.forEach(t => {
      const name = t.StaffName || 'ไม่ระบุชื่อ';
      if (!groups[name]) groups[name] = [];
      groups[name].push(t);
    });
    
    // Sort names alphabetically
    return Object.keys(groups).sort().reduce((acc, key) => {
      acc[key] = groups[key];
      return acc;
    }, {});
  }, [shownTasks, userRole]);

  if (!isOpen) return null;

  const showNames = userRole !== 'Staff';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label={`รายการงาน: ${status}`}>
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-xl font-bold text-slate-900">
            รายการงาน: {status}
            <span className="text-base font-normal text-slate-500">{tasks.length.toLocaleString()} งาน</span>
          </h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="rounded-xl p-2.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <X size={20} />
          </button>
        </div>

        <div className="custom-scrollbar flex-1 overflow-y-auto px-5">
          {tasks.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center text-slate-500">
              <Calendar size={32} className="mb-3 text-slate-300" />
              <p>ไม่มีงานในสถานะนี้</p>
            </div>
          ) : Object.entries(groupedTasks).map(([employee, empTasks]) => (
            <section key={employee}>
              {showNames && (
                <h3 className="sticky top-0 z-10 -mx-5 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-2 text-sm font-semibold text-slate-800">
                  {employee}
                  <span className="font-normal text-slate-500">{empTasks.length} งานในหน้านี้</span>
                </h3>
              )}
              <ul className="divide-y divide-slate-100">
                {empTasks.map(task => (
                  <li key={task.ID} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:gap-5">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">{task.Detail === undefined ? '…' : (task.CustomFields?.Project || 'ทั่วไป')}</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-slate-600" title={task.Detail}>
                        {task.Detail === undefined ? 'กำลังโหลด…' : task.Detail}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 sm:w-64 sm:justify-end">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-600">
                        <Calendar size={14} className="text-slate-400" />
                        {task.DueDate ? `ส่ง ${format(new Date(task.DueDate), 'd MMM yyyy', { locale: th })}` : 'ไม่มีกำหนดส่ง'}
                      </span>
                      <StatusPill status={task.Status} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {tasks.length > 0 && (
          <div className="border-t border-slate-200 px-5 py-3">
            <Pagination currentPage={currentPage} totalPages={totalPages} totalCount={tasks.length} pageSize={itemsPerPage} onPageChange={setCurrentPage} />
          </div>
        )}
      </div>
    </div>
  );
};
