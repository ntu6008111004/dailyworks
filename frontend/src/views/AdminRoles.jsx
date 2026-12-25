import React, { useState, useEffect } from 'react';
import { Check, ShieldCheck, Save, RefreshCw } from 'lucide-react';
import { apiService } from '../services/api';
import { LoadingModal } from '../components/LoadingModal';
import toast from 'react-hot-toast';
import { PeopleFilter } from '../components/PeopleFilter';
import { EMPTY_PEOPLE_FILTER, ROLE_LABELS, ROLE_STYLES, filterPeople } from '../utils/people';

const DEFAULT_PERMISSIONS = {
  showDailySummary: true,
  showMonthlySummary: true,
  showFullTaskDetail: true,
  canCreateBriefing: false,
  canViewBriefingPage: false,
  canManagePostStatus: false,
  canViewReportsPage: true,
  canSubmitReport: true,
};

// `short` heads a table column under its group; `label` and `desc` spell it out.
const PERMISSION_GROUPS = [
  {
    name: 'หน้าจัดการงาน',
    items: [
      { key: 'showDailySummary', short: 'สรุปวันนี้', label: 'แสดงปุ่ม "สรุปวันนี้"', desc: 'ปุ่มสรุปงานประจำวันในหน้าจัดการงาน' },
      { key: 'showMonthlySummary', short: 'สรุปรายเดือน', label: 'แสดงปุ่ม "สรุปรายเดือน"', desc: 'ปุ่มสรุปงานรายเดือนในหน้าจัดการงาน' },
      { key: 'showFullTaskDetail', short: 'รายละเอียดเต็ม', label: 'แสดงรายละเอียดงานครบถ้วน', desc: 'ถ้าปิด ข้อความสรุปจะมีเฉพาะชื่อโปรเจค ไม่มีรายละเอียด' },
    ],
  },
  {
    name: 'บรีฟงาน',
    items: [
      { key: 'canViewBriefingPage', short: 'เข้าหน้าได้', label: 'เข้าถึงหน้าบรีฟงาน', desc: 'เปิดดูหน้าบรีฟงานได้' },
      { key: 'canCreateBriefing', short: 'สร้างบรีฟ', label: 'สร้างบรีฟงานได้', desc: 'สร้างและมอบหมายงานบรีฟได้' },
      { key: 'canManagePostStatus', short: 'สถานะโพสต์', label: 'จัดการสถานะโพสต์', desc: 'เปลี่ยนสถานะ "ยังไม่โพส" / "โพสแล้ว" ได้' },
    ],
  },
  {
    name: 'ส่งสรุปงาน',
    items: [
      { key: 'canViewReportsPage', short: 'เข้าหน้าได้', label: 'เข้าถึงหน้าส่งสรุปงาน', desc: 'เปิดดูสรุปงานของแผนกตัวเองได้' },
      { key: 'canSubmitReport', short: 'ส่งสรุปได้', label: 'ส่งสรุปงานได้', desc: 'สร้างสรุปงานและแนบไฟล์ได้ (ต้องเข้าหน้าได้ด้วย)' },
    ],
  },
];
const PERMISSIONS = PERMISSION_GROUPS.flatMap((group) => group.items);

const getPermissions = (user) => ({
  ...DEFAULT_PERMISSIONS,
  ...(user.Permissions && typeof user.Permissions === 'object' ? user.Permissions : {}),
});

const snapshot = (user) => PERMISSIONS.map(({ key }) => (getPermissions(user)[key] ? '1' : '0')).join('');

const PermissionBox = ({ checked, onChange, label }) => (
  <label className="relative inline-flex cursor-pointer items-center justify-center p-2" title={label}>
    <input type="checkbox" checked={checked} onChange={onChange} aria-label={label} className="peer sr-only" />
    <span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-blue-500/30 ${checked ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:border-slate-400'}`}>
      {checked && <Check size={16} strokeWidth={3} />}
    </span>
  </label>
);

export const AdminRoles = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState({}); // { [userId]: bool }
  const [savedState, setSavedState] = useState({}); // { [userId]: snapshot as stored }
  const [filter, setFilter] = useState(EMPTY_PEOPLE_FILTER);

  useEffect(() => {
    (async () => {
      try {
        await apiService.migrateUsersAddPermissions();
        await apiService.migrateUsersAddBriefingPermissions();
      } catch (err) {
        console.error('Migration failed:', err);
      }
      fetchUsers();
    })();
  }, []);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const data = await apiService.getUsers();
      setUsers(data || []);
      setSavedState(Object.fromEntries((data || []).map((item) => [item.ID, snapshot(item)])));
    } catch {
      toast.error('ไม่สามารถดึงข้อมูลผู้ใช้ได้');
    } finally {
      setLoading(false);
    }
  };

  const togglePermission = (userId, key) => {
    setUsers(prev =>
      prev.map(u => {
        if (u.ID !== userId) return u;
        const cur = getPermissions(u);
        const updated = { ...cur, [key]: !cur[key] };
        return { ...u, Permissions: updated };
      })
    );
  };

  const handleSaveUser = async (u) => {
    setSaving(prev => ({ ...prev, [u.ID]: true }));
    try {
      await apiService.updateUserPermissions(u.ID, getPermissions(u));
      setSavedState(prev => ({ ...prev, [u.ID]: snapshot(u) }));
      toast.success(`บันทึกสิทธิ์ของ ${u.Name} เรียบร้อย`);
    } catch (err) {
      toast.error('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setSaving(prev => ({ ...prev, [u.ID]: false }));
    }
  };

  const shownUsers = filterPeople(users, filter);
  const isDirty = (u) => savedState[u.ID] !== snapshot(u);
  const dirtyCount = users.filter(isDirty).length;

  const saveButton = (u) => (
    <button
      type="button"
      onClick={() => handleSaveUser(u)}
      disabled={saving[u.ID] || !isDirty(u)}
      className={`inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition-colors ${isDirty(u) ? 'bg-blue-600 text-white hover:bg-blue-700' : 'text-slate-400'}`}
    >
      {saving[u.ID] ? <RefreshCw size={15} className="animate-spin" /> : isDirty(u) ? <Save size={15} /> : <Check size={15} />}
      {isDirty(u) ? 'บันทึก' : 'บันทึกแล้ว'}
    </button>
  );

  const person = (u) => (
    <div className="min-w-0">
      <p className="font-semibold text-slate-900">{u.Name}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
        <span className={`whitespace-nowrap rounded-md border px-1.5 font-medium ${ROLE_STYLES[u.Role] || ROLE_STYLES.Staff}`}>{ROLE_LABELS[u.Role] || u.Role}</span>
        {u.Department}
      </p>
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <LoadingModal isOpen={loading} operation="loading" message="ข้อมูลสิทธิ์การใช้งาน" />

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ShieldCheck size={26} className="text-blue-600" />
            สิทธิ์การใช้งาน
          </h2>
          <p className="text-slate-500">ติ๊กเพื่อเปิดสิทธิ์ แล้วกดบันทึกท้ายแถวของแต่ละคน</p>
        </div>
        <div className="flex items-center gap-3">
          {dirtyCount > 0 && <span className="text-sm font-semibold text-amber-800">ยังไม่บันทึก {dirtyCount} คน</span>}
          <button type="button" onClick={fetchUsers} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            <RefreshCw size={16} />รีเฟรช
          </button>
        </div>
      </div>

      <PeopleFilter users={users} filter={filter} onChange={setFilter} />

      {!loading && shownUsers.length === 0 && <div className="panel p-12 text-center text-slate-500">ไม่พบผู้ใช้ตามตัวกรอง</div>}

      {shownUsers.length > 0 && (
        <>
          <div className="table-card hidden xl:block">
            <div className="custom-scrollbar max-h-[calc(100dvh-8rem)] overflow-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th rowSpan={2} className="z-20">พนักงาน</th>
                    {PERMISSION_GROUPS.map((group) => <th key={group.name} colSpan={group.items.length} className="h-10 border-l border-l-slate-200 !py-0 text-center">{group.name}</th>)}
                    <th rowSpan={2} className="border-l border-l-slate-200"><span className="sr-only">บันทึก</span></th>
                  </tr>
                  <tr>
                    {PERMISSION_GROUPS.map((group) => group.items.map((item, index) => (
                      <th key={item.key} title={item.desc} className={`!top-10 !px-2 !font-medium text-center ${index === 0 ? 'border-l border-l-slate-200' : ''}`}>{item.short}</th>
                    )))}
                  </tr>
                </thead>
                <tbody>
                  {shownUsers.map((u) => {
                    const perms = getPermissions(u);
                    return (
                      <tr key={u.ID}>
                        <td>{person(u)}</td>
                        {PERMISSION_GROUPS.map((group) => group.items.map((item, index) => (
                          <td key={item.key} className={`!px-2 !py-1.5 text-center ${index === 0 ? 'border-l border-l-slate-100' : ''}`}>
                            <PermissionBox checked={Boolean(perms[item.key])} onChange={() => togglePermission(u.ID, item.key)} label={`${u.Name}: ${item.label}`} />
                          </td>
                        )))}
                        <td className="w-32 border-l border-l-slate-100 !px-2 !py-1.5 text-center">{saveButton(u)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-3 xl:hidden">
            {shownUsers.map((u) => {
              const perms = getPermissions(u);
              return (
                <section key={u.ID} className="panel p-4">
                  <div className="flex items-start justify-between gap-3">{person(u)}{saveButton(u)}</div>
                  {PERMISSION_GROUPS.map((group) => (
                    <div key={group.name} className="mt-3 border-t border-slate-100 pt-3">
                      <h3 className="text-sm font-semibold text-slate-700">{group.name}</h3>
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3">
                        {group.items.map((item) => (
                          <div key={item.key} className="flex items-start gap-1">
                            <PermissionBox checked={Boolean(perms[item.key])} onChange={() => togglePermission(u.ID, item.key)} label={`${u.Name}: ${item.label}`} />
                            <p className="py-2 text-sm text-slate-800">{item.label}<span className="block text-xs text-slate-500">{item.desc}</span></p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
