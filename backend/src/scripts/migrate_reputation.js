import { pathToFileURL } from 'url';
import { getPool } from '../core/config/db.js';

export async function runReputationMigration() {
  const pool = await getPool();
  console.log('--- Bắt đầu Migration: User Reputation Management ---');

  // 1. Bổ sung cột reputation_tier và restricted_until vào [dbo].[users]
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[dbo].[users]') AND name = 'reputation_tier')
    BEGIN
      ALTER TABLE [dbo].[users] ADD [reputation_tier] VARCHAR(20) NOT NULL DEFAULT 'EXCELLENT';
    END

    IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID(N'[dbo].[users]') AND name = 'restricted_until')
    BEGIN
      ALTER TABLE [dbo].[users] ADD [restricted_until] DATETIME NULL;
    END
  `);

  // 2. Tạo bảng [dbo].[reputation_history]
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'reputation_history')
    BEGIN
      CREATE TABLE [dbo].[reputation_history] (
        [history_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [user_id] INT NOT NULL,
        [delta] DECIMAL(3,1) NOT NULL,
        [score_after] DECIMAL(3,1) NOT NULL,
        [reason_code] VARCHAR(50) NOT NULL,
        [description] NVARCHAR(500) NULL,
        [reference_type] VARCHAR(50) NULL,
        [reference_id] INT NULL,
        [created_at] DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [FK_reputation_history_user] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([user_id])
      );
      CREATE INDEX [IX_reputation_history_user_id] ON [dbo].[reputation_history]([user_id], [created_at] DESC);
    END
  `);

  // 3. Tạo bảng [dbo].[player_reviews]
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'player_reviews')
    BEGIN
      CREATE TABLE [dbo].[player_reviews] (
        [review_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [match_id] INT NOT NULL,
        [reviewer_id] INT NOT NULL,
        [target_user_id] INT NOT NULL,
        [rating] INT NOT NULL CHECK ([rating] BETWEEN 1 AND 5),
        [tags] NVARCHAR(500) NULL,
        [comment] NVARCHAR(1000) NULL,
        [created_at] DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [FK_player_reviews_reviewer] FOREIGN KEY ([reviewer_id]) REFERENCES [dbo].[users]([user_id]),
        CONSTRAINT [FK_player_reviews_target] FOREIGN KEY ([target_user_id]) REFERENCES [dbo].[users]([user_id]),
        CONSTRAINT [UQ_player_reviews_match_pair] UNIQUE ([match_id], [reviewer_id], [target_user_id])
      );
      CREATE INDEX [IX_player_reviews_target] ON [dbo].[player_reviews]([target_user_id], [created_at] DESC);
    END
  `);

  // 4. Tạo bảng [dbo].[violation_reports]
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'violation_reports')
    BEGIN
      CREATE TABLE [dbo].[violation_reports] (
        [report_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [reporter_id] INT NOT NULL,
        [reported_user_id] INT NOT NULL,
        [reference_type] VARCHAR(50) NULL,
        [reference_id] INT NULL,
        [category] VARCHAR(50) NOT NULL,
        [description] NVARCHAR(1000) NULL,
        [status] VARCHAR(30) NOT NULL DEFAULT 'RECORDED',
        [created_at] DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [FK_violation_reports_reporter] FOREIGN KEY ([reporter_id]) REFERENCES [dbo].[users]([user_id]),
        CONSTRAINT [FK_violation_reports_reported] FOREIGN KEY ([reported_user_id]) REFERENCES [dbo].[users]([user_id])
      );
      CREATE INDEX [IX_violation_reports_reported] ON [dbo].[violation_reports]([reported_user_id], [created_at] DESC);
    END
  `);

  console.log('--- Hoàn thành Migration: User Reputation Management ---');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runReputationMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration thất bại:', err);
      process.exit(1);
    });
}
