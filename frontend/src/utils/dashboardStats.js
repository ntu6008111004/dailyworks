import { TASK_STATUSES, getStatusStyle } from './statusStyles.js';

// Numbers behind the dashboard, kept apart from the drawing so they can be
// tested on their own.

export const OTHER_STATUS = 'สถานะอื่น';
const DONE = 'เสร็จสิ้น';
const OPEN_STATUSES = TASK_STATUSES.filter((status) => status !== DONE);
const MAX_MONTHS = 12;

const statusOf = (task) => (TASK_STATUSES.includes(task?.Status) ? task.Status : OTHER_STATUS);

/**
 * Shares as whole percentages that always add up to 100 (largest remainder),
 * so the list never reads 81 + 11 + 5 + 4. A status that has work never shows
 * 0%; the caller prints "<1%" for it.
 */
export function toPercentages(counts) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return counts.map(() => 0);
  const exact = counts.map((count) => (count / total) * 100);
  const result = exact.map(Math.floor);
  const missing = 100 - result.reduce((sum, value) => sum + value, 0);
  exact.map((value, index) => ({ index, rest: value - result[index] }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
    .slice(0, missing)
    .forEach(({ index }) => { result[index] += 1; });
  return result;
}

/** Count and share per status. "สถานะอื่น" appears only when it holds work. */
export function summarizeStatuses(tasks = []) {
  const counts = tasks.reduce((acc, task) => {
    const status = statusOf(task);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});
  const statuses = counts[OTHER_STATUS] ? [...TASK_STATUSES, OTHER_STATUS] : TASK_STATUSES;
  const percentages = toPercentages(statuses.map((status) => counts[status] || 0));
  return {
    total: tasks.length,
    donePercent: percentages[statuses.indexOf(DONE)],
    items: statuses.map((status, index) => ({
      status,
      count: counts[status] || 0,
      percent: percentages[index],
      color: status === OTHER_STATUS ? '#475569' : getStatusStyle(status).color,
    })),
  };
}

export function tasksWithStatus(tasks = [], status) {
  return tasks.filter((task) => statusOf(task) === status);
}

const monthIndex = (key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;
const monthKey = (index) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

/**
 * Tasks per month of their start date (due date when there is none), done and
 * not done. Months without work are kept as zero so the time axis stays even.
 */
export function groupByMonth(tasks = [], maxMonths = MAX_MONTHS) {
  const months = new Map();
  tasks.forEach((task) => {
    const key = String(task?.StartDate || task?.DueDate || '').slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return;
    const month = months.get(key) || { done: 0, open: 0 };
    if (task.Status === DONE) month.done += 1;
    else month.open += 1;
    months.set(key, month);
  });
  if (months.size === 0) return [];
  const indexes = [...months.keys()].map(monthIndex);
  const last = Math.max(...indexes);
  const first = Math.max(Math.min(...indexes), last - maxMonths + 1);
  return Array.from({ length: last - first + 1 }, (_, offset) => {
    const key = monthKey(first + offset);
    const { done, open } = months.get(key) || { done: 0, open: 0 };
    return { key, done, open, total: done + open };
  });
}

/** Unfinished work per person, the most loaded first. */
export function groupOpenByPerson(tasks = []) {
  const people = new Map();
  tasks.forEach((task) => {
    if (!OPEN_STATUSES.includes(task?.Status)) return;
    const name = task.StaffName || 'ไม่ระบุชื่อ';
    const person = people.get(name) || { name, total: 0, counts: {} };
    person.total += 1;
    person.counts[task.Status] = (person.counts[task.Status] || 0) + 1;
    people.set(name, person);
  });
  return [...people.values()]
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'th'))
    .map((person) => ({
      ...person,
      segments: OPEN_STATUSES.map((status) => ({ status, count: person.counts[status] || 0, color: getStatusStyle(status).color })),
    }));
}
