// Small document store over the `docs` table, shaped like the API the original page used:
// db.doc('months/2026-01').get()/set()/delete(), db.collection('marks').get().
// Row level security limits every query to the signed-in user's own rows.
import { sb } from './supabase.js';

const snap = (path, data) => ({ id: path.slice(path.indexOf('/') + 1), exists: data != null, data: () => data });
const fail = (error) => { const e = new Error(error.message); e.code = error.code; throw e; };

export function makeDb(userId) {
  return {
    doc(path) {
      return {
        async get() {
          const { data, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
          if (error) fail(error);
          return snap(path, data ? data.data : null);
        },
        async set(value) {
          const { error } = await sb.from('docs').upsert({ user_id: userId, path, data: value }, { onConflict: 'user_id,path' });
          if (error) fail(error);
        },
        async delete() {
          const { error } = await sb.from('docs').delete().eq('path', path);
          if (error) fail(error);
        },
      };
    },
    collection(name) {
      return {
        async get() {
          const out = [];
          for (let from = 0; ; from += 1000) {
            const { data, error } = await sb.from('docs').select('path,data').like('path', name + '/%').order('path').range(from, from + 999);
            if (error) fail(error);
            out.push(...data);
            if (data.length < 1000) break;
          }
          return { docs: out.map((r) => snap(r.path, r.data)) };
        },
      };
    },
  };
}
