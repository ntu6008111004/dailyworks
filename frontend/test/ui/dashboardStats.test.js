import { describe, expect, it } from 'vitest';
import { OTHER_STATUS, groupByMonth, groupOpenByPerson, summarizeStatuses, tasksWithStatus, toPercentages } from '../../src/utils/dashboardStats';
import { filterPeople } from '../../src/utils/people';

const task = (Status, StartDate = '2026-12-01', StaffName = 'ก', extra = {}) => ({ Status, StartDate, StaffName, ...extra });

describe('dashboard numbers', () => {
  it('shares always add up to 100', () => {
    expect(toPercentages([1, 1, 1]).reduce((a, b) => a + b)).toBe(100);
    expect(toPercentages([787, 33, 48, 106]).reduce((a, b) => a + b)).toBe(100);
    expect(toPercentages([0, 0])).toEqual([0, 0]);
  });

  it('every task is counted once, including a status outside the four', () => {
    const tasks = [task('เสร็จสิ้น'), task('เสร็จสิ้น'), task('กำลังทำ'), task('ล่าช้า')];
    const summary = summarizeStatuses(tasks);
    expect(summary.total).toBe(4);
    expect(summary.donePercent).toBe(50);
    expect(summary.items.reduce((sum, item) => sum + item.count, 0)).toBe(4);
    expect(summary.items.at(-1)).toMatchObject({ status: OTHER_STATUS, count: 1 });
    expect(tasksWithStatus(tasks, OTHER_STATUS)).toEqual([tasks[3]]);
    expect(summarizeStatuses([]).items.map((item) => item.status)).not.toContain(OTHER_STATUS);
  });

  it('months run without gaps across a year end and keep the newest twelve', () => {
    const months = groupByMonth([task('เสร็จสิ้น', '2026-11-30'), task('กำลังทำ', '2027-01-02'), task('ยังไม่เริ่ม', null, 'ก', { DueDate: '2027-01-05' }), task('กำลังทำ', 'ไม่ใช่วันที่')]);
    expect(months).toEqual([
      { key: '2026-11', done: 1, open: 0, total: 1 },
      { key: '2026-12', done: 0, open: 0, total: 0 },
      { key: '2027-01', done: 0, open: 2, total: 2 },
    ]);
    expect(groupByMonth([task('เสร็จสิ้น', '2024-01-01'), task('เสร็จสิ้น', '2026-12-01')])).toHaveLength(12);
    expect(groupByMonth([])).toEqual([]);
  });

  it('lists only unfinished work per person, most loaded first', () => {
    const people = groupOpenByPerson([task('เสร็จสิ้น'), task('กำลังทำ'), task('รอตรวจ', undefined, 'ข'), task('ยังไม่เริ่ม', undefined, 'ข')]);
    expect(people.map(({ name, total }) => [name, total])).toEqual([['ข', 2], ['ก', 1]]);
    people.forEach((person) => expect(person.segments.reduce((sum, segment) => sum + segment.count, 0)).toBe(person.total));
  });
});

it('people filter matches name or username within the chosen department and role', () => {
  const users = [{ Name: 'สมชาย', Username: 'Somchai', Department: 'IT', Role: 'Staff' }, { Name: 'วิภา', Username: 'wipa', Department: 'HR', Role: 'Head' }];
  expect(filterPeople(users, { search: 'somCHAI' })).toEqual([users[0]]);
  expect(filterPeople(users, { department: 'HR', role: 'Head' })).toEqual([users[1]]);
  expect(filterPeople(users, { search: 'วิภา', department: 'IT' })).toEqual([]);
  expect(filterPeople(users)).toEqual(users);
});
