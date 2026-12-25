export const ROLE_LABELS = { Admin: 'ผู้ดูแลระบบ', Head: 'หัวหน้าแผนก', Staff: 'พนักงาน' };

export const ROLE_STYLES = {
  Admin: 'border-red-200 bg-red-50 text-red-700',
  Head: 'border-orange-200 bg-orange-50 text-orange-800',
  Staff: 'border-blue-200 bg-blue-50 text-blue-800',
};

export const EMPTY_PEOPLE_FILTER = { search: '', department: 'All', role: 'All' };

export function filterPeople(users = [], { search = '', department = 'All', role = 'All' } = {}) {
  const term = search.trim().toLowerCase();
  return users.filter((user) => (department === 'All' || user.Department === department)
    && (role === 'All' || user.Role === role)
    && (!term || `${user.Name || ''} ${user.Username || ''}`.toLowerCase().includes(term)));
}
