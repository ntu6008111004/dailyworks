import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { formatBriefingPoints } from '../utils/briefingScore';
import { computeMemberScore } from '../utils/briefingMemberScore';
import { POINT_LEDGER_LABELS, getBangkokMonthRange } from '../utils/briefingPointLedger';
import { classifyBriefingProgress } from '../utils/briefingStatus';
import { getStatusStyle } from '../utils/statusStyles';
import { Users, X } from 'lucide-react';
import { LoadingModal } from '../components/LoadingModal';
import { CustomSelect } from '../components/CustomSelect';
import { CustomDatePicker } from '../components/CustomDatePicker';
import { FilterBar, FilterField } from '../components/FilterBar';

// Daily work always opens on the month being scored.
const CURRENT_MONTH = getBangkokMonthRange();

// "ดำเนินการ" gathers several statuses, so the three groups borrow the colours
// of the status that names them.
const PROGRESS = [
  { key: 'completed', label: 'เสร็จสิ้น', color: getStatusStyle('เสร็จสิ้น').color },
  { key: 'inProgress', label: 'กำลังดำเนินการ', color: getStatusStyle('กำลังทำ').color },
  { key: 'notStarted', label: 'ยังไม่เริ่ม', color: getStatusStyle('ยังไม่เริ่ม').color },
];

export const MyTeam = () => {
  const { user, getPositionName } = useAuth();
  const [allUsers, setAllUsers] = useState([]);
  const [allBriefings, setAllBriefings] = useState([]);
  const [allResponses, setAllResponses] = useState([]);
  const [pointLedger, setPointLedger] = useState([]);
  const [memberScores, setMemberScores] = useState([]);
  const [selectedLedgerMember, setSelectedLedgerMember] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filterDepartment, setFilterDepartment] = useState('All');
  
  // Date range filters (YYYY-MM-DD)
  const [startDate, setStartDate] = useState(CURRENT_MONTH.start);
  const [endDate, setEndDate] = useState(CURRENT_MONTH.end);

  const userRole = user?.Role || user?.role || 'Staff';
  const userDept = user?.Department || user?.department || '';
  const isAdmin = userRole === 'Admin';

  useEffect(() => {
    fetchInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchInitialData = async () => {
    setLoading(true);
    try {
      const [usersData, briefingsData, responsesData, ledgerData, memberScoreData] = await Promise.all([
        apiService.getUsers({ includeImage: true }),
        apiService.getBriefings(),
        apiService.getBriefingResponses(undefined, 'ID, BriefingID, UserID, Status, SubmittedAt, UpdatedAt'),
        apiService.getBriefingPointLedger({ viewerId: user?.ID || user?.id }).catch((error) => { console.warn('[MyTeam] point ledger unavailable', error); return []; }),
        apiService.getBriefingMemberScores(),
      ]);
      
      setAllUsers(usersData || []);
      setAllBriefings(briefingsData || []);
      setAllResponses(responsesData || []);
      setPointLedger(ledgerData || []);
      setMemberScores(memberScoreData || []);
      
      // Default filter for non-admins to their own department
      if (!isAdmin) {
        setFilterDepartment(userDept);
      }
    } catch (error) {
      console.error('Error fetching team data:', error);
    } finally {
      setLoading(false);
    }
  };

  const departments = useMemo(() => {
    const nonAdmins = allUsers.filter(u => u.Role !== 'Admin');
    const depts = new Set(nonAdmins.map(u => u.Department).filter(Boolean));
    return ['All', ...Array.from(depts).sort()];
  }, [allUsers]);

  const { teamMembers, stats } = useMemo(() => {
    // 1. Filter users based on department (exclude Admins)
    const nonAdminUsers = allUsers.filter(u => u.Role !== 'Admin');
    let filteredUsers = nonAdminUsers;
    if (filterDepartment !== 'All') {
      filteredUsers = nonAdminUsers.filter(u => u.Department === filterDepartment);
    } else if (!isAdmin) {
      // Non-admins (Heads) only see their department
      filteredUsers = nonAdminUsers.filter(u => u.Department === userDept);
    }

    // 2. Map stats per member
    const members = filteredUsers.map(member => {
      let completedCount = 0;
      let inProgressCount = 0;
      let notStartedCount = 0;
      let briefedCompletedCount = 0;
      let briefedInProgressCount = 0;
      let briefedNotStartedCount = 0;

      // Points and deductions share one rulebook with the personal dashboard.
      const score = computeMemberScore({ briefings: allBriefings, responses: allResponses, ledger: pointLedger, memberScores, memberId: member.ID, startDate, endDate });

      allBriefings.forEach(b => {
        const isCreator = String(b.CreatorID) === String(member.ID);
        const isAssignee = Array.isArray(b.Assignees) && b.Assignees.some(id => String(id) === String(member.ID));
        
        if (!isCreator && !isAssignee) return;
        
        // Check date filter range based on overall status (matches activeBriefings card calculation)
        const dateStr = b.Status === 'เสร็จสิ้น' 
          ? (b.CompletedAt || b.UpdatedAt || b.CreatedAt)
          : (b.StartDate || b.CreatedAt);
          
        if (dateStr) {
          const targetDate = dateStr.slice(0, 10); // YYYY-MM-DD
          if (startDate && targetDate < startDate) return;
          if (endDate && targetDate > endDate) return;
        }

        // Assignee and Creator roles for counts to prevent duplicate count on same user
        const isUserAssignee = isAssignee;
        const isUserCreator = isCreator && !isAssignee;

        if (isUserAssignee) {
          const bucket = classifyBriefingProgress(b.Status);
          if (bucket === 'completed') completedCount++;
          else if (bucket === 'inProgress') inProgressCount++;
          else if (bucket === 'notStarted') notStartedCount++;
        } else if (isUserCreator) {
          const bucket = classifyBriefingProgress(b.Status);
          if (bucket === 'completed') briefedCompletedCount++;
          else if (bucket === 'inProgress') briefedInProgressCount++;
          else if (bucket === 'notStarted') briefedNotStartedCount++;
        }
      });
      
      return {
        ...member,
        totalPoints: score.totalPoints,
        netPoints: score.netPoints,
        specialPoints: score.specialPoints,
        deductionSummary: score.deductionSummary,
        ledgerEntries: score.ledgerEntries,
        completedCount,
        inProgressCount,
        notStartedCount,
        briefedCompletedCount,
        briefedInProgressCount,
        briefedNotStartedCount
      };
    });
    
    // Sort: total points descending (leaderboard style)
    members.sort((a, b) => b.netPoints - a.netPoints);

    // 4. Calculate total team statistics by summing individual unique briefings related to the filtered users
    let teamCompleted = 0;
    let teamInProgress = 0;
    let teamNotStarted = 0;

    const filteredUserIds = new Set(filteredUsers.map(u => String(u.ID)));

    allBriefings.forEach(b => {
      const isCreatorInTeam = filteredUserIds.has(String(b.CreatorID));
      const hasAssigneeInTeam = Array.isArray(b.Assignees) && b.Assignees.some(id => filteredUserIds.has(String(id)));

      if (!isCreatorInTeam && !hasAssigneeInTeam) return;

      const dateStr = b.Status === 'เสร็จสิ้น' 
        ? (b.CompletedAt || b.UpdatedAt || b.CreatedAt)
        : (b.StartDate || b.CreatedAt);
        
      if (dateStr) {
        const targetDate = dateStr.slice(0, 10);
        if (startDate && targetDate < startDate) return;
        if (endDate && targetDate > endDate) return;
      }

      const bucket = classifyBriefingProgress(b.Status);
      if (bucket === 'completed') teamCompleted++;
      else if (bucket === 'inProgress') teamInProgress++;
      else if (bucket === 'notStarted') teamNotStarted++;
    });

    const teamStats = {
      totalMembers: members.length,
      totalPointsAcrossTeam: members.reduce((sum, m) => sum + m.totalPoints, 0),
      totalDeductionsAcrossTeam: members.reduce((sum, m) => sum + m.deductionSummary.netDeduction, 0),
      totalNetPointsAcrossTeam: members.reduce((sum, m) => sum + m.netPoints, 0),
      totalSpecialPointsAcrossTeam: members.reduce((sum, m) => sum + m.specialPoints, 0),
      totalCompletedAcrossTeam: teamCompleted,
      totalInProgressAcrossTeam: teamInProgress,
      totalNotStartedAcrossTeam: teamNotStarted
    };

    return { teamMembers: members, stats: teamStats };
  }, [allUsers, allBriefings, allResponses, pointLedger, memberScores, filterDepartment, isAdmin, userDept, startDate, endDate]);

  const activeFilterCount = [isAdmin && filterDepartment !== 'All', startDate !== CURRENT_MONTH.start, endDate !== CURRENT_MONTH.end].filter(Boolean).length;
  const teamProgress = {
    completed: stats.totalCompletedAcrossTeam,
    inProgress: stats.totalInProgressAcrossTeam,
    notStarted: stats.totalNotStartedAcrossTeam,
  };

  const handleResetFilters = () => {
    setStartDate(CURRENT_MONTH.start);
    setEndDate(CURRENT_MONTH.end);
    if (isAdmin) {
      setFilterDepartment('All');
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <LoadingModal isOpen={loading} operation="loading" message="ข้อมูลทีม" />

      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-bold text-slate-900">
          <Users className="text-blue-600" /> ผลงานและคะแนนของทีม
          {!isAdmin && <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-sm font-medium text-blue-800">{userDept}</span>}
        </h2>
        <p className="text-slate-500">คะแนนสะสมและสถานะงานบรีฟของลูกทีม เปิดมาจะเห็นเดือนนี้</p>
      </div>

      <FilterBar activeCount={activeFilterCount} onClear={handleResetFilters}>
        {isAdmin && (
          <FilterField label="แผนก">
            <CustomSelect ariaLabel="แผนก" value={filterDepartment} neutralValue="All" onChange={setFilterDepartment} options={departments.map(d => ({ label: d === 'All' ? 'ทุกแผนก' : d, value: d }))} />
          </FilterField>
        )}
        <FilterField label="ตั้งแต่วันที่">
          <CustomDatePicker filter ariaLabel="ตั้งแต่วันที่" value={startDate} onChange={setStartDate} />
        </FilterField>
        <FilterField label="ถึงวันที่">
          <CustomDatePicker filter ariaLabel="ถึงวันที่" value={endDate} onChange={setEndDate} popperPlacement="bottom-end" />
        </FilterField>
      </FilterBar>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="panel p-5">
          <h3 className="text-base font-semibold text-slate-800">คะแนนรวมของทีม</h3>
          <p className="mt-1 text-4xl font-bold text-indigo-700">{formatBriefingPoints(stats.totalNetPointsAcrossTeam)} <span className="text-base font-normal text-slate-500">คะแนนหลังหัก · {stats.totalMembers} คน</span></p>
          <dl className="mt-4 grid grid-cols-3 gap-2">
            <Figure label="ได้มา" value={formatBriefingPoints(stats.totalPointsAcrossTeam)} />
            <Figure label="ถูกหัก" value={formatDeduction(stats.totalDeductionsAcrossTeam)} tone={stats.totalDeductionsAcrossTeam > 0 ? 'text-red-700' : undefined} />
            <Figure label="คะแนนพิเศษ" value={formatBriefingPoints(stats.totalSpecialPointsAcrossTeam)} />
          </dl>
        </section>
        <section className="panel p-5">
          <h3 className="text-base font-semibold text-slate-800">งานบรีฟของทีม</h3>
          <p className="mt-1 text-4xl font-bold text-slate-900">{(teamProgress.completed + teamProgress.inProgress + teamProgress.notStarted).toLocaleString()} <span className="text-base font-normal text-slate-500">งาน</span></p>
          <dl className="mt-4 grid grid-cols-3 gap-2">
            {PROGRESS.map(({ key, label, color }) => <Figure key={key} label={label} color={color} value={teamProgress[key].toLocaleString()} />)}
          </dl>
        </section>
      </div>

      <div className="table-card @container">
        <div className="custom-scrollbar overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="num hidden w-12 @lg:table-cell">อันดับ</th>
                <th>พนักงาน</th>
                <th className="num">คะแนนหลังหัก</th>
                <th className="num hidden @2xl:table-cell">ได้มา</th>
                <th className="num">ถูกหัก</th>
                <th className="num hidden @2xl:table-cell">พิเศษ</th>
                <th className="hidden w-72 @4xl:table-cell">
                  <span className="flex items-center gap-3 font-medium">{PROGRESS.map(({ key, label, color }) => <span key={key} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />{label}</span>)}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {teamMembers.length === 0 && !loading ? (
                <tr>
                  <td colSpan="7" className="text-center">
                    <div className="flex flex-col items-center gap-2 py-10 text-slate-500">
                      <Users size={32} className="text-slate-300" />
                      <p>ไม่พบสมาชิกในทีม</p>
                    </div>
                  </td>
                </tr>
              ) : teamMembers.map((member, index) => (
                <tr key={member.ID}>
                  <td className="num hidden text-slate-500 @lg:table-cell">{index + 1}</td>
                  <td>
                    <div className="flex items-center gap-3">
                      <span className="hidden h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 font-semibold text-slate-600 @lg:flex">
                        {member.ProfileImage && member.ProfileImage !== 'has_image' ? (
                          <img src={member.ProfileImage} alt="" className="h-full w-full object-cover" />
                        ) : (
                          (member.Name || member.Username || 'U').charAt(0).toUpperCase()
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{member.Name}</p>
                        <p className="text-xs text-slate-500">{[getPositionName(member.Position), member.Department].filter(Boolean).join(' · ')}</p>
                        <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-700 @4xl:hidden">
                          {PROGRESS.map(({ key, label, color }) => <span key={key} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />{label} {getProgressCounts(member)[key]}</span>)}
                        </p>
                        <p className="text-xs text-slate-500 @2xl:hidden">ได้มา {formatBriefingPoints(member.totalPoints)} · พิเศษ {formatBriefingPoints(member.specialPoints)}</p>
                      </div>
                    </div>
                  </td>
                  <td className="num text-lg font-bold text-indigo-700">{formatBriefingPoints(member.netPoints)}</td>
                  <td className="num hidden @2xl:table-cell">{formatBriefingPoints(member.totalPoints)}</td>
                  <td className="num">
                    {member.ledgerEntries.length > 0 ? (
                      <button type="button" onClick={() => setSelectedLedgerMember(member)} title="ดูรายการที่ถูกหัก" className={`rounded-lg border px-2.5 py-1 font-semibold ${member.deductionSummary.netDeduction > 0 ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>
                        {formatDeduction(member.deductionSummary.netDeduction)}
                      </button>
                    ) : <span className="text-slate-400">0</span>}
                  </td>
                  <td className="num hidden @2xl:table-cell">{member.specialPoints > 0 ? formatBriefingPoints(member.specialPoints) : <span className="text-slate-400">0</span>}</td>
                  <td className="hidden @4xl:table-cell"><MemberProgress member={member} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {selectedLedgerMember && <LedgerDetailModal member={selectedLedgerMember} onClose={() => setSelectedLedgerMember(null)} />}
    </div>
  );
};

const getProgressCounts = (member) => ({
  completed: member.completedCount + member.briefedCompletedCount,
  inProgress: member.inProgressCount + member.briefedInProgressCount,
  notStarted: member.notStartedCount + member.briefedNotStartedCount,
});

const formatDeduction = (points) => `${points > 0 ? '−' : ''}${formatBriefingPoints(points)}`;

const Figure = ({ label, value, color, tone = 'text-slate-900' }) => (
  <div className="rounded-xl bg-slate-50 px-3 py-2.5">
    <dt className="flex items-center gap-1.5 text-sm text-slate-600">{color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />}{label}</dt>
    <dd className={`text-xl font-semibold ${tone}`}>{value}</dd>
  </div>
);

// Work received and work briefed to others are added together on the bar; the
// line under it says how much of it the person handed out.
const MemberProgress = ({ member }) => {
  const counts = getProgressCounts(member);
  const total = counts.completed + counts.inProgress + counts.notStarted;
  if (total === 0) return <span className="text-slate-400">ไม่มีงานในช่วงนี้</span>;
  const received = member.completedCount + member.inProgressCount + member.notStartedCount;
  const briefed = total - received;
  return (
    <div title={PROGRESS.map(({ key, label }) => `${label} ${counts[key]}`).join(', ')}>
      <div className="grid grid-cols-3 text-sm font-semibold tabular-nums text-slate-900">
        {PROGRESS.map(({ key, color }) => (
          <span key={key} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />{counts[key]}</span>
        ))}
      </div>
      <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {PROGRESS.filter(({ key }) => counts[key] > 0).map(({ key, color }) => <span key={key} className="h-full" style={{ flexGrow: counts[key], flexBasis: 0, backgroundColor: color }} />)}
      </div>
      <p className="mt-1 text-xs text-slate-500">รับมอบ {received} งาน{briefed > 0 && ` · มอบหมายให้คนอื่น ${briefed} งาน`}</p>
    </div>
  );
};

const LedgerDetailModal = ({ member, onClose }) => (
  <div className="fixed inset-0 z-[350] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-6">
    <div className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-rose-50 to-white px-5 py-4">
        <div><p className="text-xs font-bold text-rose-600">รายละเอียดคะแนนที่ถูกหัก</p><h3 className="text-lg font-black text-slate-900">{member.Name}</h3><p className="text-xs text-slate-500">หัก {formatBriefingPoints(member.deductionSummary.deducted)} · คืน {formatBriefingPoints(member.deductionSummary.refunded)} · สุทธิ {formatBriefingPoints(member.deductionSummary.netDeduction)}</p></div>
        <button onClick={onClose} aria-label="ปิด" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>
      </header>
      <div className="overflow-y-auto p-4 sm:p-5">
        {member.ledgerEntries.length ? <div className="space-y-3">{member.ledgerEntries.map((entry) => {
          const isRefund = entry.EntryType === 'LATE_REFUND';
          return <article key={entry.ID} className={`rounded-2xl border p-3 ${isRefund ? 'border-emerald-100 bg-emerald-50/60' : 'border-rose-100 bg-rose-50/50'}`}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className={`text-sm font-black ${isRefund ? 'text-emerald-700' : 'text-rose-700'}`}>{POINT_LEDGER_LABELS[entry.EntryType] || entry.EntryType} {isRefund ? '+' : '-'}{formatBriefingPoints(entry.Points)} คะแนน</p><p className="mt-0.5 text-xs font-bold text-slate-700">{entry.RunningID || entry.BriefingID} · {entry.Title || 'งานบรีฟ'}</p></div><time className="text-xs text-slate-500">{new Date(entry.CreatedAt).toLocaleString('th-TH')}</time></div>{entry.LateDays > 0 && <p className="mt-2 text-xs text-slate-600">ล่าช้า {entry.LateDays} วัน</p>}{entry.Comment && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{entry.Comment}</p>}<p className="mt-2 text-xs text-slate-500">ผู้ดำเนินการ: {entry.ReviewerName || 'ระบบอัตโนมัติ'}</p></article>;
        })}</div> : <div className="py-12 text-center text-sm text-slate-400">ไม่มีรายการหักคะแนนในช่วงวันที่เลือก</div>}
      </div>
    </div>
  </div>
);
