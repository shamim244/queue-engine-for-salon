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

export const migration_011_queue_expiry_and_isolation: Migration = {
  name: '011_queue_expiry_and_isolation',
  async up(db: mysql.Pool) {
    const statements = [
      // 1. queue_tickets status & source ENUM expansion + expiry/carry-over/isolation columns
      `ALTER TABLE queue_tickets MODIFY COLUMN status ENUM('WAITING', 'SUMMONED', 'IN_CHAIR', 'COMPLETED', 'SOFT_BUMPED', 'CANCELLED', 'NO_SHOW', 'PAUSED', 'EXPIRED') DEFAULT 'WAITING';`,
      `ALTER TABLE queue_tickets MODIFY COLUMN source ENUM('QR_SCAN', 'BARBER_QUICK_ADD', 'RECEPTIONIST', 'REMOTE_WEB', 'APPOINTMENT') DEFAULT 'QR_SCAN';`,
      `ALTER TABLE queue_tickets ADD COLUMN expires_at TIMESTAMP NULL;`,
      `ALTER TABLE queue_tickets ADD COLUMN expired_at TIMESTAMP NULL;`,
      `ALTER TABLE queue_tickets ADD COLUMN do_not_expire BOOLEAN NOT NULL DEFAULT FALSE;`,
      `ALTER TABLE queue_tickets ADD COLUMN do_not_expire_by VARCHAR(36) NULL;`,
      `ALTER TABLE queue_tickets ADD COLUMN do_not_expire_at TIMESTAMP NULL;`,
      `ALTER TABLE queue_tickets ADD COLUMN do_not_expire_reason VARCHAR(255) NULL;`,
      `ALTER TABLE queue_tickets ADD COLUMN carry_over_count INT NOT NULL DEFAULT 0;`,
      `ALTER TABLE queue_tickets ADD COLUMN salon_date DATE NULL;`,
      `ALTER TABLE queue_tickets ADD COLUMN appointment_id VARCHAR(64) NULL;`,
      `CREATE INDEX idx_ticket_customer_phone ON queue_tickets (customer_phone);`,
      `CREATE INDEX idx_ticket_customer_id ON queue_tickets (customer_id);`,
      `CREATE INDEX idx_ticket_expiry ON queue_tickets (salon_id, status, do_not_expire, expires_at);`,

      // 2. salons timezone & auto-expiry configuration
      `ALTER TABLE salons ADD COLUMN timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata';`,
      `ALTER TABLE salons ADD COLUMN closing_time VARCHAR(5) NOT NULL DEFAULT '23:59';`,
      `ALTER TABLE salons ADD COLUMN auto_expire_enabled BOOLEAN NOT NULL DEFAULT TRUE;`,

      // 3. appointments EXPIRED status, settlement columns, and optional linked_ticket_id bridge
      `ALTER TABLE appointments MODIFY COLUMN status ENUM('PENDING_PAYMENT', 'CONFIRMED', 'CHECKED_IN', 'IN_CHAIR', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED') NOT NULL DEFAULT 'PENDING_PAYMENT';`,
      `ALTER TABLE appointments ADD COLUMN payout_id VARCHAR(64) NULL;`,
      `ALTER TABLE appointments ADD COLUMN settled_at TIMESTAMP NULL;`,
      `ALTER TABLE appointments ADD COLUMN linked_ticket_id VARCHAR(36) NULL;`,
    ];

    for (const sql of statements) {
      await execSafeAlter(db, sql);
    }
  },

  async down(db: mysql.Pool) {
    const drops = [
      `DROP INDEX idx_ticket_expiry ON queue_tickets;`,
      `DROP INDEX idx_ticket_customer_id ON queue_tickets;`,
      `DROP INDEX idx_ticket_customer_phone ON queue_tickets;`,
      `ALTER TABLE queue_tickets DROP COLUMN appointment_id;`,
      `ALTER TABLE queue_tickets DROP COLUMN salon_date;`,
      `ALTER TABLE queue_tickets DROP COLUMN carry_over_count;`,
      `ALTER TABLE queue_tickets DROP COLUMN do_not_expire_reason;`,
      `ALTER TABLE queue_tickets DROP COLUMN do_not_expire_at;`,
      `ALTER TABLE queue_tickets DROP COLUMN do_not_expire_by;`,
      `ALTER TABLE queue_tickets DROP COLUMN do_not_expire;`,
      `ALTER TABLE queue_tickets DROP COLUMN expired_at;`,
      `ALTER TABLE queue_tickets DROP COLUMN expires_at;`,
      `ALTER TABLE salons DROP COLUMN auto_expire_enabled;`,
      `ALTER TABLE salons DROP COLUMN closing_time;`,
      `ALTER TABLE salons DROP COLUMN timezone;`,
      `ALTER TABLE appointments DROP COLUMN linked_ticket_id;`,
      `ALTER TABLE appointments DROP COLUMN settled_at;`,
      `ALTER TABLE appointments DROP COLUMN payout_id;`,
    ];
    for (const sql of drops) {
      try {
        await db.query(sql);
      } catch {}
    }
  },
};
