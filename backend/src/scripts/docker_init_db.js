import sql, { getPool } from '../core/config/db.js';
import { runSprint2Migration } from './migrate_sprint2.js';
import { runReputationMigration } from './migrate_reputation.js';
import { runFacilityReviewMigration } from './migrate_facility_reviews.js';
import { runMatchJoinRequestMigration } from './migrate_match_join_requests.js';
import { runTeamJoinRequestMigration } from './migrate_team_join_requests.js';
import { runSprint2Seed } from './seed_sprint2.js';
import { runSprint4LuanMigration } from './migrate_sprint4_luan.js';
import { runAuthOtpMigration } from './migrate_auth_otp.js';

const MAX_RETRIES = parseInt(process.env.DB_INIT_MAX_RETRIES || '30', 10);
const RETRY_DELAY_MS = parseInt(process.env.DB_INIT_RETRY_DELAY_MS || '2000', 10);
const RUN_SEED = String(process.env.RUN_SEED ?? 'true').toLowerCase() !== 'false';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeSqlIdentifier(name) {
  return String(name).replace(/\]/g, ']]');
}

/**
 * Kết nối vào database [master] (có retry chờ SQL Server sẵn sàng) và tạo DB đích nếu chưa tồn tại.
 */
async function ensureDatabaseExists() {
  const dbName = process.env.DB_NAME || 'sportlink_db';
  const masterConfig = {
    server: process.env.DB_SERVER || 'db',
    port: parseInt(process.env.DB_PORT || '1433', 10),
    database: 'master',
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD,
    options: {
      encrypt: true,
      trustServerCertificate: true,
      useUTC: false,
    },
    connectionTimeout: 10000,
    requestTimeout: 30000,
  };

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    let masterPool = null;
    try {
      masterPool = await new sql.ConnectionPool(masterConfig).connect();
      const safeIdent = escapeSqlIdentifier(dbName);
      await masterPool
        .request()
        .input('dbName', sql.NVarChar(128), dbName)
        .query(`
          IF DB_ID(@dbName) IS NULL
          BEGIN
            CREATE DATABASE [${safeIdent}];
          END
        `);
      console.log(`✅ Database [${dbName}] đã sẵn sàng.`);
      return;
    } catch (err) {
      lastError = err;
      console.log(
        `⏳ Chờ SQL Server sẵn sàng (lần ${attempt}/${MAX_RETRIES}): ${err.message}`
      );
      await sleep(RETRY_DELAY_MS);
    } finally {
      if (masterPool) {
        try {
          await masterPool.close();
        } catch {
          // Bỏ qua lỗi khi đóng pool tạm
        }
      }
    }
  }

  throw new Error(
    `Không thể kết nối SQL Server sau ${MAX_RETRIES} lần thử: ${lastError?.message}`
  );
}

/**
 * Đảm bảo các cột bổ sung cho courts và các bảng nền tảng (matches, match_participants,
 * bookings, transactions) tồn tại trên container SQL Server trắng tinh trước khi chạy
 * các ALTER TABLE / Index ở Sprint 2/3/4/5.
 */
async function ensureCoreTablesExist() {
  const pool = await getPool();
  console.log(
    '--- Đảm bảo cột bổ sung courts & bảng nền tảng: matches, match_participants, bookings, transactions ---'
  );

  await pool.request().query(`
    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'courts')
    BEGIN
      IF COL_LENGTH('dbo.courts', 'utilities') IS NULL
        ALTER TABLE [dbo].[courts] ADD [utilities] NVARCHAR(MAX) NULL;
      IF COL_LENGTH('dbo.courts', 'latitude') IS NULL
        ALTER TABLE [dbo].[courts] ADD [latitude] DECIMAL(10, 8) NULL;
      IF COL_LENGTH('dbo.courts', 'longitude') IS NULL
        ALTER TABLE [dbo].[courts] ADD [longitude] DECIMAL(11, 8) NULL;
    END

    IF OBJECT_ID(N'[dbo].[matches]', N'U') IS NULL
    BEGIN
      CREATE TABLE [dbo].[matches] (
        [match_id]                  INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [creator_id]                INT               NOT NULL,
        [sport_id]                  INT               NOT NULL,
        [court_id]                  INT               NULL,
        [team_id]                   INT               NULL,
        [match_type]                VARCHAR(20)       NOT NULL DEFAULT 'FIND_PLAYER'
          CHECK ([match_type] IN ('FIND_OPPONENT', 'FIND_PLAYER')),
        [start_time]                DATETIME          NOT NULL,
        [end_time]                  DATETIME          NOT NULL,
        [max_players]               INT               NOT NULL,
        [current_players]           INT               NULL DEFAULT 1,
        [estimated_cost_per_person] DECIMAL(18, 2)    NULL,
        [level]                     NVARCHAR(50)      NULL,
        [status]                    VARCHAR(20)       NULL DEFAULT 'OPEN'
          CHECK ([status] IN ('OPEN', 'FULL', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED')),
        [created_at]                DATETIME          NULL DEFAULT GETDATE(),
        CONSTRAINT [fk_matches_creator] FOREIGN KEY ([creator_id]) REFERENCES [dbo].[users]([user_id]),
        CONSTRAINT [fk_matches_sport]   FOREIGN KEY ([sport_id])   REFERENCES [dbo].[sports]([sport_id]),
        CONSTRAINT [fk_matches_court]   FOREIGN KEY ([court_id])   REFERENCES [dbo].[courts]([court_id])
      );
    END

    IF OBJECT_ID(N'[dbo].[match_participants]', N'U') IS NULL
    BEGIN
      CREATE TABLE [dbo].[match_participants] (
        [participant_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [match_id]       INT               NOT NULL,
        [user_id]        INT               NOT NULL,
        [team_side]      VARCHAR(20)       NULL
          CHECK ([team_side] IS NULL OR [team_side] IN ('TEAM_A', 'TEAM_B')),
        [payment_status] VARCHAR(20)       NULL DEFAULT 'PENDING'
          CHECK ([payment_status] IN ('PAID', 'PENDING')),
        [amount_to_pay]  DECIMAL(18, 2)    NULL DEFAULT 0.00,
        [joined_at]      DATETIME          NULL DEFAULT GETDATE(),
        CONSTRAINT [fk_match_participants_match] FOREIGN KEY ([match_id]) REFERENCES [dbo].[matches]([match_id]),
        CONSTRAINT [fk_match_participants_user]  FOREIGN KEY ([user_id])  REFERENCES [dbo].[users]([user_id])
      );
    END

    IF OBJECT_ID(N'[dbo].[bookings]', N'U') IS NULL
    BEGIN
      CREATE TABLE [dbo].[bookings] (
        [booking_id]     INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [court_id]       INT               NOT NULL,
        [user_id]        INT               NULL,
        [customer_id]    INT               NULL,
        [match_id]       INT               NULL,
        [booking_date]   DATE              NOT NULL,
        [start_time]     TIME              NOT NULL,
        [end_time]       TIME              NOT NULL,
        [total_price]    DECIMAL(18, 2)    NOT NULL,
        [deposit_amount] DECIMAL(18, 2)    NOT NULL DEFAULT 0.00,
        [status]         VARCHAR(20)       NOT NULL DEFAULT 'PENDING'
          CHECK ([status] IN ('HOLD', 'PENDING', 'CONFIRMED', 'CHECKED-IN', 'PLAYING', 'COMPLETED', 'CANCELLED', 'NO-SHOW', 'EXPIRED')),
        [created_at]     DATETIME          NULL DEFAULT GETDATE(),
        CONSTRAINT [fk_bookings_court] FOREIGN KEY ([court_id]) REFERENCES [dbo].[courts]([court_id]),
        CONSTRAINT [fk_bookings_user]  FOREIGN KEY ([user_id])  REFERENCES [dbo].[users]([user_id]),
        CONSTRAINT [fk_bookings_match] FOREIGN KEY ([match_id]) REFERENCES [dbo].[matches]([match_id])
      );
    END

    IF OBJECT_ID(N'[dbo].[transactions]', N'U') IS NULL
    BEGIN
      CREATE TABLE [dbo].[transactions] (
        [transaction_id]   INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [booking_id]       INT               NULL,
        [user_id]          INT               NULL,
        [amount]           DECIMAL(18, 2)    NOT NULL,
        [transaction_type] VARCHAR(30)       NOT NULL,
        [payment_method]   VARCHAR(50)       NOT NULL,
        [status]           VARCHAR(30)       NULL DEFAULT 'PENDING',
        [created_at]       DATETIME          NULL DEFAULT GETDATE(),
        CONSTRAINT [fk_transactions_booking] FOREIGN KEY ([booking_id]) REFERENCES [dbo].[bookings]([booking_id]),
        CONSTRAINT [fk_transactions_user]    FOREIGN KEY ([user_id])    REFERENCES [dbo].[users]([user_id])
      );
    END
  `);
}

async function main() {
  console.log('==============================================================');
  console.log('🚀 SportLink Docker DB Init: Bootstrap -> Migrate -> Seed');
  console.log('==============================================================');

  // 1. Tạo database nếu chưa có
  await ensureDatabaseExists();

  // 2. Tạo các bảng users, sports, facilities, courts, court_prices, customers, notifications, matches...
  await runSprint2Migration();

  // 3. Tạo các bảng nền tảng còn lại (bookings, transactions) và cột phụ của courts
  await ensureCoreTablesExist();

  // 4. Chạy lại Sprint 2 migration (idempotent) để áp dụng đầy đủ ALTER TABLE/Index cho bookings & transactions
  await runSprint2Migration();

  // 5. Migration Reputation, Facility Reviews & Match Join Requests (5.1)
  await runReputationMigration();
  await runFacilityReviewMigration();
  await runMatchJoinRequestMigration();

  // 6. Nạp dữ liệu mẫu trước Sprint 4 để Sprint 4 có user/sport tạo đội mẫu
  if (RUN_SEED) {
    await runSprint2Seed();
  } else {
    console.log('⏭️  Bỏ qua seed dữ liệu mẫu (RUN_SEED=false).');
  }

  // 7. Migration & seed Sprint 4 (deposit_rate, teams, challenges, ELO...) & Auth OTP
  await runSprint4LuanMigration();
  await runTeamJoinRequestMigration();
  await runAuthOtpMigration();

  console.log('==============================================================');
  console.log('✅ SportLink Docker DB Init hoàn tất thành công!');
  console.log('==============================================================');
}

main()
  .then(async () => {
    try {
      await sql.close();
    } catch {
      // ignore
    }
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('❌ SportLink Docker DB Init thất bại:', err);
    try {
      await sql.close();
    } catch {
      // ignore
    }
    process.exit(1);
  });
