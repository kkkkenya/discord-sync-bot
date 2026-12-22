// Fakes for tests: global fetch answers as Discord's REST API and Supabase's PostgREST, in memory. Nothing leaves the PC.
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_SERVICE_KEY = 'test';
process.env.DISCORD_TOKEN = 'test';

const PKEYS = { community_state: ['key'], log_milestones: ['user_id', 'milestone_id'], log_tracks: ['user_id', 'id'], group_members: ['group_id', 'user_id'], log_members: ['user_id'] };
const reply = (body, status = 200) => new Response(body === undefined ? '' : JSON.stringify(body), { status });

function matches(row, key, expr) {
  const [op, ...rest] = expr.split('.');
  const v = rest.join('.');
  const x = String(row[key]);
  if (op === 'eq') return x === v;
  if (op === 'neq') return x !== v;
  if (op === 'gte') return x >= v;
  if (op === 'lte') return x <= v;
  if (op === 'like') return new RegExp(`^${v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(x);
  if (op === 'in') return v.slice(1, -1).split(',').map((s) => s.replace(/"/g, '')).includes(x);
  throw new Error(`fake db: ${key}=${expr}`);
}

function supabase(tables, method, url, body, prefer) {
  const u = new URL(url);
  const path = u.pathname.replace('/rest/v1/', '');
  const table = (tables[path] ||= []);
  const filters = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'and'].includes(k));
  const found = () => table.filter((r) => filters.every(([k, e]) => matches(r, k, e)));
  if (method === 'GET') {
    let rows = found();
    const order = u.searchParams.get('order');
    if (order) {
      const [k, dir] = order.split(',')[0].split('.');
      rows = [...rows].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    const offset = Number(u.searchParams.get('offset') || 0);
    rows = rows.slice(offset, offset + Number(u.searchParams.get('limit') || 1000));
    const embed = u.searchParams.get('select')?.includes('group_members(');
    return reply(rows.map((r) => ({ ...r, ...(embed && { group_members: (tables.group_members || []).filter((m) => m.group_id === r.id) }) })));
  }
  if (method === 'POST') {
    const keys = u.searchParams.get('on_conflict')?.split(',') || PKEYS[path];
    const out = [];
    for (const row of [].concat(body)) {
      const same = keys && table.find((r) => keys.every((k) => String(r[k]) === String(row[k])));
      if (same) {
        if (prefer.includes('ignore-duplicates')) continue;
        if (!prefer.includes('merge-duplicates')) return reply({ message: 'duplicate key' }, 409);
        Object.assign(same, row);
        out.push(same);
        continue;
      }
      const added = { id: table.length + 1, created_at: new Date().toISOString(), ...row };
      table.push(added);
      out.push(added);
    }
    return reply(out, 201);
  }
  const hit = found();
  if (method === 'PATCH') hit.forEach((r) => Object.assign(r, body));
  if (method === 'DELETE') tables[path] = table.filter((r) => !hit.includes(r));
  return reply(hit);
}

// discord(method, path, body) → a value to answer with, or a Response; undefined answers {}.
export function fakeFetch({ discord = () => undefined, tables = {} } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (url.startsWith('http://supabase.test')) return supabase(tables, method, url, body, init.headers?.Prefer || '');
    const path = url.replace('https://discord.com/api/v10', '');
    calls.push({ method, path, body });
    const out = await discord(method, path, body);
    return out instanceof Response ? out : reply(out ?? {});
  };
  return { calls, tables };
}
export const gone = (code = 10007, status = 404) => new Response(JSON.stringify({ code }), { status });

// A guild for the daily job: members, the #payments history, and every other call answered with {}.
export function guild({ members = [], payments = [], roles = [], on = () => undefined, tables } = {}) {
  return fakeFetch({
    tables,
    discord: (method, path, body) => {
      const special = on(method, path, body);
      if (special !== undefined) return special;
      if (method === 'GET' && path.includes('/members?')) return members;
      if (method === 'GET' && path.endsWith('/roles')) return roles;
      if (method === 'GET' && path.includes('/messages?')) return path.includes('before=') ? [] : payments;
      if (method === 'GET' && path.endsWith('/channels')) return [];
      return undefined;
    },
  });
}
export const member = (id, roles, extra = {}) => ({ user: { id, username: `u${id}` }, roles, joined_at: '2026-10-15T10:00:00Z', ...extra });
