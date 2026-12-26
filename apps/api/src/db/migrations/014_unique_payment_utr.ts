import type mysql from 'mysql2/promise';
import type { Migration } from './types';

const TABLE_NAME = 'payment_orders';
const INDEX_NAME = 'uq_payment_orders_utr_number';

async function indexExists(db: mysql.Pool, tableName: string, indexName: string): Promise<boolean> {
  const [rows]: any = await db.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
     LIMIT 1`,
    [tableName, indexName]
  );
  return Array.isArray(rows) && rows.length > 0;
}

export const migration_014_unique_payment_utr: Migration = {
  name: '014_unique_payment_utr',
  async up(db: mysql.Pool) {
    // Normalize blank strings to NULL so multiple unpaid/cash orders remain valid under UNIQUE.
    await db.query(
      `UPDATE ${TABLE_NAME} SET utr_number = NULL WHERE utr_number IS NOT NULL AND TRIM(utr_number) = ''`
    );

    if (await indexExists(db, TABLE_NAME, INDEX_NAME)) return;

    const [dups]: any = await db.query(
      `SELECT utr_number, COUNT(*) AS cnt
       FROM ${TABLE_NAME}
       WHERE utr_number IS NOT NULL
       GROUP BY utr_number
       HAVING COUNT(*) > 1
       LIMIT 10`
    );
    if (Array.isArray(dups) && dups.length > 0) {
      const summary = dups.map((r: any) => `${r.utr_number} (x${r.cnt})`).join(', ');
      throw new Error(
        `Cannot create UNIQUE index ${INDEX_NAME}: duplicate payment_orders.utr_number values found [${summary}]. Deduplicate these rows manually before re-running migration.`
      );
    }

    try {
      await db.query(`CREATE UNIQUE INDEX ${INDEX_NAME} ON ${TABLE_NAME} (utr_number)`);
    } catch (err: any) {
      if (
        err.code === 'ER_DUP_KEYNAME' ||
        err.errno === 1061 ||
        err.message?.includes('Duplicate key name')
      ) {
        return;
      }
      throw err;
    }
  },
  async down(db: mysql.Pool) {
    if (!(await indexExists(db, TABLE_NAME, INDEX_NAME))) return;
    try {
      await db.query(`DROP INDEX ${INDEX_NAME} ON ${TABLE_NAME}`);
    } catch {}
  },
};
