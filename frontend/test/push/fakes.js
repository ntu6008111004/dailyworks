// A tiny in-memory stand-in for the Supabase client: enough of the query
// builder for the push code, which only filters with eq() and in().
function createFakeSupabase({ tables = {}, rpc = async () => ({ data: [], error: null }) } = {}) {
  const from = (name) => {
    tables[name] ??= [];
    const filters = [];
    let action = 'select';
    const matches = (row) => filters.every((filter) => filter(row));
    const run = () => {
      const rows = tables[name].filter(matches);
      if (action === 'delete') tables[name] = tables[name].filter((row) => !matches(row));
      return { data: action === 'select' ? rows.map((row) => ({ ...row })) : null, error: null };
    };
    const query = {
      select: () => query,
      delete: () => { action = 'delete'; return query; },
      limit: () => query,
      eq: (column, value) => { filters.push((row) => String(row[column]) === String(value)); return query; },
      in: (column, values) => { filters.push((row) => values.map(String).includes(String(row[column]))); return query; },
      maybeSingle: async () => ({ data: run().data[0] || null, error: null }),
      upsert: async (value, { onConflict }) => {
        const existing = tables[name].find((row) => row[onConflict] === value[onConflict]);
        if (existing) Object.assign(existing, value);
        else tables[name].push({ ...value });
        return { data: null, error: null };
      },
      then: (resolve) => resolve(run()),
    };
    return query;
  };
  return { from, rpc, tables };
}

const VAPID_ENV = { VAPID_PUBLIC_KEY: 'public', VAPID_PRIVATE_KEY: 'private' };

export { VAPID_ENV, createFakeSupabase };
