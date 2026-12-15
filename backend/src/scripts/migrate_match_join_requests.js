import { pathToFileURL } from 'url';
import { getPool } from '../core/config/db.js';

/**
 * [5.1] Migration: bảng yêu cầu tham gia kèo đấu (chủ kèo duyệt / từ chối).
 * Idempotent: chạy nhiều lần không lỗi.
 */
export async function runMatchJoinRequestMigration(poolOrNull = null) {
  const pool = poolOrNull || (await getPool());

  console.log('--- Bắt đầu Migration: Match Join Requests (5.1) ---');

  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'match_join_requests')
    BEGIN
      CREATE TABLE [dbo].[match_join_requests] (
        [request_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [match_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [status] VARCHAR(20) NOT NULL CONSTRAINT [DF_match_join_requests_status] DEFAULT 'PENDING',
        [note] NVARCHAR(300) NULL,
        [response_note] NVARCHAR(300) NULL,
        [responded_by] INT NULL,
        [responded_at] DATETIME NULL,
        [created_at] DATETIME NOT NULL CONSTRAINT [DF_match_join_requests_created] DEFAULT GETDATE(),
        CONSTRAINT [CK_match_join_requests_status]
          CHECK ([status] IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED')),
        CONSTRAINT [FK_match_join_requests_match]
          FOREIGN KEY ([match_id]) REFERENCES [dbo].[matches]([match_id]),
        CONSTRAINT [FK_match_join_requests_user]
          FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([user_id])
      );
    END
  `);

  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_match_join_requests_match_status')
    BEGIN
      CREATE INDEX [IX_match_join_requests_match_status]
        ON [dbo].[match_join_requests] ([match_id], [status], [created_at] DESC);
    END
  `);

  // Mỗi người chỉ được có 1 yêu cầu đang chờ duyệt cho mỗi kèo
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'UX_match_join_requests_pending')
    BEGIN
      CREATE UNIQUE INDEX [UX_match_join_requests_pending]
        ON [dbo].[match_join_requests] ([match_id], [user_id])
        WHERE [status] = 'PENDING';
    END
  `);

  console.log('--- Hoàn thành Migration: Match Join Requests (5.1) ---');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMatchJoinRequestMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration thất bại:', err);
      process.exit(1);
    });
}
