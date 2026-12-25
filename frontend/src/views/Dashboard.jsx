import React, { useState, useEffect, useMemo } from 'react';
import { Activity, Award, ChevronRight } from 'lucide-react';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { LoadingModal } from '../components/LoadingModal';
import { StatusTasksModal } from '../components/StatusTasksModal';
import { CustomSelect } from '../components/CustomSelect';
import { CustomDatePicker } from '../components/CustomDatePicker';
import { FilterBar, FilterField } from '../components/FilterBar';
import { MonthlyTrend, StatusBreakdown, WorkloadByPerson } from '../components/StatusCharts';
import { formatBriefingPoints } from '../utils/briefingScore';
import { getBangkokMonthRange } from '../utils/briefingPointLedger';
import { computeMemberScore } from '../utils/briefingMemberScore';
import { groupByMonth, groupOpenByPerson, summarizeStatuses, tasksWithStatus } from '../utils/dashboardStats';

function dashboardFilterStorageKey(userId) {
  return `worklogs_dashboard_filters:${encodeURIComponent(String(userId || 'anonymous'))}`;
}

function readDashboardFilters(userId) {
  try {
    const value = JSON.parse(localStorage.getItem(dashboardFilterStorageKey(userId)) || '{}');
    return {
      department: typeof value.department === 'string' ? value.department : 'All',
      staffName: typeof value.staffName === 'string' ? value.staffName : 'All',
      year: typeof value.year === 'string' || typeof value.year === 'number' ? String(value.year) : 'All',
      startDate: typeof value.startDate === 'string' ? value.startDate : '',
      endDate: typeof value.endDate === 'string' ? value.endDate : '',
    };
  } catch {
    return { department: 'All', staffName: 'All', year: 'All', startDate: '', endDate: '' };
  }
}

export const Dashboard = () => {
  const { user } = useAuth();
  const userId = String(user?.ID || user?.id || '');
  const [savedFiltersUserId, setSavedFiltersUserId] = useState('');
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterDepartment, setFilterDepartment] = useState('All');
  const [filterUser, setFilterUser] = useState('All');
  const [filterYear, setFilterYear] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedStatus, setSelectedStatus] = useState(null);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);

  const userRole = user?.Role || user?.role;
  const userName = user?.Name || user?.name;
  const userDept = user?.Department || user?.department;

  const isAdmin = userRole === 'Admin';
  const isHRHead = userRole === 'Head' && userDept === 'HR';
  const canSeeAll = isAdmin || isHRHead;
  
  const [allUsers, setAllUsers] = useState([]);
  const [myScore, setMyScore] = useState(null);

  useEffect(() => {
    setSavedFiltersUserId('');
    const saved = readDashboardFilters(userId);
    setFilterDepartment(saved.department);
    setFilterUser(saved.staffName);
    setFilterYear(saved.year);
    setStartDate(saved.startDate);
    setEndDate(saved.endDate);
    setSavedFiltersUserId(userId);
  }, [userId]);

  useEffect(() => {
    if (!userId || savedFiltersUserId !== userId) return;
    try {
      localStorage.setItem(dashboardFilterStorageKey(userId), JSON.stringify({
        department: filterDepartment,
        staffName: filterUser,
        year: filterYear,
        startDate,
        endDate,
      }));
    } catch { /* storage may be unavailable */ }
  }, [userId, savedFiltersUserId, filterDepartment, filterUser, filterYear, startDate, endDate]);

  // The personal net score uses the same rulebook and month window as the
  // team overview, so both pages report the same number for this user.
  useEffect(() => {
    if (!userId) return undefined;
    let mounted = true;
    const month = getBangkokMonthRange();
    Promise.all([
      apiService.getBriefings(),
      apiService.getBriefingResponses(undefined, 'ID, BriefingID, UserID, Status'),
      apiService.getBriefingPointLedger({ startDate: month.start, endDate: month.end, viewerId: userId }).catch(() => []),
      apiService.getBriefingMemberScores(),
    ]).then(([briefings, responses, ledger, memberScores]) => {
      if (!mounted) return;
      setMyScore(computeMemberScore({ briefings, responses, ledger, memberScores, memberId: userId, startDate: month.start, endDate: month.end }));
    }).catch((error) => console.warn('[Dashboard] personal score failed', error));
    return () => { mounted = false; };
  }, [userId]);

  useEffect(() => {
    let isMounted = true;
    
    const fetchData = async () => {
      try {
        // Only the people this role may see, and only the columns the
        // counters need; the status list loads details per page.
        const data = await apiService.getDashboardTasks({ role: userRole, department: userDept, name: userName, canSeeAll });
        if (isMounted) setTasks(data);
        
        if (canSeeAll || userRole === 'Head') {
          const usersData = await apiService.getUsers();
          if (isMounted) setAllUsers(usersData);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    
    fetchData();

    const handleSync = async () => {
      try {
        const data = await apiService.getDashboardTasks({ role: userRole, department: userDept, name: userName, canSeeAll });
        if (isMounted) setTasks(data);
      } catch (err) {
        console.error('Sync error:', err);
      }
    };

    window.addEventListener('tasks-optimistic-update', handleSync);
    window.addEventListener('cache-cleared', handleSync);

    return () => { 
      isMounted = false; 
      window.removeEventListener('tasks-optimistic-update', handleSync);
      window.removeEventListener('cache-cleared', handleSync);
    };
  }, [user, canSeeAll, userRole, userDept, userName]);

  const uniqueDepartments = useMemo(() => {
    return [...new Set(allUsers.map(u => u.Department))].filter(Boolean);
  }, [allUsers]);

  const uniqueUsers = useMemo(() => {
    return [...new Set(allUsers.filter(u => {
      if (u.Role === 'Admin') return false;
      if (userRole === 'Head' && !canSeeAll && u.Department !== userDept) return false;
      return filterDepartment === 'All' || u.Department === filterDepartment;
    }).map(u => u.Name))].filter(Boolean);
  }, [allUsers, userRole, canSeeAll, userDept, filterDepartment]);

  const uniqueYears = useMemo(() => {
    return [...new Set(tasks.map(t => new Date(t.StartDate).getFullYear()))].filter(Boolean).sort((a,b) => b - a);
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter(t => {
      if (!canSeeAll) {
        if (userRole === 'Staff' && t.StaffName !== userName) return false;
        if (userRole === 'Head') {
          if (t.Department !== userDept) return false;
          if (filterUser !== 'All' && t.StaffName !== filterUser) return false;
        }
      } else {
        if (filterDepartment !== 'All' && t.Department !== filterDepartment) return false;
        if (filterUser !== 'All' && t.StaffName !== filterUser) return false;
      }
      if (filterYear !== 'All' && new Date(t.StartDate).getFullYear().toString() !== filterYear.toString()) return false;
      if (startDate && new Date(t.StartDate) < new Date(startDate)) return false;
      if (endDate && new Date(t.StartDate) > new Date(endDate)) return false;
      return true;
    });
  }, [tasks, canSeeAll, userRole, userName, userDept, filterUser, filterDepartment, filterYear, startDate, endDate]);

  const summary = useMemo(() => summarizeStatuses(filteredTasks), [filteredTasks]);
  const months = useMemo(() => groupByMonth(filteredTasks), [filteredTasks]);
  const workload = useMemo(() => groupOpenByPerson(filteredTasks), [filteredTasks]);

  const canPickPerson = canSeeAll || userRole === 'Head';
  // One person's chart would be a single bar; their split is already above.
  const showWorkload = canPickPerson && filterUser === 'All';
  const activeFilters = [filterYear !== 'All', Boolean(startDate), Boolean(endDate), canSeeAll && filterDepartment !== 'All', canPickPerson && filterUser !== 'All'].filter(Boolean).length;

  const clearFilters = () => {
    setFilterYear('All');
    setStartDate('');
    setEndDate('');
    setFilterDepartment('All');
    setFilterUser('All');
  };

  const openStatus = (status) => { setSelectedStatus(status); setIsStatusModalOpen(true); };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <LoadingModal isOpen={loading} operation="loading" message="ข้อมูลแผงควบคุม" />
      <div>
        <h2 className="text-2xl font-bold text-slate-900">แผงควบคุม</h2>
        <p className="text-slate-500">ยินดีต้อนรับกลับมา, {user?.Name || user?.name || 'User'}</p>
      </div>

      <FilterBar activeCount={activeFilters} onClear={clearFilters}>
        <FilterField label="ปี">
          <CustomSelect
            ariaLabel="ปี"
            value={filterYear}
            neutralValue="All"
            menuMinWidth={120}
            onChange={(val) => {
              setFilterYear(val);
              setStartDate('');
              setEndDate('');
            }}
            options={[{ label: 'ทุกปี', value: 'All' }, ...uniqueYears.map(y => ({ label: String(y), value: String(y) }))]}
          />
        </FilterField>
        <FilterField label="ตั้งแต่วันที่">
          <CustomDatePicker filter ariaLabel="ตั้งแต่วันที่" selectedDate={startDate} onChange={(date) => { setStartDate(date); setFilterYear('All'); }} />
        </FilterField>
        <FilterField label="ถึงวันที่">
          <CustomDatePicker filter ariaLabel="ถึงวันที่" selectedDate={endDate} onChange={(date) => { setEndDate(date); setFilterYear('All'); }} popperPlacement="bottom-end" />
        </FilterField>
        {canSeeAll && (
          <FilterField label="แผนก">
            <CustomSelect
              ariaLabel="แผนก"
              value={filterDepartment}
              neutralValue="All"
              onChange={(val) => { setFilterDepartment(val); setFilterUser('All'); }}
              options={[{ label: 'ทุกแผนก', value: 'All' }, ...uniqueDepartments]}
            />
          </FilterField>
        )}
        {canPickPerson && (
          <FilterField label="พนักงาน">
            <CustomSelect
              ariaLabel="พนักงาน"
              value={filterUser}
              neutralValue="All"
              onChange={setFilterUser}
              options={[{ label: 'ทุกคน', value: 'All' }, ...uniqueUsers]}
              menuMinWidth={240}
            />
          </FilterField>
        )}
      </FilterBar>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section className="panel p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-800">สถานะงานทั้งหมด</h3>
              <p className="mt-1 text-4xl font-bold text-slate-900">
                {summary.total.toLocaleString()} <span className="text-base font-normal text-slate-500">งาน{summary.total > 0 && ` · เสร็จแล้ว ${summary.donePercent}%`}</span>
              </p>
            </div>
            <button type="button" onClick={() => openStatus('ทั้งหมด')} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50">
              ดูรายการทั้งหมด <ChevronRight size={16} />
            </button>
          </div>
          <StatusBreakdown summary={summary} onSelect={openStatus} />
        </section>

        <section className="panel flex flex-col p-5">
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-800"><Award size={18} className="text-indigo-600" />คะแนนของฉันเดือนนี้</h3>
          <p className="mt-1 text-4xl font-bold text-indigo-700">{myScore ? formatBriefingPoints(myScore.netPoints) : '—'}</p>
          <p className="text-sm text-slate-500">คะแนนสุทธิจากงานบรีฟ</p>
          {myScore && (
            <dl className="mt-auto space-y-1 pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">ได้มา</dt><dd className="font-semibold text-slate-900">{formatBriefingPoints(myScore.totalPoints)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">ถูกหัก</dt><dd className={`font-semibold ${myScore.deductionSummary.netDeduction > 0 ? 'text-red-600' : 'text-slate-900'}`}>{myScore.deductionSummary.netDeduction > 0 ? '−' : ''}{formatBriefingPoints(myScore.deductionSummary.netDeduction)}</dd></div>
            </dl>
          )}
        </section>
      </div>

      <div className={`grid gap-5 ${showWorkload ? 'xl:grid-cols-2' : ''}`}>
        <section className="panel min-w-0 p-5">
          <h3 className="text-base font-semibold text-slate-800">จำนวนงานรายเดือน</h3>
          <p className="mb-4 text-sm text-slate-500">นับตามวันที่เริ่มงาน แสดงไม่เกิน 12 เดือนล่าสุดที่มีงาน</p>
          {months.length > 0 ? <MonthlyTrend months={months} /> : <EmptyChart />}
        </section>
        {showWorkload && (
          <section className="panel min-w-0 p-5">
            <h3 className="text-base font-semibold text-slate-800">งานที่ยังไม่เสร็จ แยกตามคน</h3>
            <p className="mb-4 text-sm text-slate-500">เรียงจากมากไปน้อย กดที่ชื่อเพื่อดูเฉพาะคนนั้น</p>
            {workload.length > 0 ? <WorkloadByPerson people={workload} onSelect={setFilterUser} /> : <EmptyChart text="ไม่มีงานค้าง" />}
          </section>
        )}
      </div>

      <StatusTasksModal
        key={selectedStatus || 'none'}
        isOpen={isStatusModalOpen}
        onClose={() => setIsStatusModalOpen(false)}
        status={selectedStatus}
        userRole={userRole}
        tasks={selectedStatus === 'ทั้งหมด' ? filteredTasks : tasksWithStatus(filteredTasks, selectedStatus)}
      />
    </div>
  );
};

const EmptyChart = ({ text = 'ไม่มีงานตามตัวกรองที่เลือก' }) => (
  <div className="flex h-40 flex-col items-center justify-center text-slate-500">
    <Activity size={32} className="mb-2 text-slate-300" />
    <p className="text-sm">{text}</p>
  </div>
);
