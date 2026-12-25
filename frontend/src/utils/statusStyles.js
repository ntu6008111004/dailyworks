// One colour per status, on every page. Each page used to keep its own map, so
// รอตรวจ was purple on one, pink on another and amber on a third.
//
// The four task colours were checked for colour-blind readers as neighbours in
// a stacked bar (เสร็จสิ้น, รอตรวจ, กำลังทำ, ยังไม่เริ่ม). The old blue + purple
// pair looked identical to a deuteranope. Keep the order when stacking.
const SLATE = { color: '#94a3b8', pill: 'bg-slate-100 text-slate-700 border-slate-300', chip: 'bg-slate-100 text-slate-800 border-slate-400' };
const BLUE = { color: '#2563eb', pill: 'bg-blue-50 text-blue-800 border-blue-300', chip: 'bg-blue-50 text-blue-900 border-blue-600' };
const AMBER = { color: '#f59e0b', pill: 'bg-amber-50 text-amber-800 border-amber-300', chip: 'bg-amber-50 text-amber-900 border-amber-500' };
const GREEN = { color: '#15803d', pill: 'bg-green-50 text-green-800 border-green-300', chip: 'bg-green-50 text-green-900 border-green-700' };
const FUCHSIA = { color: '#c026d3', pill: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-300', chip: 'bg-fuchsia-50 text-fuchsia-900 border-fuchsia-600' };
const VIOLET = { color: '#7c3aed', pill: 'bg-violet-50 text-violet-800 border-violet-300', chip: 'bg-violet-50 text-violet-900 border-violet-600' };
const ORANGE = { color: '#ea580c', pill: 'bg-orange-50 text-orange-800 border-orange-300', chip: 'bg-orange-50 text-orange-900 border-orange-600' };
const SKY = { color: '#0284c7', pill: 'bg-sky-50 text-sky-800 border-sky-300', chip: 'bg-sky-50 text-sky-900 border-sky-600' };
const ZINC = { color: '#71717a', pill: 'bg-zinc-100 text-zinc-600 border-zinc-300', chip: 'bg-zinc-100 text-zinc-700 border-zinc-500' };
const RED = { color: '#dc2626', pill: 'bg-red-50 text-red-700 border-red-300', chip: 'bg-red-50 text-red-900 border-red-600' };

const STATUS_STYLES = {
  'ยังไม่เริ่ม': SLATE,
  'รอดำเนินการ': SLATE,
  'กำลังทำ': BLUE,
  'รอตรวจ': AMBER,
  'เสร็จสิ้น': GREEN,
  'ส่งตรวจ': FUCHSIA,
  'แก้ไข': VIOLET,
  'สั่งแก้ไข': ORANGE,
  'รอแก้ไข': ORANGE,
  'สั่งเพิ่มงาน': SKY,
  'ยกเลิกงาน': ZINC,
  'ล่าช้า': RED,
  'เกินกำหนด': RED,
};

export const getStatusStyle = (status) => STATUS_STYLES[status] || SLATE;

/** Daily-task statuses in the order they are stacked and listed. */
export const TASK_STATUSES = ['เสร็จสิ้น', 'รอตรวจ', 'กำลังทำ', 'ยังไม่เริ่ม'];

/** The same statuses in the order the work moves, for dropdowns. */
export const TASK_STATUS_FLOW = ['ยังไม่เริ่ม', 'กำลังทำ', 'รอตรวจ', 'เสร็จสิ้น'];

/** Dropdown options that carry the status colour as a dot. */
export const statusOptions = (statuses) => statuses.map((status) => ({
  value: status, label: status, color: getStatusStyle(status).color,
}));

export const PRIORITY_STYLES = {
  High: { label: 'สูง', className: 'bg-red-50 text-red-700 border-red-200' },
  Medium: { label: 'กลาง', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  Low: { label: 'ต่ำ', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const PRIORITY_ALIASES = { 'สูง': 'High', 'กลาง': 'Medium', 'ปานกลาง': 'Medium', 'ต่ำ': 'Low' };

export const getPriorityStyle = (priority) => PRIORITY_STYLES[PRIORITY_ALIASES[priority] || priority] || PRIORITY_STYLES.Medium;
