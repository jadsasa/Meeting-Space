// จำลอง Cloudflare D1 ด้วย node:sqlite สำหรับทดสอบในเครื่อง (API เท่าที่ระบบใช้: prepare/bind/first/all/run/batch)
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const isRead = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql);

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params.map((p) => (typeof p === 'boolean' ? Number(p) : p === undefined ? null : p)));
  }
  _exec() {
    const stmt = this.db.prepare(this.sql);
    if (isRead(this.sql)) return { results: stmt.all(...this.params), success: true, meta: { changes: 0 } };
    const r = stmt.run(...this.params);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async first(col) {
    const row = this.db.prepare(this.sql).get(...this.params) ?? null;
    return col && row ? row[col] : row;
  }
  async all() { return this._exec(); }
  async run() { return this._exec(); }
}

export class D1Shim {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON;');
  }
  prepare(sql) { return new Statement(this.db, sql); }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const out = statements.map((s) => s._exec());
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
  async exec(sql) { this.db.exec(sql); }

  static withMigrations() {
    const d = new D1Shim();
    const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) d.db.exec(readFileSync(dir + f, 'utf8'));
    return d;
  }
}
