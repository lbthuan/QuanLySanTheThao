import { pathToFileURL } from 'url';
import { getPool } from '../core/config/db.js';

/**
 * Migration: bảng yêu cầu xin gia nhập đội bóng kèm CV cá nhân (`team_join_requests`).
 * Người chơi gửi CV cá nhân xin vào đội -> Đội trưởng xem xét duyệt hoặc từ chối.
 * Idempotent: chạy nhiều lần không lỗi.
 */
export async function runTeamJoinRequestMigration(poolOrNull = null) {
  const pool = poolOrNull || (await getPool());

  console.log('--- Bắt đầu Migration: Team Join Requests (CV xin gia nhập đội) ---');

  // Đảm bảo các cột hồ sơ cá nhân cơ bản trên [users] tồn tại để JOIN hiển thị CV
  await pool.request().query(`
    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
    BEGIN
      IF COL_LENGTH('dbo.users', 'gender') IS NULL
        ALTER TABLE [dbo].[users] ADD [gender] NVARCHAR(20) NULL;
      IF COL_LENGTH('dbo.users', 'dob') IS NULL
        ALTER TABLE [dbo].[users] ADD [dob] DATE NULL;
      IF COL_LENGTH('dbo.users', 'date_of_birth') IS NULL
        ALTER TABLE [dbo].[users] ADD [date_of_birth] DATE NULL;
      IF COL_LENGTH('dbo.users', 'address') IS NULL
        ALTER TABLE [dbo].[users] ADD [address] NVARCHAR(255) NULL;
      IF COL_LENGTH('dbo.users', 'bio') IS NULL
        ALTER TABLE [dbo].[users] ADD [bio] NVARCHAR(500) NULL;
    END
  `);

  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'team_join_requests')
    BEGIN
      CREATE TABLE [dbo].[team_join_requests] (
        [request_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [team_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [full_name] NVARCHAR(120) NULL,
        [contact_phone] VARCHAR(30) NULL,
        [position] NVARCHAR(100) NOT NULL,
        [skill_level] NVARCHAR(50) NOT NULL CONSTRAINT [DF_team_join_requests_skill] DEFAULT N'Phong trào',
        [preferred_jersey_number] INT NULL,
        [height_cm] INT NULL,
        [weight_kg] INT NULL,
        [experience] NVARCHAR(1000) NOT NULL,
        [availability] NVARCHAR(300) NULL,
        [achievements] NVARCHAR(500) NULL,
        [introduction] NVARCHAR(1000) NOT NULL,
        [cv_file_url] NVARCHAR(500) NULL,
        [cv_file_name] NVARCHAR(255) NULL,
        [status] VARCHAR(20) NOT NULL CONSTRAINT [DF_team_join_requests_status] DEFAULT 'PENDING',
        [response_note] NVARCHAR(500) NULL,
        [responded_by] INT NULL,
        [responded_at] DATETIME NULL,
        [created_at] DATETIME NOT NULL CONSTRAINT [DF_team_join_requests_created] DEFAULT GETDATE(),
        [updated_at] DATETIME NOT NULL CONSTRAINT [DF_team_join_requests_updated] DEFAULT GETDATE(),
        CONSTRAINT [CK_team_join_requests_status]
          CHECK ([status] IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'))
      );
    END
  `);

  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_team_join_requests_team_status')
    BEGIN
      CREATE NONCLUSTERED INDEX [IX_team_join_requests_team_status]
        ON [dbo].[team_join_requests] ([team_id] ASC, [status] ASC, [created_at] DESC);
    END

    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_team_join_requests_user_status')
    BEGIN
      CREATE NONCLUSTERED INDEX [IX_team_join_requests_user_status]
        ON [dbo].[team_join_requests] ([user_id] ASC, [status] ASC, [created_at] DESC);
    END

    -- Mỗi người chơi chỉ có tối đa 1 đơn PENDING cho mỗi đội tại cùng một thời điểm
    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'UX_team_join_requests_pending')
    BEGIN
      CREATE UNIQUE INDEX [UX_team_join_requests_pending]
        ON [dbo].[team_join_requests] ([team_id] ASC, [user_id] ASC)
        WHERE [status] = 'PENDING';
    END
  `);

  console.log('✅ Hoàn tất Migration: Team Join Requests!');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runTeamJoinRequestMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Lỗi migration team_join_requests:', err);
      process.exit(1);
    });
}
