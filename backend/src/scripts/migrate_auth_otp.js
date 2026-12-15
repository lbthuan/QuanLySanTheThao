import { pathToFileURL } from 'url';
import { getPool } from '../core/config/db.js';

/**
 * Migration: Hệ thống xác thực Email OTP (Đăng ký, Quên mật khẩu, Đổi mật khẩu)
 * và ràng buộc chuẩn hóa/duy nhất Số điện thoại thật trên bảng [users].
 * Idempotent: chạy nhiều lần không lỗi.
 */
export async function runAuthOtpMigration(poolOrNull = null) {
  const pool = poolOrNull || (await getPool());

  console.log('--- Bắt đầu Migration: Auth Email OTP & Ràng buộc Số điện thoại thật ---');

  // 1. Mở rộng bảng [users] với cột email_verified & phone_verified (backfill = 1 cho user cũ)
  await pool.request().query(`
    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
    BEGIN
      IF COL_LENGTH('dbo.users', 'email_verified') IS NULL
      BEGIN
        ALTER TABLE [dbo].[users]
          ADD [email_verified] BIT NOT NULL
          CONSTRAINT [DF_users_email_verified] DEFAULT 0;
        EXEC('UPDATE [dbo].[users] SET [email_verified] = 1');
      END

      IF COL_LENGTH('dbo.users', 'phone_verified') IS NULL
      BEGIN
        ALTER TABLE [dbo].[users]
          ADD [phone_verified] BIT NOT NULL
          CONSTRAINT [DF_users_phone_verified] DEFAULT 0;
      END
    END
  `);

  // 2. Chuẩn hóa các số điện thoại +84xxx hiện có trong [users] về 0xxx và dọn chuỗi rỗng thành NULL
  await pool.request().query(`
    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
    BEGIN
      UPDATE [dbo].[users]
      SET [phone] = NULL
      WHERE [phone] IS NOT NULL AND LTRIM(RTRIM([phone])) = '';

      UPDATE [dbo].[users]
      SET [phone] = '0' + SUBSTRING(REPLACE([phone], ' ', ''), 4, 20)
      WHERE [phone] LIKE '+84%'
        AND NOT EXISTS (
          SELECT 1 FROM [dbo].[users] u2
          WHERE u2.[user_id] <> [dbo].[users].[user_id]
            AND u2.[phone] = '0' + SUBSTRING(REPLACE([dbo].[users].[phone], ' ', ''), 4, 20)
        );
    END
  `);

  // 3. Tạo Filtered Unique Index cho [users].[phone] (nếu dữ liệu hiện tại không có bản ghi trùng)
  await pool.request().query(`
    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
      AND NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'UX_users_phone_not_null' AND object_id = OBJECT_ID('dbo.users'))
    BEGIN
      IF NOT EXISTS (
        SELECT [phone]
        FROM [dbo].[users]
        WHERE [phone] IS NOT NULL
        GROUP BY [phone]
        HAVING COUNT(*) > 1
      )
      BEGIN
        CREATE UNIQUE NONCLUSTERED INDEX [UX_users_phone_not_null]
          ON [dbo].[users] ([phone] ASC)
          WHERE [phone] IS NOT NULL;
      END
    END
  `);

  // 4. Tạo bảng [email_otps] quản lý vòng đời OTP tập trung & an toàn
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'email_otps')
    BEGIN
      CREATE TABLE [dbo].[email_otps] (
        [otp_id]            INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [email]             VARCHAR(100)      NOT NULL,
        [user_id]           INT               NULL,
        [purpose]           VARCHAR(30)       NOT NULL,
        [otp_hash]          VARCHAR(128)      NOT NULL,
        [verify_token_hash] VARCHAR(128)      NULL,
        [payload_json]      NVARCHAR(MAX)     NULL,
        [attempts]          INT               NOT NULL CONSTRAINT [DF_email_otps_attempts] DEFAULT 0,
        [max_attempts]      INT               NOT NULL CONSTRAINT [DF_email_otps_max_attempts] DEFAULT 5,
        [expires_at]        DATETIME          NOT NULL,
        [verified_at]       DATETIME          NULL,
        [used_at]           DATETIME          NULL,
        [ip_address]        VARCHAR(45)       NULL,
        [created_at]        DATETIME          NOT NULL CONSTRAINT [DF_email_otps_created_at] DEFAULT GETDATE(),
        CONSTRAINT [CK_email_otps_purpose]
          CHECK ([purpose] IN ('REGISTER', 'FORGOT_PASSWORD', 'CHANGE_PASSWORD')),
        CONSTRAINT [FK_email_otps_user]
          FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([user_id]) ON DELETE CASCADE
      );
    END
  `);

  // 5. Tạo Index tối ưu tra cứu OTP và kiểm tra rate-limit
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_email_otps_lookup' AND object_id = OBJECT_ID('dbo.email_otps'))
    BEGIN
      CREATE NONCLUSTERED INDEX [IX_email_otps_lookup]
        ON [dbo].[email_otps] ([email] ASC, [purpose] ASC, [created_at] DESC);
    END

    IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_email_otps_ip_rate' AND object_id = OBJECT_ID('dbo.email_otps'))
    BEGIN
      CREATE NONCLUSTERED INDEX [IX_email_otps_ip_rate]
        ON [dbo].[email_otps] ([ip_address] ASC, [created_at] DESC)
        WHERE [ip_address] IS NOT NULL;
    END
  `);

  console.log('✅ Hoàn tất Migration: Auth Email OTP & Ràng buộc Số điện thoại thật!');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAuthOtpMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Lỗi Migration Auth Email OTP:', err);
      process.exit(1);
    });
}
