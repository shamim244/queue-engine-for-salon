import type mysql from 'mysql2/promise';
import type { Migration } from './types';

interface IndexSpec {
  table: string;
  name: string;
  columns: string;
}

const PERF_INDEXES: IndexSpec[] = [
  {
    table: 'queue_tickets',
    name: 'idx_ticket_salon_status_phone_completed',
    columns: '(salon_id, status, customer_phone, completed_time)',
  },
  {
    table: 'queue_tickets',
    name: 'idx_ticket_salon_status_completed',
    columns: '(salon_id, status, completed_time)',
  },
  {
    table: 'queue_tickets',
    name: 'idx_ticket_salon_date',
    columns: '(salon_id, salon_date)',
  },
  {
    table: 'users',
    name: 'idx_users_email',
    columns: '(email)',
  },
  {
    table: 'users',
    name: 'idx_users_phone',
    columns: '(phone)',
  },
];

async function indexExists(db: mysql.Pool, tableName: string, indexName: string): Promise<boolean> {
  const [rows]: any = await db.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
     LIMIT 1`,
    [tableName, indexName]
  );
  return Array.isArray(rows) && rows.length > 0;
}

export const migration_013_perf_indexes: Migration = {
  name: '013_perf_indexes',
  async up(db: mysql.Pool) {
    for (const idx of PERF_INDEXES) {
      if (await indexExists(db, idx.table, idx.name)) continue;
      try {
        await db.query(`CREATE INDEX ${idx.name} ON ${idx.table} ${idx.columns}`);
      } catch (err: any) {
        if (
          err.code === 'ER_DUP_KEYNAME' ||
          err.errno === 1061 ||
          err.message?.includes('Duplicate key name')
        ) {
          continue;
        }
        throw err;
      }
    }
  },
  async down(db: mysql.Pool) {
    for (const idx of [...PERF_INDEXES].reverse()) {
      if (!(await indexExists(db, idx.table, idx.name))) continue;
      try {
        await db.query(`DROP INDEX ${idx.name} ON ${idx.table}`);
      } catch {}
    }
  },
};
