import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Edit2, Trash2, Calendar, LayoutList, PieChart, X, RefreshCw, CheckCircle2, Settings, List, LayoutGrid, ArrowUp, ArrowDown, Image as ImageIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { th } from 'date-fns/locale';
import { apiService } from '../services/api';
import toast from 'react-hot-toast';
import { ConfirmModal } from '../components/ConfirmModal';
import { LoadingModal } from '../components/LoadingModal';
import { DailySummaryModal } from '../components/DailySummaryModal';
import { MonthlySummaryModal } from '../components/MonthlySummaryModal';
import { CustomSelect } from '../components/CustomSelect';
import { CustomDatePicker } from '../components/CustomDatePicker';
import { FilterBar, FilterField } from '../components/FilterBar';
import { Pagination } from '../components/Pagination';
import { StatusSelect } from '../components/StatusSelect';
import { TaskModal } from '../components/TaskModal';
import { TASK_STATUS_FLOW, statusOptions } from '../utils/statusStyles';

const ITEMS_PER_PAGE = 10;
// 'ล่าช้า' is still offered on a task itself, as before, but not as a filter.
const CHANGEABLE_STATUSES = [...TASK_STATUS_FLOW, 'ล่าช้า'];

const formatDueDate = (task) => (task.DueDate ? format(new Date(task.DueDate), 'd MMM yyyy', { locale: th }) : 'ไม่มีกำหนดส่ง');

const getExtraFields = (task) => Object.entries(task.CustomFields || {}).filter(([key]) => key !== 'Images' && key !== 'Project');

const SYNC_LABELS = {
  pending: { text: 'กำลังบันทึก…', className: 'text-blue-700', icon: <RefreshCw size={13} className="animate-spin" /> },
  syncing: { text: 'กำลังบันทึก…', className: 'text-slate-500', icon: <RefreshCw size={13} className="animate-spin" /> },
  success: { text: 'บันทึกแล้ว', className: 'text-green-700', icon: <CheckCircle2 size={13} /> },
};

const SyncLabel = ({ state }) => {
  const sync = SYNC_LABELS[state];
  return sync ? <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs ${sync.className}`}>{sync.icon}{sync.text}</span> : null;
};

const RowActions = ({ onEdit, onDelete }) => (
  <div className="flex shrink-0 justify-end gap-0.5">
    <button type="button" onClick={(event) => { event.stopPropagation(); onEdit(); }} title="แก้ไข" aria-label="แก้ไขงาน" className="rounded-lg p-2.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-700">
      <Edit2 size={16} />
    </button>
    <button type="button" onClick={(event) => { event.stopPropagation(); onDelete(); }} title="ลบ" aria-label="ลบงาน" className="rounded-lg p-2.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600">
      <Trash2 size={16} />
    </button>
  </div>
);

// ─── Main Tasks View ──────────────────────────────────────────────────────────
export const Tasks = () => {
  const { user } = useAuth();

  // UI Settings & View Modes
  const [uiSettings, setUiSettings] = useState(() => {
    const saved = localStorage.getItem('tasks_ui_settings');
    if (saved) return JSON.parse(saved);
    return {
      defaultView: 'list', // 'list' | 'table'
      showCardDetail: true,
      showTableDetail: true,
    };
  });
  const [viewMode, setViewMode] = useState(uiSettings.defaultView);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // Task data (paged)
  const [tasks, setTasks] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [allUsers, setAllUsers] = useState([]);

  // Filters
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterDepartment, setFilterDepartment] = useState('All');
  const [filterUser, setFilterUser] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [localSearch, setLocalSearch] = useState('');
  const [localStartDate, setLocalStartDate] = useState(() => {
    if (uiSettings.defaultView === 'table') {
      return format(startOfMonth(new Date()), 'yyyy-MM-dd');
    }
    return '';
  });
  const [localEndDate, setLocalEndDate] = useState(() => {
    if (uiSettings.defaultView === 'table') {
      return format(endOfMonth(new Date()), 'yyyy-MM-dd');
    }
    return '';
  });

  const [sortBy, setSortBy] = useState('DueDate');
  const [sortOrder, setSortOrder] = useState('DESC');

  // Debounce search input to avoid excessive API calls
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(localSearch);
    }, 1200);
    return () => clearTimeout(timer);
  }, [localSearch]);

  // Summary modals
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isMonthlySummaryOpen, setIsMonthlySummaryOpen] = useState(false);
  // Keep all tasks for summary modals (fetched once on mount)
  const [allTasksForSummary, setAllTasksForSummary] = useState([]);

  // ─── User info ──────────────────────────────────────────────────────────────
  const userRole = user?.Role || user?.role;
  const userName = user?.Name || user?.name;
  const userDept = user?.Department || user?.department;
  const isAdmin = userRole === 'Admin';
  // Tasks are personal: only an admin looks across people.
  const canSeeAll = isAdmin;

  // ─── Permissions ────────────────────────────────────────────────────────────
  const DEFAULT_PERMS = { showDailySummary: true, showMonthlySummary: true, showFullTaskDetail: true };
  const userPerms = user?.Permissions && typeof user.Permissions === 'object'
    ? { ...DEFAULT_PERMS, ...user.Permissions }
    : DEFAULT_PERMS;

  const handleSaveSettings = (newSettings) => {
    setUiSettings(newSettings);
    localStorage.setItem('tasks_ui_settings', JSON.stringify(newSettings));
    toast.success('บันทึกการตั้งค่าเรียบร้อยแล้ว');
  };

  // ─── Derived filter lists ────────────────────────────────────────────────────
  const uniqueDepartments = [...new Set(allUsers.map(u => u.Department))].filter(Boolean);
  const filteredUsers = allUsers.filter(u => {
    if (u.Role === 'Admin') return false;
    return filterDepartment === 'All' || u.Department === filterDepartment;
  });

  const uniqueUsersMap = new Map();
  filteredUsers.forEach(u => {
    if (u.ID && u.Name) uniqueUsersMap.set(u.ID, u.Name);
  });
  
  const uniqueUserOptions = Array.from(uniqueUsersMap.entries()).map(([id, name]) => ({
    label: name,
    value: id
  }));

  const activeFilterCount = [localStartDate, localEndDate, filterDepartment !== 'All', filterUser !== 'All', filterStatus !== 'All'].filter(Boolean).length;

  const clearFilters = () => {
    setLocalSearch('');
    setSearchQuery('');
    if (viewMode === 'table') {
      setLocalStartDate(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
      setLocalEndDate(format(endOfMonth(new Date()), 'yyyy-MM-dd'));
    } else {
      setLocalStartDate('');
      setLocalEndDate('');
    }
    setFilterDepartment('All');
    setFilterUser('All');
    setFilterStatus('All');
  };

  // ─── Fetch helpers ───────────────────────────────────────────────────────────
  const buildFilters = useCallback(() => ({
    keyword: searchQuery,
    status: filterStatus,
    department: filterDepartment,
    user: filterUser,
    startDate: localStartDate,
    endDate: localEndDate,
    userRole,
    userName,
    userDept,
    userId: String(user?.ID || user?.id || ''),
    sortBy,
    sortOrder,
  }), [searchQuery, filterStatus, filterDepartment, filterUser, localStartDate, localEndDate, userRole, userName, userDept, user, sortBy, sortOrder]);

  const fetchPage = useCallback(async (page, isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      const limit = viewMode === 'table' ? 1000 : ITEMS_PER_PAGE;
      const result = await apiService.getTasksPaged(page, limit, buildFilters());
      
      let pagedTasks = result.tasks || [];
      
      // Frontend sorting fallback to ensure UI matches the sort state
      if (pagedTasks.length > 0) {
        pagedTasks = [...pagedTasks].sort((a, b) => {
          const valA = a[sortBy] ? new Date(a[sortBy]).getTime() : 0;
          const valB = b[sortBy] ? new Date(b[sortBy]).getTime() : 0;
          
          if (sortOrder === 'ASC') {
            return valA - valB;
          } else {
            return valB - valA;
          }
        });
      }

      setTasks(pagedTasks);
      setTotalCount(result.totalCount || 0);
      setTotalPages(result.totalPages || 1);
      setCurrentPage(result.currentPage || page);
    } catch (error) {
      console.error(error);
      toast.error('ไม่สามารถดึงข้อมูลได้');
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [buildFilters, viewMode, sortBy, sortOrder]);

  // Initial mount: also fetch users list and all tasks for summary modals
  useEffect(() => {
    let isMounted = true;
    fetchPage(1);

    // Fetch user list for filter dropdowns (Admins/Heads only)
    if (canSeeAll) {
      apiService.getUsers().then(data => { if (isMounted) setAllUsers(data); }).catch(() => { });
    }

    // The daily/monthly summary modals only show the user's own tasks
    const fetchSummary = () => {
      apiService.getTasksForUser(user?.ID || user?.id).then(data => {
        if (isMounted) setAllTasksForSummary(data || []);
      }).catch(() => { });
    };
    
    fetchSummary();

    window.addEventListener('tasks-optimistic-update', fetchSummary);
    window.addEventListener('cache-cleared', fetchSummary);

    return () => {
      isMounted = false;
      window.removeEventListener('tasks-optimistic-update', fetchSummary);
      window.removeEventListener('cache-cleared', fetchSummary);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch page 1 whenever any filter or sort changes
  useEffect(() => {
    fetchPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, filterStatus, filterDepartment, filterUser, localStartDate, localEndDate, sortBy, sortOrder]);

  // Lock to current month when switching to Table View
  useEffect(() => {
    if (viewMode === 'table') {
      const now = new Date();
      const start = startOfMonth(now);
      const end = endOfMonth(now);
      setLocalStartDate(format(start, 'yyyy-MM-dd'));
      setLocalEndDate(format(end, 'yyyy-MM-dd'));
    }
  }, [viewMode]);

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > totalPages) return;
    fetchPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ─── Task CRUD ───────────────────────────────────────────────────────────────
  const handleEditTask = async (taskSummary) => {
    setLoading(true);
    try {
      const fullTask = await apiService.getTaskById(taskSummary.ID);
      setEditingTask(fullTask);
      setIsModalOpen(true);
    } catch {
      toast.error('ไม่สามารถโหลดข้อมูลงานฉบับเต็มได้');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveTask = async (taskData) => {
    try {
      const payload = {
        ...taskData,
        UserID: String(user?.ID || user?.id || ''),
        StaffName: user?.Name || user?.name || 'Unknown',
        Department: user?.Department || 'Unknown',
      };

      if (editingTask) {
        // Optimistic Edit
        const oldTask = tasks.find(t => t.ID === payload.ID);
        setTasks(prev => prev.map(t => t.ID === payload.ID ? { ...t, ...payload, syncState: 'syncing' } : t));
        apiService.mutateSummaryCache('update', payload);
        setIsModalOpen(false);

        try {
          await apiService.updateTask(payload);
          setTasks(prev => prev.map(t => t.ID === payload.ID ? { ...t, syncState: 'success' } : t));
          setTimeout(() => {
             setTasks(prev => prev.map(t => t.ID === payload.ID ? { ...t, syncState: null } : t));
          }, 1500);
          toast.success('อัปเดตงานเรียบร้อย');
        } catch (error) {
          // Rollback
          setTasks(prev => prev.map(t => t.ID === payload.ID ? oldTask : t));
          toast.error('เกิดข้อผิดพลาดในการบันทึก: ' + error.message);
        }
      } else {
        // Optimistic Add
        const tempId = 'temp-' + Date.now();
        const newTask = { ...payload, ID: tempId, CreatedAt: new Date().toISOString(), syncState: 'pending' };
        setTasks(prev => [newTask, ...prev]);
        apiService.mutateSummaryCache('add', newTask);
        setIsModalOpen(false);

        try {
          await apiService.addTask(payload);
          setTasks(prev => prev.map(t => t.ID === tempId ? { ...t, syncState: 'success' } : t));
          setTimeout(() => {
            // To ensure IDs and timestamps match server, silently refetch after the indicator finishes
            fetchPage(1, true);
          }, 1500);
          toast.success('เพิ่มงานเรียบร้อย');
        } catch (error) {
          // Rollback
          setTasks(prev => prev.filter(t => t.ID !== tempId));
          toast.error('เกิดข้อผิดพลาดในการเพิ่มงาน: ' + error.message);
        }
      }
    } catch (error) {
      console.error(error);
      toast.error('เกิดข้อผิดพลาดในการสร้าง payload');
    }
  };

  const requestDelete = (id) => setDeleteConfirmId(id);

  const handleDeleteTask = async () => {
    if (!deleteConfirmId) return;
    
    const targetId = deleteConfirmId;
    const oldTasks = [...tasks]; // Save for rollback if needed
    
    // 1. Optimistic Update: Remove from UI immediately
    setTasks(prev => prev.filter(t => t.ID !== targetId));
    apiService.mutateSummaryCache('delete', targetId);
    setDeleteConfirmId(null);
    
    try {
      setIsDeleting(true);
      await apiService.deleteTask(targetId);
      toast.success('ลบงานเรียบร้อย');
      
      // Silently refresh count/pagination if needed
      if (tasks.length === 1 && currentPage > 1) {
        fetchPage(currentPage - 1, true);
      }
    } catch (error) {
      console.error(error);
      
      if (error.message === 'Task not found') {
        // If not found, it means it was already deleted (maybe by another user or manually)
        // We stay with the removal and clear cache to stay in sync
        apiService.clearCache();
        toast.success('ลบเสร็จสิ้น (ข้อมูลถูกลบไปก่อนหน้าแล้ว)');
      } else {
        // Rollback for real errors (network, server error etc)
        setTasks(oldTasks);
        toast.error('ลบไม่สำเร็จ: ' + error.message);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStatusChange = async (task, newStatus) => {
    const oldStatus = task.Status;
    const taskId = task.ID;
    // Optimistic update: เปลี่ยน UI ทันที
    setTasks(prev => prev.map(t => String(t.ID) === String(taskId) ? { ...t, Status: newStatus, syncState: 'syncing' } : t));
    try {
      // Wait for the API call to fully complete + caches to be invalidated
      await apiService.updateTaskStatus(taskId, newStatus);
      
      // Show success indicator — force newStatus in state to prevent any stale overwrite
      setTasks(prev => prev.map(t => String(t.ID) === String(taskId) ? { ...t, Status: newStatus, syncState: 'success' } : t));
      toast.success('อัปเดตสถานะเป็น ' + newStatus + ' เรียบร้อย');
      
      // After the success indicator finishes, clear it and silently re-fetch fresh data
      setTimeout(() => {
        setTasks(prev => prev.map(t => String(t.ID) === String(taskId) ? { ...t, Status: newStatus, syncState: null } : t));
        // Cache was already cleared by updateTaskStatus, so this fetch will get fresh server data
        fetchPage(currentPage, true);
      }, 1500);
    } catch (error) {
      // Rollback ถ้า API ล้มเหลว
      setTasks(prev => prev.map(t => String(t.ID) === String(taskId) ? { ...t, Status: oldStatus, syncState: null } : t));
      apiService.mutatePagesCache({ ID: taskId, Status: oldStatus });
      toast.error('อัปเดตสถานะไม่สำเร็จ: ' + error.message);
    }
  };

  // ─── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-7xl mx-auto space-y-5">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">จัดการงาน</h2>
          <p className="text-slate-500">จัดการข้อมูลบันทึกงานประจำวันของคุณ</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* View Toggles & Settings */}
          <div className="bg-white p-1 rounded-xl shadow-sm border border-slate-200 flex items-center">
            <button 
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg transition-all ${viewMode === 'list' ? 'bg-blue-50 text-blue-600' : 'text-slate-500 hover:text-slate-800'}`}
              title="มุมมองการ์ด"
            >
              <LayoutGrid size={20} />
            </button>
            <button 
              onClick={() => setViewMode('table')}
              className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-blue-50 text-blue-600' : 'text-slate-500 hover:text-slate-800'}`}
              title="มุมมองตาราง"
            >
              <List size={20} />
            </button>
            <div className="w-[1px] h-6 bg-slate-200 mx-1"></div>
            <button 
              onClick={() => setIsSettingsModalOpen(true)}
              className="p-2 rounded-lg transition-all text-slate-500 hover:text-blue-600 hover:bg-blue-50"
              title="ตั้งค่าการแสดงผล"
            >
              <Settings size={20} />
            </button>
          </div>

          {userPerms.showDailySummary && (
          <button
            onClick={() => setIsSummaryOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-medium transition-all shadow-sm focus:ring-4 focus:ring-indigo-100"
          >
            <Calendar size={20} />
            <span>สรุปวันนี้</span>
          </button>
          )}
          {userPerms.showMonthlySummary && (
          <button
            onClick={() => setIsMonthlySummaryOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-xl font-medium transition-all shadow-sm focus:ring-4 focus:ring-sky-100"
          >
            <PieChart size={20} />
            <span>สรุปรายเดือน</span>
          </button>
          )}
          <button
            onClick={() => { setEditingTask(null); setIsModalOpen(true); }}
            className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium transition-all shadow-sm focus:ring-4 focus:ring-blue-100"
          >
            <Plus size={20} />
            <span>เพิ่มงานใหม่</span>
          </button>
        </div>
      </div>

      <FilterBar
        search={localSearch}
        onSearch={setLocalSearch}
        searchPlaceholder="ค้นหางาน หรือชื่อโปรเจค..."
        activeCount={activeFilterCount}
        onClear={clearFilters}
      >
        <FilterField label="ตั้งแต่วันที่">
          <CustomDatePicker filter ariaLabel="ตั้งแต่วันที่" selectedDate={localStartDate} onChange={setLocalStartDate} />
        </FilterField>
        <FilterField label="ถึงวันที่">
          <CustomDatePicker filter ariaLabel="ถึงวันที่" selectedDate={localEndDate} onChange={setLocalEndDate} popperPlacement="bottom-end" />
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
        {canSeeAll && (
          <FilterField label="พนักงาน">
            <CustomSelect
              ariaLabel="พนักงาน"
              value={filterUser}
              neutralValue="All"
              onChange={setFilterUser}
              options={[{ label: 'ทุกคน', value: 'All' }, ...uniqueUserOptions]}
              menuMinWidth={240}
            />
          </FilterField>
        )}
        <FilterField label="สถานะ">
          <CustomSelect
            ariaLabel="สถานะ"
            value={filterStatus}
            neutralValue="All"
            onChange={setFilterStatus}
            options={[{ label: 'ทุกสถานะ', value: 'All' }, ...statusOptions(TASK_STATUS_FLOW)]}
          />
        </FilterField>
        <FilterField label="เรียงตาม">
          <button
            type="button"
            onClick={() => {
              if (sortBy === 'DueDate') {
                setSortOrder(sortOrder === 'ASC' ? 'DESC' : 'ASC');
              } else {
                setSortBy('DueDate');
                setSortOrder('DESC');
              }
            }}
            className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:border-slate-400"
            title="กดเพื่อสลับลำดับวันกำหนดส่ง"
          >
            <span className="truncate">วันส่ง: {sortOrder === 'ASC' ? 'เก่าก่อน' : 'ใหม่ก่อน'}</span>
            {sortOrder === 'ASC' ? <ArrowUp size={16} className="shrink-0 text-slate-500" /> : <ArrowDown size={16} className="shrink-0 text-slate-500" />}
          </button>
        </FilterField>
      </FilterBar>

      <LoadingModal isOpen={loading} operation="loading" message="ข้อมูลงาน" />

      {!loading && (
        <div className="space-y-3">
          {tasks.length === 0 ? (
            <div className="panel p-12 text-center">
              <LayoutList className="mx-auto h-12 w-12 text-slate-300" />
              <h3 className="mt-2 font-semibold text-slate-900">ไม่พบข้อมูลงาน</h3>
              <p className="mt-1 text-sm text-slate-500">
                {searchQuery || activeFilterCount > 0 ? 'ลองปรับหรือล้างตัวกรองด้านบน' : 'เริ่มจดบันทึกงานโดยการกดปุ่มเพิ่มงานใหม่'}
              </p>
            </div>
          ) : viewMode === 'list' ? (
            <>
              {tasks.map(task => (
                <article key={task.ID} className={`panel p-4 transition-colors hover:border-blue-300 ${task.syncState === 'pending' ? 'opacity-70' : ''}`}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-slate-900">{task.CustomFields?.Project || 'ทั่วไป'}</h3>
                      {uiSettings.showCardDetail && task.Detail && (
                        <p className="mt-1 line-clamp-3 text-sm text-slate-600" title={task.Detail}>{task.Detail}</p>
                      )}
                    </div>
                    <StatusSelect status={task.Status} statuses={CHANGEABLE_STATUSES} onChange={(status) => handleStatusChange(task, status)} />
                  </div>

                  <div className="mt-2 flex items-end justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-2 text-sm text-slate-500">
                      <span className="inline-flex items-center gap-1.5"><Calendar size={14} />{task.DueDate ? `ส่ง ${formatDueDate(task)}` : formatDueDate(task)}</span>
                      {canSeeAll && <span className="font-medium text-slate-700">{task.StaffName}</span>}
                      {uiSettings.showCardDetail && getExtraFields(task).map(([key, value]) => (
                        <span key={key} className="break-all">{key}: <span className="text-slate-700">{value}</span></span>
                      ))}
                      {task.HasImages && <span className="inline-flex items-center gap-1.5"><ImageIcon size={14} />มีรูปแนบ</span>}
                      <SyncLabel state={task.syncState} />
                    </div>
                    <RowActions onEdit={() => handleEditTask(task)} onDelete={() => requestDelete(task.ID)} />
                  </div>
                </article>
              ))}

              <div className="panel px-4 py-3">
                <Pagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  totalCount={totalCount}
                  pageSize={ITEMS_PER_PAGE}
                  onPageChange={handlePageChange}
                  onPrefetchPage={(page) => {
                    if (page <= totalPages) {
                      apiService.getTasksPaged(page, ITEMS_PER_PAGE, buildFilters()).catch(() => {});
                    }
                  }}
                />
              </div>
            </>
          ) : (
            <div className="table-card @container">
              <p className="border-b border-slate-200 px-4 py-2.5 text-sm text-slate-600">
                ทั้งหมด <b className="font-semibold text-slate-900">{totalCount.toLocaleString()}</b> งาน
                {totalCount > tasks.length && ` · แสดง ${tasks.length.toLocaleString()} งานล่าสุด ใช้ตัวกรองเพื่อหางานที่เก่ากว่า`}
              </p>
              <div className="custom-scrollbar overflow-x-auto lg:max-h-[calc(100dvh-11rem)] lg:overflow-y-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="num hidden w-16 @3xl:table-cell">ลำดับ</th>
                      <th>งาน</th>
                      {canSeeAll && <th className="hidden @3xl:table-cell">ผู้รับผิดชอบ</th>}
                      <th className="hidden @3xl:table-cell">กำหนดส่ง</th>
                      <th>สถานะ</th>
                      <th className="hidden w-28 text-right @3xl:table-cell">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((task, index) => (
                      <tr key={task.ID} onClick={() => handleEditTask(task)} className="cursor-pointer">
                        <td className="num hidden text-slate-500 @3xl:table-cell">{(totalCount - ((currentPage - 1) * ITEMS_PER_PAGE) - index).toLocaleString()}</td>
                        <td>
                          <p className="font-semibold text-slate-900">{task.CustomFields?.Project || 'ทั่วไป'}</p>
                          {uiSettings.showTableDetail && task.Detail && <p className="line-clamp-2 text-sm text-slate-600 @3xl:line-clamp-1" title={task.Detail}>{task.Detail}</p>}
                          {getExtraFields(task).length > 0 && (
                            <p className="text-xs text-slate-500">{getExtraFields(task).map(([key, value]) => `${key}: ${value}`).join(' · ')}</p>
                          )}
                          <p className="mt-0.5 text-xs text-slate-500 @3xl:hidden">{canSeeAll && `${task.StaffName} · `}{formatDueDate(task)}</p>
                        </td>
                        {canSeeAll && <td className="hidden whitespace-nowrap @3xl:table-cell">{task.StaffName}</td>}
                        <td className="hidden whitespace-nowrap @3xl:table-cell">{formatDueDate(task)}</td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <StatusSelect status={task.Status} statuses={CHANGEABLE_STATUSES} onChange={(status) => handleStatusChange(task, status)} />
                          <SyncLabel state={task.syncState} />
                          <div className="mt-1 @3xl:hidden"><RowActions onEdit={() => handleEditTask(task)} onDelete={() => requestDelete(task.ID)} /></div>
                        </td>
                        <td className="hidden @3xl:table-cell" onClick={(event) => event.stopPropagation()}>
                          <RowActions onEdit={() => handleEditTask(task)} onDelete={() => requestDelete(task.ID)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {isModalOpen && (
        <TaskModal
          task={editingTask}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveTask}
          closeOnOutsideClick={false}
        />
      )}

      <DailySummaryModal
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        tasks={allTasksForSummary}
        user={user}
        closeOnOutsideClick={false}
      />

      <MonthlySummaryModal
        isOpen={isMonthlySummaryOpen}
        onClose={() => setIsMonthlySummaryOpen(false)}
        tasks={allTasksForSummary}
        user={user}
        closeOnOutsideClick={false}
      />

      {isSettingsModalOpen && (
        <TasksSettingsModal
          onClose={() => setIsSettingsModalOpen(false)}
          settings={uiSettings}
          onSave={handleSaveSettings}
        />
      )}
      
      <ConfirmModal
        isOpen={!!deleteConfirmId}
        onClose={() => setDeleteConfirmId(null)}
        onConfirm={handleDeleteTask}
        title="ยืนยันการลบ"
        message="คุณต้องการลบงานนี้ใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้"
        loading={isDeleting}
        type="danger"
      />
    </div>
  );
};

// ─── Settings Modal Component ────────────────────────────────────────────────
const TasksSettingsModal = ({ onClose, settings, onSave }) => {
  const [localSettings, setLocalSettings] = useState(settings);

  const handleSave = () => {
    onSave(localSettings);
    onClose();
  };

  return (
    <div 
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <h2 className="text-lg font-bold text-slate-800">การตั้งค่ามุมมอง</h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-200/50 rounded-full transition-colors text-slate-400 hover:text-slate-600">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="space-y-3">
            <label className="text-sm font-bold text-slate-700">มุมมองเริ่มต้น</label>
            <div className="grid grid-cols-2 gap-3">
              <button 
                onClick={() => setLocalSettings(prev => ({ ...prev, defaultView: 'list' }))}
                className={`p-3 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                  localSettings.defaultView === 'list' 
                    ? 'border-blue-600 bg-blue-50 text-blue-700' 
                    : 'border-slate-100 bg-slate-50 text-slate-500 hover:border-slate-200 shadow-inner'
                }`}
              >
                <LayoutGrid size={20} />
                <span className="font-bold text-xs">แบบการ์ด</span>
              </button>
              <button 
                onClick={() => setLocalSettings(prev => ({ ...prev, defaultView: 'table' }))}
                className={`p-3 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                  localSettings.defaultView === 'table' 
                    ? 'border-blue-600 bg-blue-50 text-blue-700' 
                    : 'border-slate-100 bg-slate-50 text-slate-500 hover:border-slate-200 shadow-inner'
                }`}
              >
                <List size={20} />
                <span className="font-bold text-xs">แบบตาราง</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <label className="text-sm font-bold text-slate-700">รายละเอียดเพิ่มเติม</label>
            
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-white rounded-lg shadow-sm">
                   <List size={16} className="text-slate-400" />
                </div>
                <p className="text-sm font-medium text-slate-700">แสดงรายละเอียดงานในตาราง</p>
              </div>
              <button 
                onClick={() => setLocalSettings(prev => ({ ...prev, showTableDetail: !prev.showTableDetail }))}
                className={`w-12 h-6 rounded-full transition-all relative ${localSettings.showTableDetail ? 'bg-blue-600' : 'bg-slate-300'}`}
              >
                <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all shadow-sm ${localSettings.showTableDetail ? 'right-1' : 'left-1'}`} />
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-100 flex gap-3">
          <button 
            onClick={onClose}
            className="flex-1 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-200/50 rounded-xl transition-colors"
          >
            ยกเลิก
          </button>
          <button 
            onClick={handleSave}
            className="flex-1 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-lg shadow-blue-500/20 transition-all active:scale-95"
          >
            บันทึกการตั้งค่า
          </button>
        </div>
      </div>
    </div>
  );
};
