import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Edit2, Trash2, Calendar, X, RefreshCw, CheckCircle2, Clock, NotebookTabs, Settings, List, LayoutGrid, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { format } from 'date-fns';
import { th } from 'date-fns/locale';
import { apiService } from '../services/api';
import toast from 'react-hot-toast';
import { ConfirmModal } from '../components/ConfirmModal';
import { LoadingModal } from '../components/LoadingModal';
import { CustomSelect } from '../components/CustomSelect';
import { CustomDatePicker } from '../components/CustomDatePicker';
import { BriefingModal } from '../components/BriefingModal';
import { BriefingTimeline } from '../components/BriefingTimeline';
import { FilterBar, FilterField } from '../components/FilterBar';
import { FilterTile, FilterTileGrid } from '../components/FilterTile';
import { Pagination } from '../components/Pagination';
import { StatusSelect } from '../components/StatusSelect';
import { canDeleteBriefingRecord, canEditBriefingStatus, canSeeBriefing, isUnclaimedBriefing } from '../utils/briefingPermissions';
import { useBriefingLink } from '../hooks/useBriefingLink';
import { applyBriefingRealtimeChange } from '../utils/briefingRealtime';
import { BRIEFING_SORT_OPTIONS, getBriefingComparator } from '../utils/briefingOrder';
import { getBangkokMonthRange } from '../utils/briefingPointLedger';
import { BRIEFING_STATUSES, BRIEFING_STATUS_PENDING, normalizeBriefingStatus } from '../utils/briefingStatus';
import { getPriorityStyle, getStatusStyle } from '../utils/statusStyles';

// Daily work always opens on the month being scored.
const CURRENT_MONTH = getBangkokMonthRange();

// The board shows the core stops all the time and any other status that
// currently holds work, so a status set from the dropdown always turns up in a
// counter.
const CORE_STATUS_CARDS = [BRIEFING_STATUS_PENDING, 'กำลังทำ', 'ส่งตรวจ', 'รอตรวจ', 'รอแก้ไข', 'เสร็จสิ้น'];
// Completion only happens through the head's approval, never from this menu.
const CHANGEABLE_STATUSES = BRIEFING_STATUSES.filter((status) => status !== 'เสร็จสิ้น');
const POST_FILTERS = [
  { value: 'All', label: 'ทั้งหมด' },
  { value: 'ยังไม่โพส', label: 'ยังไม่โพส' },
  { value: 'โพสแล้ว', label: 'โพสแล้ว' },
];
const PAGE_SIZES = [10, 20, 30, 40, 50, 100];

const formatDate = (value) => (value ? format(new Date(value), 'd MMM yyyy', { locale: th }) : 'ไม่มีกำหนดส่ง');

export const Briefing = () => {
  const { user } = useAuth();
  const [briefings, setBriefings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [allUsers, setAllUsers] = useState([]);
  
  // UI Settings & Persistence
  const [uiSettings, setUiSettings] = useState(() => {
    const defaults = { defaultView: 'list', itemsPerPage: 10, sortOrder: 'dueSoonest' };
    try {
      const saved = JSON.parse(localStorage.getItem('briefing_ui_settings') || 'null');
      return saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
    } catch {
      return defaults;
    }
  });

  useEffect(() => {
    localStorage.setItem('briefing_ui_settings', JSON.stringify(uiSettings));
  }, [uiSettings]);

  // UI States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [editingBriefing, setEditingBriefing] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewMode, setViewMode] = useState(uiSettings.defaultView); // 'list', 'table', or 'timeline'

  // Filters
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterPostStatus, setFilterPostStatus] = useState('All');
  const [filterDepartment, setFilterDepartment] = useState('All');
  const [filterUser, setFilterUser] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState(CURRENT_MONTH.start);
  const [endDate, setEndDate] = useState(CURRENT_MONTH.end);
  const [currentPage, setCurrentPage] = useState(1);

  const itemsPerPage = uiSettings.itemsPerPage;

  const userRole = user?.Role || user?.role;
  const isAdmin = userRole === 'Admin';
  const perms = user?.Permissions || {};
  const canCreate = isAdmin || perms.canCreateBriefing;

  useEffect(() => {
    fetchData();
    apiService.getUsers().then(setAllUsers).catch(() => {});
    apiService.migrateBriefingsAddFields().catch(() => {});
  }, []);


  const fetchData = async () => {
    setLoading(true);
    try {
      const data = await apiService.getBriefings();
      setBriefings(data || []);
    } catch {
      toast.error('ไม่สามารถโหลดข้อมูลบรีฟได้', { position: 'bottom-right' });
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      apiService.clearCache();
      const data = await apiService.getBriefings();
      setBriefings(data || []);
    } catch {
      if (!isSilent) toast.error('ไม่สามารถโหลดข้อมูลล่าสุดได้', { position: 'bottom-right' });
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  useEffect(() => {
    const onRemoteUpdate = (event) => {
      if (!event.detail?.briefing?.ID) {
        handleRefresh(true);
        return;
      }
      setBriefings((current) => applyBriefingRealtimeChange(current, event.detail));
      if (event.detail.eventType !== 'DELETE') {
        setEditingBriefing((current) => String(current?.ID) === String(event.detail.briefing.ID)
          ? { ...current, ...event.detail.briefing }
          : current);
      }
    };
    window.addEventListener('remote-briefing-update', onRemoteUpdate);
    return () => window.removeEventListener('remote-briefing-update', onRemoteUpdate);
  }, []);

  const handleClearFilters = () => {
    setFilterStatus('All');
    setFilterPostStatus('All');
    setFilterDepartment('All');
    setFilterUser('All');
    setSearchTerm('');
    setSearchQuery('');
    setStartDate(CURRENT_MONTH.start);
    setEndDate(CURRENT_MONTH.end);
    toast.success('ล้างตัวกรองแล้ว กลับเป็นเดือนปัจจุบัน', { position: 'bottom-right' });
  };
  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchTerm);
    }, 350);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  const visibleBriefings = useMemo(() => {
    return briefings.filter(b => canSeeBriefing({
      briefing: b,
      user,
      creatorDepartment: allUsers.find(u => String(u.ID) === String(b.CreatorID))?.Department,
    }));
  }, [briefings, user, allUsers]);

  // /briefing?open=<ID>: a tapped notification opens that briefing directly.
  useBriefingLink({
    ready: !loading && allUsers.length > 0,
    briefings: visibleBriefings,
    canOpen: (briefing) => canSeeBriefing({
      briefing,
      user,
      creatorDepartment: allUsers.find(u => String(u.ID) === String(briefing.CreatorID))?.Department,
    }),
    onOpen: (briefing) => { setEditingBriefing(briefing); setIsModalOpen(true); },
  });

  // Everything except the two status filters.  The cards count from here, so
  // a number on a card always matches what the list shows when it is clicked.
  const scopedBriefings = useMemo(() => {
    return visibleBriefings.filter(b => {
      // 2. Search Query
      if (searchQuery && !b.Detail?.toLowerCase().includes(searchQuery.toLowerCase()) && !b.RunningID?.toLowerCase().includes(searchQuery.toLowerCase())) return false;

      // 3. Department (Based on Creator)
      if (filterDepartment !== 'All') {
        const creator = allUsers.find(u => String(u.ID) === String(b.CreatorID));
        if (creator?.Department !== filterDepartment) return false;
      }

      // 4. User (Creator or Assignee)
      if (filterUser !== 'All') {
        const isMatchedUser = String(b.CreatorID) === String(filterUser) || b.Assignees?.some(id => String(id) === String(filterUser));
        if (!isMatchedUser) return false;
      }

      // 5. Dates (Filter by DueDate). Unclaimed work waits outside the month
      // filter: an old brief nobody took must not vanish from the pool.
      if (isUnclaimedBriefing(b)) return true;
      const bDate = b.DueDate || b.StartDate || b.CreatedAt;
      if (startDate && new Date(bDate) < new Date(startDate)) return false;
      if (endDate && new Date(bDate) > new Date(endDate)) return false;

      return true;
    });
  }, [visibleBriefings, searchQuery, filterDepartment, filterUser, startDate, endDate, allUsers]);

  const matchesStatusFilter = React.useCallback((b) => {
    if (filterStatus === 'All') return true;
    if (filterStatus === 'Overdue') return apiService.isBriefingOverdue(b);
    if (filterStatus === 'Unclaimed') return isUnclaimedBriefing(b);
    return normalizeBriefingStatus(b.Status) === filterStatus;
  }, [filterStatus]);

  const matchesPostFilter = React.useCallback((b) => {
    if (filterPostStatus === 'All') return true;
    return (b.PostStatus || 'ยังไม่โพส') === filterPostStatus;
  }, [filterPostStatus]);

  const filteredBriefings = useMemo(() => {
    return scopedBriefings
      .filter(b => matchesStatusFilter(b) && matchesPostFilter(b))
      .sort(getBriefingComparator(uiSettings.sortOrder));
  }, [scopedBriefings, matchesStatusFilter, matchesPostFilter, uiSettings.sortOrder]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterStatus, filterPostStatus, filterDepartment, filterUser, startDate, endDate]);

  const totalPages = Math.ceil(filteredBriefings.length / itemsPerPage);
  const currentBriefings = filteredBriefings.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const stats = useMemo(() => {
    const statusScope = scopedBriefings.filter(matchesPostFilter);
    const postScope = scopedBriefings.filter(matchesStatusFilter);
    const total = scopedBriefings.length;
    const overdue = statusScope.filter(b => apiService.isBriefingOverdue(b)).length;
    const unclaimed = statusScope.filter(isUnclaimedBriefing).length;
    const byStatus = statusScope.reduce((acc, b) => {
      const key = normalizeBriefingStatus(b.Status);
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const byPostStatus = postScope.reduce((acc, b) => {
      const p = b.PostStatus || 'ยังไม่โพส';
      acc[p] = (acc[p] || 0) + 1;
      return acc;
    }, {});

    return { total, overdue, unclaimed, byStatus, byPostStatus };
  }, [scopedBriefings, matchesStatusFilter, matchesPostFilter]);

  const shownStatuses = BRIEFING_STATUSES.filter(status => CORE_STATUS_CARDS.includes(status)
    || (stats.byStatus[status] || 0) > 0
    || filterStatus === status);

  const activeFilterCount = [
    filterStatus !== 'All', filterPostStatus !== 'All', filterDepartment !== 'All', filterUser !== 'All',
    startDate !== CURRENT_MONTH.start, endDate !== CURRENT_MONTH.end,
  ].filter(Boolean).length;

  const userOptions = useMemo(() => {
    const people = allUsers.filter(u => u.Role !== 'Admin' && (user?.Role !== 'Head' || u.Department === user.Department));
    return [{ label: 'ทุกคน', value: 'All' }, ...people.map(u => ({ label: u.Name, value: u.ID }))];
  }, [allUsers, user]);

  const openBriefing = (briefing) => {
    if (user?.ID) localStorage.setItem(`lastViewedBriefing_${user.ID}_${briefing.ID}`, new Date().toISOString());
    setEditingBriefing(briefing);
    setIsModalOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteConfirmId) return;
    
    setIsDeleting(true);
    try {
      await apiService.deleteBriefing(deleteConfirmId);
      toast.success('ลบบรีฟงานเรียบร้อย', { position: 'bottom-right' });
      fetchData();
      setDeleteConfirmId(null);
    } catch {
      toast.error('ไม่สามารถลบบรีฟงานได้', { position: 'bottom-right' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStatusChange = async (briefing, newStatus) => {
    const canChangeStatus = canEditBriefingStatus({ briefing, userId: user?.ID, isAdmin });
    if (!canChangeStatus) {
      toast.error('ผู้รับมอบหมายแก้ไขได้เฉพาะส่วนส่งมอบงานของตนเอง');
      return;
    }
    // Completion is no longer a selectable client-side transition.  Keep this
    // guard for a stale browser tab that still submits the old label.
    if (newStatus === 'เสร็จสิ้น') newStatus = 'ส่งตรวจ';
    newStatus = normalizeBriefingStatus(newStatus);
    const oldStatus = briefing.Status;
    try {
      setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, Status: newStatus, syncState: 'syncing' } : b));
      await apiService.updateBriefing({ ID: briefing.ID, Status: newStatus });
      setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, syncState: 'success' } : b));
      setTimeout(() => {
        setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, syncState: null } : b));
      }, 1500);
      toast.success(newStatus === 'ส่งตรวจ' ? 'ส่งงานเข้าคิวตรวจหัวหน้าแผนกแล้ว' : 'อัปเดตสถานะเป็น ' + newStatus + ' เรียบร้อย');
    } catch (error) {
      setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, Status: oldStatus, syncState: null } : b));
      toast.error('อัปเดตสถานะไม่สำเร็จ: ' + error.message);
    }
  };

  const handlePostStatusToggle = async (briefing) => {
    if (!canEditBriefingStatus({ briefing, userId: user?.ID, isAdmin })) {
      toast.error('ผู้รับมอบหมายแก้ไขได้เฉพาะส่วนส่งมอบงานของตนเอง');
      return;
    }
    const pStatus = briefing.PostStatus || 'ยังไม่โพส';
    const newStatus = pStatus === 'ยังไม่โพส' ? 'โพสแล้ว' : 'ยังไม่โพส';
    const oldStatus = pStatus;
    const oldPostDate = briefing.PostDate;
    const newPostDate = newStatus === 'โพสแล้ว' ? new Date().toISOString().split('T')[0] : briefing.PostDate;

    try {
      setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, PostStatus: newStatus, PostDate: newPostDate, syncState: 'syncing' } : b));
      await apiService.updateBriefing({ ID: briefing.ID, PostStatus: newStatus, PostDate: newPostDate });
      setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, syncState: 'success' } : b));
      setTimeout(() => {
        setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, syncState: null } : b));
      }, 1500);
      toast.success('อัปเดตสถานะโพสต์เป็น ' + newStatus);
    } catch (error) {
      setBriefings(prev => prev.map(b => b.ID === briefing.ID ? { ...b, PostStatus: oldStatus, PostDate: oldPostDate, syncState: null } : b));
      toast.error('อัปเดตสถานะโพสต์ไม่สำเร็จ: ' + error.message);
    }
  };

  const pagination = (
    <Pagination
      currentPage={currentPage}
      totalPages={totalPages}
      totalCount={filteredBriefings.length}
      pageSize={itemsPerPage}
      onPageChange={setCurrentPage}
      pageSizeOptions={PAGE_SIZES}
      onPageSizeChange={(size) => { setUiSettings(prev => ({ ...prev, itemsPerPage: size })); setCurrentPage(1); }}
    />
  );

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <LoadingModal isOpen={loading} operation="loading" message="ข้อมูลบรีฟงาน" />
      
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <NotebookTabs className="text-blue-600" size={26} />
              บรีฟงาน
            </h2>
            <p className="text-slate-500">มอบหมายงานและติดตามสถานะ เปิดมาจะเห็นงานของเดือนนี้</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="bg-white p-1 rounded-xl shadow-sm border border-slate-200 flex">
               <button 
                onClick={() => {
                  handleRefresh();
                  toast.success('อัปเดตข้อมูลล่าสุดแล้ว', { position: 'bottom-right' });
                }}
                title="ดึงข้อมูลล่าสุด"
                className="p-2 rounded-lg transition-all text-slate-500 hover:text-blue-600 hover:bg-blue-50"
               >
                 <RefreshCw size={20} />
               </button>
               <div className="w-[1px] bg-slate-200 mx-1 my-2"></div>
               <button 
                onClick={() => setViewMode('list')}
                title="มุมมองการ์ด"
                className={`p-2 rounded-lg transition-all ${viewMode === 'list' ? 'bg-blue-50 text-blue-600' : 'text-slate-500 hover:text-slate-800'}`}
               >
                 <LayoutGrid size={20} />
               </button>
               <button 
                onClick={() => setViewMode('table')}
                title="มุมมองตาราง"
                className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-blue-50 text-blue-600' : 'text-slate-500 hover:text-slate-800'}`}
               >
                 <List size={20} />
               </button>
               <button 
                onClick={() => setViewMode('timeline')}
                title="มุมมองไทม์ไลน์"
                className={`p-2 rounded-lg transition-all ${viewMode === 'timeline' ? 'bg-blue-50 text-blue-600' : 'text-slate-500 hover:text-slate-800'}`}
               >
                 <Calendar size={20} />
               </button>
               <div className="w-[1px] bg-slate-200 mx-1 my-2"></div>
               <button 
                onClick={() => setIsSettingsOpen(true)}
                title="ตั้งค่าแสดงผล"
                className="p-2 rounded-lg transition-all text-slate-500 hover:text-blue-600 hover:bg-blue-50"
               >
                 <Settings size={20} />
               </button>
            </div>
            {canCreate && (
              <button 
                onClick={() => { setEditingBriefing(null); setIsModalOpen(true); }}
                className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-lg shadow-blue-200 transition-all active:scale-95"
              >
                <Plus size={20} />
                สร้างบรีฟใหม่
              </button>
            )}
          </div>
        </div>


      <FilterTileGrid>
        <FilterTile label="ทั้งหมด" value={stats.total} color="#0f172a" onClick={() => { setFilterStatus('All'); setFilterPostStatus('All'); }} active={filterStatus === 'All' && filterPostStatus === 'All'} />
        <FilterTile label="เกินกำหนด" value={stats.overdue} color={getStatusStyle('เกินกำหนด').color} onClick={() => setFilterStatus('Overdue')} active={filterStatus === 'Overdue'} />
        <FilterTile label="ยังไม่มีคนรับ" value={stats.unclaimed} color="#0d9488" onClick={() => setFilterStatus('Unclaimed')} active={filterStatus === 'Unclaimed'} />
        {shownStatuses.map((status) => (
          <FilterTile key={status} label={status} value={stats.byStatus[status] || 0} color={getStatusStyle(status).color} onClick={() => setFilterStatus(status)} active={filterStatus === status} />
        ))}
      </FilterTileGrid>

      <FilterBar
        search={searchTerm}
        onSearch={setSearchTerm}
        searchPlaceholder="ค้นหาเลขบรีฟ หรือรายละเอียด..."
        activeCount={activeFilterCount}
        onClear={handleClearFilters}
      >
        <FilterField label="กำหนดส่งตั้งแต่">
          <CustomDatePicker filter ariaLabel="กำหนดส่งตั้งแต่" value={startDate} onChange={setStartDate} />
        </FilterField>
        <FilterField label="ถึงวันที่">
          <CustomDatePicker filter ariaLabel="กำหนดส่งถึงวันที่" value={endDate} onChange={setEndDate} popperPlacement="bottom-end" />
        </FilterField>
        <FilterField label="แผนก">
          <CustomSelect
            ariaLabel="แผนก"
            value={filterDepartment}
            neutralValue="All"
            onChange={setFilterDepartment}
            options={[{ label: 'ทุกแผนก', value: 'All' }, ...new Set(allUsers.map(u => u.Department).filter(Boolean))]}
          />
        </FilterField>
        <FilterField label="พนักงาน">
          <CustomSelect ariaLabel="พนักงาน" value={filterUser} neutralValue="All" onChange={setFilterUser} options={userOptions} searchable menuMinWidth={240} />
        </FilterField>
        <FilterField label="การโพสต์">
          <CustomSelect
            ariaLabel="การโพสต์"
            value={filterPostStatus}
            neutralValue="All"
            onChange={setFilterPostStatus}
            options={POST_FILTERS.map((option) => (option.value === 'All' ? option : { ...option, hint: stats.byPostStatus[option.value] || 0 }))}
          />
        </FilterField>
      </FilterBar>

      {/* Content Area */}
      {viewMode === 'timeline' ? (
        <div className="panel min-h-[500px] p-3 sm:p-5">
          <BriefingTimeline briefings={filteredBriefings} onBriefingClick={openBriefing} />
        </div>
      ) : filteredBriefings.length === 0 ? (
        <div className="panel flex flex-col items-center justify-center py-16 text-center text-slate-500">
          <NotebookTabs size={40} className="mb-3 text-slate-300" />
          <p className="font-semibold text-slate-700">ไม่พบข้อมูลบรีฟงาน</p>
          <p className="text-sm">ลองปรับเปลี่ยนตัวกรองหรือสร้างบรีฟใหม่</p>
        </div>
      ) : viewMode === 'list' ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
            {currentBriefings.map(b => (
              <BriefingCard
                key={b.ID}
                briefing={b}
                allUsers={allUsers}
                user={user}
                onClick={() => openBriefing(b)}
                onDelete={() => setDeleteConfirmId(b.ID)}
                onPostStatusToggle={() => handlePostStatusToggle(b)}
                onStatusChange={(status) => handleStatusChange(b, status)}
              />
            ))}
          </div>
          <div className="panel px-4 py-3">{pagination}</div>
        </>
      ) : (
        <div className="table-card @container">
          <div className="custom-scrollbar overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num hidden w-14 @3xl:table-cell">ลำดับ</th>
                  <th className="w-full @3xl:min-w-64">งาน</th>
                  <th className="hidden @3xl:table-cell">ผู้รับผิดชอบ</th>
                  <th className="hidden @3xl:table-cell">กำหนดส่ง</th>
                  <th>สถานะ</th>
                  <th className="hidden @5xl:table-cell">โพสต์</th>
                  <th className="hidden w-24 text-right @3xl:table-cell">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {currentBriefings.map((b, index) => {
                  // The list is ordered by deadline, so the number counts
                  // down the queue instead of counting back from newest.
                  const rowNumber = ((currentPage - 1) * itemsPerPage) + index + 1;
                  const creator = allUsers.find(u => String(u.ID) === String(b.CreatorID));
                  const canChangeStatus = canEditBriefingStatus({ briefing: b, userId: user?.ID, isAdmin });
                  const canDeleteBriefing = canDeleteBriefingRecord({
                    briefing: b, userId: user?.ID, isAdmin,
                    isDepartmentHead: user?.Role === 'Head' && creator?.Department === user?.Department,
                  });
                  const postStatus = <PostStatus briefing={b} canManage={canChangeStatus && (isAdmin || perms.canManagePostStatus)} onToggle={() => handlePostStatusToggle(b)} />;
                  const deleteButton = canDeleteBriefing && (
                    <button type="button" onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(b.ID); }} title="ลบ" aria-label="ลบบรีฟ" className="rounded-lg p-2.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600">
                      <Trash2 size={16} />
                    </button>
                  );
                  return (
                    <tr key={b.ID} onClick={() => openBriefing(b)} className="cursor-pointer">
                      <td className="num hidden text-slate-500 @3xl:table-cell" style={b.CardColor ? { background: `linear-gradient(${b.CardColor}, ${b.CardColor}) left / 4px 100% no-repeat` } : undefined}>{rowNumber}</td>
                      <td>
                        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">{b.RunningID}<PriorityTag priority={b.Priority} /><span>จาก {creator?.Name || '-'}</span></p>
                        <p className="mt-0.5 line-clamp-2 font-semibold text-slate-900">{b.Title || b.Detail}</p>
                        {b.Title && <p className="line-clamp-1 text-sm text-slate-500" title={b.Detail}>{b.Detail}</p>}
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 @3xl:hidden">
                          <DueDate briefing={b} stacked />
                          <Assignees briefing={b} allUsers={allUsers} />
                        </div>
                        <div className="mt-1.5 @5xl:hidden">{postStatus}</div>
                      </td>
                      <td className="hidden @3xl:table-cell"><Assignees briefing={b} allUsers={allUsers} /></td>
                      <td className="hidden @3xl:table-cell"><DueDate briefing={b} stacked /></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <StatusSelect status={normalizeBriefingStatus(b.Status)} statuses={CHANGEABLE_STATUSES} readOnly={!canChangeStatus} onChange={(status) => handleStatusChange(b, status)} />
                        <div className="mt-1 @3xl:hidden">{deleteButton}</div>
                      </td>
                      <td className="hidden @5xl:table-cell" onClick={(e) => e.stopPropagation()}>{postStatus}</td>
                      <td className="hidden @3xl:table-cell" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-0.5">
                          <button type="button" onClick={() => openBriefing(b)} title="เปิดดู / แก้ไข" aria-label="เปิดดูหรือแก้ไขบรีฟ" className="rounded-lg p-2.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-700">
                            <Edit2 size={16} />
                          </button>
                          {deleteButton}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-200 px-4 py-3">{pagination}</div>
        </div>
      )}

      {isSettingsOpen && (
        <BriefingSettingsModal 
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          settings={uiSettings}
          onSave={setUiSettings}
        />
      )}

      {isModalOpen && (
        <BriefingModal 
          key={editingBriefing?.ID || 'new'}
          isOpen={isModalOpen}
          onClose={() => { setIsModalOpen(false); setEditingBriefing(null); }}
          onSaved={() => { setIsModalOpen(false); setEditingBriefing(null); fetchData(); }}
          briefing={editingBriefing}
          allUsers={allUsers}
        />
      )}

      <ConfirmModal 
        isOpen={!!deleteConfirmId}
        onClose={() => setDeleteConfirmId(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
        title="ลบบรีฟงาน?"
        message="คุณแน่ใจว่าต้องการลบบรีฟงานนี้หรือไม่? ข้อมูลจะถูกลบออกจากระบบอย่างถาวร"
        closeOnOutsideClick={false}
        confirmText="ลบข้อมูล"
        confirmColor="bg-red-600 hover:bg-red-700"
      />
    </div>
  );
};

const PriorityTag = ({ priority }) => {
  const style = getPriorityStyle(priority);
  return <span className={`whitespace-nowrap rounded-md border px-1.5 text-xs font-medium ${style.className}`}>สำคัญ{style.label}</span>;
};

const DueDate = ({ briefing, stacked = false }) => {
  const isOverdue = apiService.isBriefingOverdue(briefing);
  return (
    <span className={`inline-flex whitespace-nowrap text-sm ${stacked ? 'flex-col items-start gap-0.5' : 'items-center gap-1.5'} ${isOverdue ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
      <span className="inline-flex items-center gap-1.5"><Calendar size={14} className="shrink-0" />{formatDate(briefing.DueDate)}</span>
      {isOverdue && <span className="rounded-md bg-red-100 px-1.5 text-xs">เกินกำหนด</span>}
    </span>
  );
};

const Avatar = ({ person }) => (person.ProfileImage && person.ProfileImage !== 'has_image' ? (
  <img src={person.ProfileImage} alt="" className="h-7 w-7 shrink-0 rounded-full border-2 border-white bg-white object-cover" />
) : (
  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-blue-100 text-xs font-semibold text-blue-700">{person.Name?.charAt(0) || 'U'}</span>
));

// One person is shown by name; a group shows faces, the first name and how
// many more, with everyone listed on hover.
const Assignees = ({ briefing, allUsers }) => {
  if (isUnclaimedBriefing(briefing)) {
    return <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800"><UserPlus size={13} />รอคนรับ</span>;
  }
  const people = (briefing.Assignees || []).map(id => allUsers.find(u => String(u.ID) === String(id))).filter(Boolean);
  if (people.length === 0) return <span className="text-sm text-slate-400">-</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2" title={people.map(person => person.Name).join(', ')}>
      <span className="flex -space-x-2">{people.slice(0, 2).map(person => <Avatar key={person.ID} person={person} />)}</span>
      <span className="min-w-0 truncate text-sm text-slate-700">{people[0].Name?.split(' ')[0]}{people.length > 1 && ` +${people.length - 1}`}</span>
    </span>
  );
};

const PostStatus = ({ briefing, canManage, onToggle }) => {
  const posted = briefing.PostStatus === 'โพสแล้ว';
  const className = `inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${posted ? 'border-green-300 bg-green-50 text-green-800' : 'border-slate-300 bg-white text-slate-600'}`;
  const content = <>{posted ? <CheckCircle2 size={13} /> : <Clock size={13} />}{posted ? 'โพสแล้ว' : 'ยังไม่โพส'}</>;
  if (!canManage) return <span className={className}>{content}</span>;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onToggle(); }} title={posted ? 'กดเพื่อเปลี่ยนเป็นยังไม่โพส' : 'กดเพื่อเปลี่ยนเป็นโพสแล้ว'} className={`${className} transition hover:brightness-95`}>
      {content}
    </button>
  );
};

const BriefingCard = React.memo(({ briefing, allUsers, onClick, onDelete, onPostStatusToggle, onStatusChange, user }) => {
  const creator = allUsers.find(u => String(u.ID) === String(briefing.CreatorID));
  const isAdmin = user?.Role === 'Admin';
  const canChangeBriefing = canEditBriefingStatus({ briefing, userId: user?.ID, isAdmin });
  const canManagePostStatus = canChangeBriefing && (isAdmin || user?.Permissions?.canManagePostStatus);
  const canDeleteBriefing = canDeleteBriefingRecord({
    briefing, userId: user?.ID, isAdmin,
    isDepartmentHead: user?.Role === 'Head' && creator?.Department === user?.Department,
  });

  const lastViewed = user ? localStorage.getItem(`lastViewedBriefing_${user.ID}_${briefing.ID}`) : null;
  const updatedAt = briefing.UpdatedAt || briefing.CreatedAt;
  // It's unread if hasn't been viewed OR updated after last view AND the current user didn't make the last update.
  const isUnread = updatedAt && (!lastViewed || new Date(updatedAt) > new Date(lastViewed)) && String(briefing.LastUpdatedBy) !== String(user?.ID);

  return (
    <article
      onClick={onClick}
      style={briefing.CardColor ? { boxShadow: `inset 5px 0 0 ${briefing.CardColor}` } : undefined}
      className="panel group flex cursor-pointer flex-col p-4 transition-colors hover:border-blue-400"
    >
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span className="whitespace-nowrap">{briefing.RunningID}</span>
        <PriorityTag priority={briefing.Priority} />
        {isUnread && <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-pink-700"><span className="h-2 w-2 rounded-full bg-pink-600" />มีอัปเดต</span>}
        {canDeleteBriefing && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onDelete(); }} title="ลบบรีฟงาน" aria-label="ลบบรีฟงาน" className="-my-2 -mr-2 ml-auto rounded-lg p-2.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600">
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <h3 className="mt-1.5 line-clamp-2 font-semibold text-slate-900 group-hover:text-blue-700" title={briefing.Title || briefing.Detail}>{briefing.Title || briefing.Detail}</h3>
      {briefing.Title && <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{briefing.Detail}</p>}

      <div className="mt-auto space-y-3 pt-3">
        <DueDate briefing={briefing} />
        <div className="flex flex-wrap items-center gap-2">
          <StatusSelect status={normalizeBriefingStatus(briefing.Status)} statuses={CHANGEABLE_STATUSES} readOnly={!canChangeBriefing} onChange={onStatusChange} />
          <PostStatus briefing={briefing} canManage={canManagePostStatus} onToggle={onPostStatusToggle} />
          {briefing.PostDate && briefing.PostStatus === 'โพสแล้ว' && <span className="text-xs text-slate-500">{format(new Date(briefing.PostDate), 'd MMM', { locale: th })}</span>}
          {briefing.syncState === 'syncing' && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><RefreshCw size={12} className="animate-spin" />กำลังบันทึก…</span>}
          {briefing.syncState === 'success' && <span className="inline-flex items-center gap-1 text-xs text-green-700"><CheckCircle2 size={12} />บันทึกแล้ว</span>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-sm">
          <span className="min-w-0 truncate text-slate-500" title={creator?.Name}>จาก {creator?.Name?.split(' ')[0] || '-'}</span>
          <Assignees briefing={briefing} allUsers={allUsers} />
        </div>
      </div>
    </article>
  );
}, (prev, next) => {
  return (
    prev.briefing.ID === next.briefing.ID &&
    prev.briefing.Status === next.briefing.Status &&
    prev.briefing.PostStatus === next.briefing.PostStatus &&
    prev.briefing.PostDate === next.briefing.PostDate &&
    prev.briefing.syncState === next.briefing.syncState &&
    prev.briefing.UpdatedAt === next.briefing.UpdatedAt &&
    prev.user?.ID === next.user?.ID &&
    prev.allUsers.length === next.allUsers.length
  );
});

// --- Settings Modal Component ---
const BriefingSettingsModal = ({ isOpen, onClose, settings, onSave }) => {
  const [localSettings, setLocalSettings] = useState(settings);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300" onClick={onClose} />
      
      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-300">
        <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-600 rounded-xl shadow-lg shadow-blue-200">
              <Settings size={20} className="text-white" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">ตั้งค่าการแสดงผล</h3>
              <p className="text-xs text-slate-500">ปรับแต่งมุมมองบรีฟของคุณ</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white rounded-xl transition-colors border border-transparent hover:border-slate-200 shadow-sm">
            <X size={20} className="text-slate-400" />
          </button>
        </div>

        <div className="p-6 space-y-8">
          {/* Default View Selection */}
          <div className="space-y-4">
            <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
              มุมมองเริ่มต้นตอนเปิดหน้า
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button 
                onClick={() => setLocalSettings(prev => ({ ...prev, defaultView: 'list' }))}
                className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-2 ${localSettings.defaultView === 'list' ? 'border-blue-600 bg-blue-50/50 ring-4 ring-blue-500/10' : 'border-slate-100 hover:border-slate-200 bg-slate-50/30'}`}
              >
                <LayoutGrid size={24} className={localSettings.defaultView === 'list' ? 'text-blue-600' : 'text-slate-400'} />
                <span className={`text-xs font-bold ${localSettings.defaultView === 'list' ? 'text-blue-700' : 'text-slate-500'}`}>การ์ด</span>
              </button>
              <button 
                onClick={() => setLocalSettings(prev => ({ ...prev, defaultView: 'table' }))}
                className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-2 ${localSettings.defaultView === 'table' ? 'border-blue-600 bg-blue-50/50 ring-4 ring-blue-500/10' : 'border-slate-100 hover:border-slate-200 bg-slate-50/30'}`}
              >
                <List size={24} className={localSettings.defaultView === 'table' ? 'text-blue-600' : 'text-slate-400'} />
                <span className={`text-xs font-bold ${localSettings.defaultView === 'table' ? 'text-blue-700' : 'text-slate-500'}`}>ตาราง</span>
              </button>
            </div>
          </div>

          {/* Sort Order */}
          <div className="space-y-4">
            <label className="text-sm font-bold text-slate-700">การเรียงลำดับงาน (ทุกสถานะ)</label>
            <div className="grid grid-cols-2 gap-3">
              {BRIEFING_SORT_OPTIONS.map((option) => {
                const active = (localSettings.sortOrder || 'dueSoonest') === option.value;
                return <button key={option.value} type="button" onClick={() => setLocalSettings(prev => ({ ...prev, sortOrder: option.value }))} className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-1.5 text-center ${active ? 'border-blue-600 bg-blue-50/50 ring-4 ring-blue-500/10' : 'border-slate-100 hover:border-slate-200 bg-slate-50/30'}`}>
                  {option.value === 'dueSoonest' ? <Clock size={22} className={active ? 'text-blue-600' : 'text-slate-400'} /> : <Calendar size={22} className={active ? 'text-blue-600' : 'text-slate-400'} />}
                  <span className={`text-xs font-bold ${active ? 'text-blue-700' : 'text-slate-500'}`}>{option.label}</span>
                  <span className="text-xs text-slate-500">{option.hint}</span>
                </button>;
              })}
            </div>
          </div>

          {/* Items Per Page */}
          <div className="space-y-4">
            <label className="text-sm font-bold text-slate-700">จำนวนรายการต่อหน้า</label>
            <div className="grid grid-cols-3 gap-2">
              {[10, 20, 30, 40, 50, 100].map(num => (
                <button
                  key={num}
                  onClick={() => setLocalSettings(prev => ({ ...prev, itemsPerPage: num }))}
                  className={`py-2 px-3 rounded-xl border-2 text-xs font-bold transition-all ${localSettings.itemsPerPage === num ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-100 hover:border-slate-200 bg-slate-50 text-slate-500'}`}
                >
                  {num} รายการ
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-6 bg-slate-50/50 border-t border-slate-100 flex gap-3">
          <button onClick={onClose} className="flex-1 px-4 py-2.5 rounded-xl border-2 border-slate-200 font-bold text-slate-600 hover:bg-white transition-all">
            ยกเลิก
          </button>
          <button 
            onClick={() => {
              onSave(localSettings);
              onClose();
            }}
            className="flex-1 px-4 py-2.5 rounded-xl bg-blue-600 text-white font-bold shadow-lg shadow-blue-200 hover:bg-blue-700 transition-all active:scale-95"
          >
            บันทึกการตั้งค่า
          </button>
        </div>
      </div>
    </div>
  );
};
