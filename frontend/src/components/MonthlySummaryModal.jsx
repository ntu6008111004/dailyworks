import React, { useState, useMemo } from 'react';
import { X, Copy, CheckCircle } from 'lucide-react';
import { format } from 'date-fns';
import th from 'date-fns/locale/th';
import { useAuth } from '../context/AuthContext';
import { CustomSelect } from './CustomSelect';
import { StatusBreakdown } from './StatusCharts';
import { summarizeStatuses } from '../utils/dashboardStats';
import { getStatusStyle } from '../utils/statusStyles';

const monthKeyOf = (value) => (typeof value === 'string' && /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : '');

// Every month from the oldest task to the newest, plus the last 12 so an
// empty month can still be opened.
function buildMonthOptions(tasks) {
  const now = new Date();
  const keys = new Set(Array.from({ length: 12 }, (_, back) => format(new Date(now.getFullYear(), now.getMonth() - back, 1), 'yyyy-MM')));
  tasks.forEach((task) => [task.StartDate, task.DueDate].map(monthKeyOf).filter(Boolean).forEach((key) => keys.add(key)));
  return [...keys].sort().reverse().map((key) => ({ value: key, label: format(new Date(`${key}-01T00:00:00`), 'MMMM yyyy', { locale: th }) }));
}

export const MonthlySummaryModal = ({ isOpen, onClose, tasks, user, closeOnOutsideClick = true }) => {
  const { getPositionName } = useAuth();
  const [monthStr, setMonthStr] = useState(format(new Date(), 'yyyy-MM'));
  const [copied, setCopied] = useState(false);
  const [showFullDetail, setShowFullDetail] = useState(true);

  // Filter tasks that belong to this month
  const activeTasks = useMemo(() => {
    if (!isOpen) return [];
    return tasks.filter(t => {
      const currentUserId = String(user?.ID || user?.id || '');
      const tUserId = String(t.UserID || '');
      if (tUserId !== currentUserId) return false;

      try {
        let taskStartMonth = '';
        let taskDueMonth = '';

        if (typeof t.StartDate === 'string' && t.StartDate.length >= 7) {
          taskStartMonth = t.StartDate.substring(0, 7);
        } else if (t.StartDate instanceof Date) {
          taskStartMonth = format(t.StartDate, 'yyyy-MM');
        }

        if (typeof t.DueDate === 'string' && t.DueDate.length >= 7) {
          taskDueMonth = t.DueDate.substring(0, 7);
        } else if (t.DueDate instanceof Date) {
          taskDueMonth = format(t.DueDate, 'yyyy-MM');
        }

        // Case 1: Both dates exist — check if month falls within the range
        if (taskStartMonth && taskDueMonth) {
          return monthStr >= taskStartMonth && monthStr <= taskDueMonth;
        }
        // Case 2: Only StartDate — match if it's in the selected month
        if (taskStartMonth && !taskDueMonth) {
          return taskStartMonth === monthStr;
        }
        // Case 3: Only DueDate — match if it's in the selected month
        if (!taskStartMonth && taskDueMonth) {
          return taskDueMonth === monthStr;
        }
        // Case 4: No dates at all — fallback to CreatedAt month
        if (t.CreatedAt) {
          const createdMonth = typeof t.CreatedAt === 'string'
            ? t.CreatedAt.substring(0, 7)
            : format(new Date(t.CreatedAt), 'yyyy-MM');
          return createdMonth === monthStr;
        }
        return false;
      } catch {
        return false;
      }
    });
  }, [tasks, user, monthStr, isOpen]);

  const summary = useMemo(() => summarizeStatuses(activeTasks), [activeTasks]);
  const monthOptions = useMemo(() => (isOpen ? buildMonthOptions(tasks) : []), [tasks, isOpen]);

  const summaryText = useMemo(() => {
    if (!isOpen) return '';
    try {
      const posId = user?.Position || user?.CustomFields?.Position;
      const positionName = getPositionName(posId);

      let text = `ชื่อ: ${user?.Name || '-'}\n`;
      text += `ตำแหน่ง: ${positionName || '-'}\n`;
      text += `สรุปผลการปฏิบัติงาน\nประจำเดือน ${format(new Date(monthStr + '-01'), 'MMMM yyyy', { locale: th })}\n\n`;
      
      if (activeTasks.length === 0) {
        return text + "- ไม่มีข้อมูลงานในเดือนนี้ -";
      }

      text += `📊 มีงานทั้งหมดจำนวน ${activeTasks.length} งาน\n\n`;

      const grouped = {};
      activeTasks.forEach(t => {
        if (!grouped[t.Status]) grouped[t.Status] = [];
        grouped[t.Status].push(t);
      });

      const statusOrder = ['เสร็จสิ้น', 'กำลังทำ', 'รอตรวจ', 'ยังไม่เริ่ม'];
      
      statusOrder.forEach(status => {
        if (grouped[status] && grouped[status].length > 0) {
          text += `📌 ${status} (${grouped[status].length} งาน):\n`;
          grouped[status].forEach((t, i) => {
            const projectStr = t.CustomFields?.Project ? `[${t.CustomFields.Project}] ` : '';
            const detailStr = (showFullDetail && user?.Permissions?.showFullTaskDetail !== false) ? t.Detail : '';
            text += `  ${i + 1}. ${projectStr}${detailStr}\n`;
          });
          text += '\n';
        }
      });

      return text.trim();
    } catch {
      return '';
    }
  }, [activeTasks, monthStr, user, getPositionName, isOpen, showFullDetail]);

  if (!isOpen) return null;

  const handleBackdropClick = (e) => {
    if (closeOnOutsideClick && e.target === e.currentTarget) {
      onClose();
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(summaryText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div 
      className="ios-glass-overlay p-4 sm:p-6 !z-[60]"
      onClick={handleBackdropClick}
    >
      <div className="ios-soft-card w-full max-w-5xl flex flex-col max-h-full relative shadow-2xl" onClick={e => e.stopPropagation()}>
        {/* Accent Line */}
        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500" />

        <div className="px-5 py-4 sm:px-8 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-xl font-bold text-slate-900">สรุปผลงานรายเดือน</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="p-2.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all">
            <X size={22} />
          </button>
        </div>

        <div className="p-5 sm:p-8 overflow-y-auto flex-1 flex flex-col lg:flex-row gap-6 lg:gap-8 custom-scrollbar">
          {/* Left Column: Month Selector & Status split */}
          <div className="w-full lg:w-4/12 space-y-6">
            <CustomSelect label="เดือนที่ต้องการสรุป" value={monthStr} onChange={setMonthStr} options={monthOptions} />
            <div>
              <p className="text-3xl font-bold text-slate-900">{summary.total.toLocaleString()} <span className="text-base font-normal text-slate-500">งาน{summary.total > 0 && ` · เสร็จแล้ว ${summary.donePercent}%`}</span></p>
              <div className="mt-3"><StatusBreakdown summary={summary} columns="grid-cols-2" /></div>
            </div>
          </div>

          {/* Right Column: Text Preview */}
          <div className="w-full lg:w-8/12 flex flex-col min-h-[320px]">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-700">ตัวอย่างข้อความรายงาน</h3>
                <button 
                  onClick={() => setShowFullDetail(!showFullDetail)}
                  className={`text-xs font-medium px-3 py-1.5 rounded-full transition-all flex items-center gap-2 border ${
                    showFullDetail 
                      ? 'bg-sky-500/10 text-sky-600 border-sky-200' 
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                  }`}
                >
                  <div className={`w-1.5 h-1.5 rounded-full ${showFullDetail ? 'bg-sky-500' : 'bg-slate-300'}`} />
                  {showFullDetail ? 'ซ่อนรายละเอียด' : 'แสดงรายละเอียด'}
                </button>
              </div>
              <button 
                onClick={handleCopy} 
                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white rounded-xl transition-all ${
                  copied ? 'bg-emerald-500 scale-95' : 'bg-sky-600 hover:bg-sky-700 active:scale-95'
                }`}
              >
                {copied ? <CheckCircle size={16} /> : <Copy size={16} />}
                {copied ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ'}
              </button>
            </div>
            <div className="w-full flex-1 px-5 py-4 bg-slate-50 border border-slate-200 rounded-xl whitespace-pre-wrap text-sm text-slate-800 overflow-y-auto custom-scrollbar">
              <div className="font-medium mb-6">
                ชื่อ: {user?.Name || '-'}<br />
                ตำแหน่ง: {getPositionName(user?.Position || user?.CustomFields?.Position) || '-'}<br />
                สรุปผลการปฏิบัติงาน<br />
                ประจำเดือน {format(new Date(monthStr + '-01'), 'MMMM yyyy', { locale: th })}
                <div className="mt-2 font-semibold text-slate-900">📊 มีงานทั้งหมดจำนวน {activeTasks.length} งาน</div>
              </div>

              <div className="space-y-6">
                {(() => {
                  const grouped = {};
                  activeTasks.forEach(t => {
                    if (!grouped[t.Status]) grouped[t.Status] = [];
                    grouped[t.Status].push(t);
                  });
                  const statusOrder = ['เสร็จสิ้น', 'กำลังทำ', 'รอตรวจ', 'ยังไม่เริ่ม'];
                  
                  return statusOrder.map(status => {
                    if (!grouped[status] || grouped[status].length === 0) return null;
                    return (
                      <div key={status} className="space-y-2">
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getStatusStyle(status).color }} />
                          📌 {status} ({grouped[status].length} งาน):
                        </div>
                        <div className="space-y-3 pl-4">
                          {grouped[status].map((t, i) => (
                            <div key={i} className="flex flex-col">
                              <span className="font-bold text-slate-700">
                                {i + 1}. {t.CustomFields?.Project ? `[${t.CustomFields.Project}] ` : ''}
                              </span>
                              {showFullDetail && (
                                <span className="font-normal text-slate-600 pl-4">
                                  - {t.Detail}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
