import { DatabaseSync } from 'node:sqlite';
export function newDB(){
  const sql = new DatabaseSync(':memory:');
  return {
    sql,
    prepare(query){
      let values=[];
      return {
        bind(...args){ values=args; return this; },
        run(){ return {meta:sql.prepare(query).run(...values)}; },
        first(){ return sql.prepare(query).get(...values) || null; },
        all(){ return {results:sql.prepare(query).all(...values)}; }
      };
    },
    async batch(statements){
      sql.exec('BEGIN');
      try {
        const results=statements.map(s=>s.run());
        sql.exec('COMMIT');
        return results;
      } catch(err){ sql.exec('ROLLBACK'); throw err; }
    },
    pending(){ return sql.prepare("SELECT id AS h FROM pay_jobs WHERE kind='scan'").all(); }
  };
}
