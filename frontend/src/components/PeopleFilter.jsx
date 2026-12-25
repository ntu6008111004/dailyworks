import React from 'react';
import { CustomSelect } from './CustomSelect';
import { FilterBar, FilterField } from './FilterBar';
import { ROLE_LABELS } from '../utils/people';

/** Search, department and role filters for the account pages. */
export const PeopleFilter = ({ users, filter, onChange }) => {
  const departments = [...new Set(users.map((user) => user.Department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
  const set = (patch) => onChange({ ...filter, ...patch });
  return (
    <FilterBar
      search={filter.search}
      onSearch={(search) => set({ search })}
      searchPlaceholder="ค้นหาชื่อ หรือชื่อผู้ใช้..."
      activeCount={[filter.department !== 'All', filter.role !== 'All'].filter(Boolean).length}
      onClear={() => onChange({ search: '', department: 'All', role: 'All' })}
    >
      <FilterField label="แผนก">
        <CustomSelect ariaLabel="แผนก" value={filter.department} neutralValue="All" onChange={(department) => set({ department })} options={[{ label: 'ทุกแผนก', value: 'All' }, ...departments]} />
      </FilterField>
      <FilterField label="ระดับ">
        <CustomSelect ariaLabel="ระดับ" value={filter.role} neutralValue="All" onChange={(role) => set({ role })} options={[{ label: 'ทุกระดับ', value: 'All' }, ...Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))]} />
      </FilterField>
    </FilterBar>
  );
};
