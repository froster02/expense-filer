// A second tab may import another batch between our read and write.
// Retry against the latest version instead of replacing that batch.
export async function mergeMonth(client, path, incoming) {
  for (let attempt=0; attempt<5; attempt++) {
    const {data: current,error} = await client.from('docs').select('data,updated_at').eq('path',path).maybeSingle();
    if (error) throw error;
    const rows = mergeRows(current?.data.rows ?? [], incoming);
    const data = {...current?.data, rows};
    const write = current
      ? client.from('docs').update({data}).eq('path',path).eq('updated_at',current.updated_at)
      : client.from('docs').insert({path,data});
    const result = await write.select('path').maybeSingle();
    if (result.error && result.error.code !== '23505') throw result.error;
    if (result.data) return rows;
  }
  throw new Error('Concurrent imports. Try syncing again.');
}

export function mergeRows(existing, incoming) {
  const byId = new Map(existing.map(r=>[r.id,r]));
  for (const row of incoming) if (!byId.has(row.id)) byId.set(row.id,row);
  return [...byId.values()].sort((a,b)=>a.ts-b.ts);
}
