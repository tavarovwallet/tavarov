// D1 is authoritative for unique order reservations and background work.
// Keep full invoices and credentials in their existing KV namespaces.
const ready = new WeakMap();
const schema = [
  'CREATE TABLE IF NOT EXISTS pay_orders (id TEXT PRIMARY KEY, h TEXT NOT NULL, expires INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS pay_orders_exp ON pay_orders(expires)',
  'CREATE TABLE IF NOT EXISTS pay_recent (account TEXT, h TEXT, created INTEGER NOT NULL, PRIMARY KEY(account,h))',
  'CREATE INDEX IF NOT EXISTS pay_recent_order ON pay_recent(account,created)',
  'CREATE INDEX IF NOT EXISTS pay_recent_cleanup ON pay_recent(created)',
  'CREATE TABLE IF NOT EXISTS pay_jobs (kind TEXT, id TEXT, due INTEGER NOT NULL, payload TEXT, lease INTEGER DEFAULT 0, tries INTEGER DEFAULT 0, PRIMARY KEY(kind,id))',
  'CREATE INDEX IF NOT EXISTS pay_due ON pay_jobs(kind,due)',
  'CREATE TABLE IF NOT EXISTS pay_cursor (network TEXT PRIMARY KEY, height INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS pay_donations (recipient TEXT, h TEXT, stamp INTEGER, meta TEXT, PRIMARY KEY(recipient,h))',
  'CREATE INDEX IF NOT EXISTS pay_feed ON pay_donations(recipient,stamp)',
  'CREATE INDEX IF NOT EXISTS pay_cleanup ON pay_donations(stamp)',
  'CREATE TABLE IF NOT EXISTS pay_shops (id TEXT PRIMARY KEY, app TEXT, host TEXT, created INTEGER NOT NULL)',
  // functions/api/stand.js: the amount an open sale of the web till lends to its printed code
  'CREATE TABLE IF NOT EXISTS till_stand (c TEXT PRIMARY KEY, a TEXT NOT NULL, i TEXT NOT NULL, n INTEGER NOT NULL, until INTEGER NOT NULL)',
  // functions/api/_limit.js, mayPay: how many times a day our money paid somebody's network fee
  'CREATE TABLE IF NOT EXISTS paid_day (day INTEGER, who TEXT, n INTEGER NOT NULL, PRIMARY KEY(day,who))'
];
export async function database(env){
  const db = env.PAYMENTS_DB || env.ADMIN_STATS;
  if (!db) throw new Error('D1 payment storage is required');
  if (!ready.has(db)) ready.set(db, db.batch(schema.map(q => db.prepare(q))).catch(err => {
    ready.delete(db); throw err;
  }));
  await ready.get(db);
  return db;
}
export async function orderRecord(env,id){
  return (await database(env)).prepare('SELECT h,paid FROM pay_orders WHERE id=?').bind(id).first();
}
export async function claimOrder(env,id,previous,h,expires){
  const db = await database(env);
  const result = previous
    ? await db.prepare('UPDATE pay_orders SET h=?,expires=? WHERE id=? AND h=? AND paid=0').bind(h,expires,id,previous).run()
    : await db.prepare('INSERT OR IGNORE INTO pay_orders(id,h,expires) VALUES(?,?,?)').bind(id,h,expires).run();
  return result.meta.changes === 1;
}
export async function markPaid(env,id,h){
  await (await database(env)).prepare('UPDATE pay_orders SET paid=1 WHERE id=? AND h=? AND paid=0').bind(id,h).run();
}
export async function schedule(env,kind,id,due,payload=null){
  const db = await database(env);
  await db.prepare('INSERT INTO pay_jobs(kind,id,due,payload) VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET due=min(due,excluded.due)')
    .bind(kind,id,due,JSON.stringify(payload)).run();
}
// Each attempt has a generation. A late worker cannot clear a newer lease.
export async function take(env,kind,now,limit){
  const db = await database(env);
  const rows = await db.prepare('UPDATE pay_jobs SET lease=?,tries=tries+1 WHERE rowid IN (SELECT rowid FROM pay_jobs WHERE kind=? AND due<=? AND lease<=? ORDER BY due,id LIMIT ?) RETURNING *')
    .bind(now+120,kind,now,now,limit).all();
  return rows.results.map(r=>({...r,payload:JSON.parse(r.payload)}));
}
export async function finish(env,job,next=null){
  const db = await database(env);
  const params = [job.kind,job.id,job.tries];
  if (next == null) await db.prepare('DELETE FROM pay_jobs WHERE kind=? AND id=? AND tries=?').bind(...params).run();
  else await db.prepare('UPDATE pay_jobs SET due=?,lease=0 WHERE kind=? AND id=? AND tries=?').bind(next,...params).run();
}
export async function runJobs(env,kind,now,count,work){
  const jobs = await take(env,kind,now,count);
  let failed=0;
  for (const job of jobs){
    try{ await finish(env,job,await work(job)); }
    catch{
      failed++;
      try{ await finish(env,job,now+Math.min(3600,60*2**Math.min(6,job.tries-1))); }
      catch{ /* the lease expires even if D1 was temporarily unavailable */ }
    }
  }
  return { checked:jobs.length,failed };
}
// depth: how far back the public nodes still return logs. A cursor older than
// that can never be read again, so start from what is left, not from a dead end.
// size: the overlap read again every time; reach: how much one run may take when
// it has fallen behind (a refused minute is normal for free nodes); next: the
// first block nobody has read yet.
export async function scanWindow(env,net,safe,size,depth=0,reach=0){
  const db = await database(env);
  const row = await db.prepare('SELECT height FROM pay_cursor WHERE network=?').bind(net).first();
  let from = Math.max(0, row ? Math.min(row.height+1,safe-size) : safe-size);
  if (depth > size && from < safe-depth) from = safe-depth;
  return {from,to:Math.min(safe,from+Math.max(size,reach)),next:row ? Math.max(from,row.height+1) : from};
}
export async function advance(env,net,height){
  await (await database(env)).prepare('INSERT INTO pay_cursor(network,height) VALUES(?,?) ON CONFLICT(network) DO UPDATE SET height=max(height,excluded.height)').bind(net,height).run();
}
export async function cleanup(env,now,retention){
  const db = await database(env);
  await db.batch([
    db.prepare('DELETE FROM pay_orders WHERE expires<?').bind(now),
    db.prepare('DELETE FROM pay_recent WHERE created<?').bind(now-90*86400),
    db.prepare('DELETE FROM pay_donations WHERE stamp<?').bind((now-retention)*1000),
    db.prepare("UPDATE till_stand SET a='',i='' WHERE until<? AND a<>''").bind(now),
    db.prepare('DELETE FROM till_stand WHERE until<?').bind(now-86400),
    db.prepare('DELETE FROM paid_day WHERE day<?').bind(Math.floor(now/86400))
  ]);
}

export async function remember(env,account,h,created){
  const db = await database(env);
  await db.prepare('INSERT OR IGNORE INTO pay_recent(account,h,created) VALUES(?,?,?)')
    .bind(account,h,created).run();
}
// Shops connected by wallet address, for the owner's dashboard. No keys here.
export async function rememberShop(env,id,app,host,created){
  await (await database(env)).prepare('INSERT OR IGNORE INTO pay_shops(id,app,host,created) VALUES(?,?,?,?)')
    .bind(id,app,host,created).run();
}
export async function shops(env,since){
  const db = await database(env);
  const total = await db.prepare('SELECT count(*) AS n FROM pay_shops WHERE created>=?').bind(since).first();
  const rows = await db.prepare('SELECT app,host,created FROM pay_shops WHERE created>=? ORDER BY created DESC LIMIT 30').bind(since).all();
  return { total: total ? total.n : 0, entries: rows.results };
}
export async function recent(env,account){
  const db = await database(env);
  const rows = await db.prepare('SELECT h FROM pay_recent WHERE account=? ORDER BY created DESC,rowid DESC LIMIT 30')
    .bind(account).all();
  return rows.results.map(row=>row.h);
}
