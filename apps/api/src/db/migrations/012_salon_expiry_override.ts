import type mysql from 'mysql2/promise';
import type { Migration } from './types';

async function execSafeAlter(db: mysql.Pool, sql: string): Promise<void> {
  try {
    await db.query(sql);
  } catch (err: any) {
    if (
      err.code === 'ER_DUP_FIELDNAME' ||
      err.errno === 1060 ||
      err.code === 'ER_DUP_KEYNAME' ||
      err.errno === 1061 ||
      err.message?.includes('Duplicate column') ||
      err.message?.includes('Duplicate key name')
    ) {
      return;
    }
    throw err;
  }
}

export const migration_012_salon_expiry_override: Migration = {
  name: '012_salon_expiry_override',
  async up(db: mysql.Pool) {
    await execSafeAlter(
      db,
      `ALTER TABLE salons ADD COLUMN expiry_override_enabled BOOLEAN NOT NULL DEFAULT FALSE;`
    );
  },
  async down(db: mysql.Pool) {
    try {
      await db.query(`ALTER TABLE salons DROP COLUMN expiry_override_enabled;`);
    } catch {}
  },
};
