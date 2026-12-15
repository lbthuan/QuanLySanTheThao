import sql, { getPool } from '../core/config/db.js';
import { runTeamJoinRequestMigration } from './migrate_team_join_requests.js';

/**
 * ============================================================================
 * SCRIPT MIGRATION & SEED SPRINT 4 - ĐẶNG QUANG LUÂN
 * Phạm vi:
 * - S4-16 (WBS 5.2.5): Tỷ lệ cọc theo cơ sở (facilities.deposit_rate),
 *                      tỷ lệ cọc áp dụng & đối soát đơn (bookings.deposit_rate_applied)
 * - S4-08 (WBS 5.2.6): Quản lý đội bóng (teams, team_members, team_invitations)
 * - S4-09 (WBS 5.3.4): Nhập & xác nhận tỷ số hai chiều (team_match_results)
 * - S4-10 (WBS 5.3.5): Công thức điểm xếp hạng ELO & lịch sử xếp hạng (team_ranking_history)
 * - S4-11 (WBS 5.3.6): Hệ thống thách đấu & tính điểm thách đấu (team_challenges)
 *
 * Cách chạy:
 *   cd backend
 *   npm run db:migrate:sprint4
 * ============================================================================
 */
export async function runSprint4LuanMigration() {
  const pool = await getPool();
  console.log('--- Bắt đầu Migration Sprint 4 (S4-08, S4-09, S4-10, S4-11, S4-16) ---');

  // 1. S4-16: Bổ sung tỷ lệ cọc cho [facilities] và [bookings]
  await pool.request().query(`
    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'facilities')
    BEGIN
      IF COL_LENGTH('dbo.facilities', 'deposit_rate') IS NULL
      BEGIN
        ALTER TABLE [dbo].[facilities]
        ADD [deposit_rate] DECIMAL(5,2) NOT NULL CONSTRAINT [DF_facilities_deposit_rate] DEFAULT 30.00;
      END
    END

    IF EXISTS (SELECT * FROM sys.tables WHERE name = 'bookings')
    BEGIN
      IF COL_LENGTH('dbo.bookings', 'deposit_rate_applied') IS NULL
      BEGIN
        ALTER TABLE [dbo].[bookings]
        ADD [deposit_rate_applied] DECIMAL(5,2) NULL;
      END
    END
  `);

  // 1b. Nâng cấp bảng legacy (schema cũ Sprint 4 trước đây) nếu thiếu cột bắt buộc của schema mới.
  //     Chỉ xóa bảng khi bảng đang rỗng để tránh mất dữ liệu.
  await pool.request().query(`
    IF OBJECT_ID(N'[dbo].[team_members]', N'U') IS NOT NULL
       AND (COL_LENGTH('dbo.team_members', 'member_id') IS NULL OR COL_LENGTH('dbo.team_members', 'role') IS NULL)
    BEGIN
      IF EXISTS (SELECT 1 FROM [dbo].[team_members])
      BEGIN
        DECLARE @tmMsg NVARCHAR(4000) = N'Bảng team_members có dữ liệu nhưng schema cũ (thiếu member_id/role). Hãy sao lưu rồi xử lý thủ công.';
        THROW 51001, @tmMsg, 1;
      END
      DROP TABLE [dbo].[team_members];
    END

    IF OBJECT_ID(N'[dbo].[team_challenges]', N'U') IS NOT NULL
       AND COL_LENGTH('dbo.team_challenges', 'opponent_team_id') IS NULL
    BEGIN
      IF EXISTS (SELECT 1 FROM [dbo].[team_challenges])
      BEGIN
        DECLARE @tcMsg NVARCHAR(4000) = N'Bảng team_challenges có dữ liệu nhưng schema cũ (thiếu opponent_team_id). Hãy sao lưu rồi xử lý thủ công.';
        THROW 51002, @tcMsg, 1;
      END
      DROP TABLE [dbo].[team_challenges];
    END
  `);

  // 2. S4-08: Đảm bảo bảng [teams], [team_members] đầy đủ cột mở rộng & tạo bảng [team_invitations]
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'teams')
    BEGIN
      CREATE TABLE [dbo].[teams] (
        [team_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [team_name] NVARCHAR(120) NOT NULL,
        [sport_id] INT NOT NULL,
        [captain_id] INT NOT NULL,
        [level] NVARCHAR(50) NULL DEFAULT N'Phong trào',
        [points] INT NOT NULL DEFAULT 1000,
        [challenge_points] INT NOT NULL DEFAULT 0,
        [matches_played] INT NOT NULL DEFAULT 0,
        [wins] INT NOT NULL DEFAULT 0,
        [losses] INT NOT NULL DEFAULT 0,
        [draws] INT NOT NULL DEFAULT 0,
        [win_streak] INT NOT NULL DEFAULT 0,
        [invite_code] VARCHAR(20) NOT NULL UNIQUE,
        [description] NVARCHAR(500) NULL,
        [home_area] NVARCHAR(150) NULL,
        [logo_url] NVARCHAR(500) NULL,
        [max_members] INT NOT NULL DEFAULT 20,
        [status] VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        [created_at] DATETIME DEFAULT GETDATE(),
        [updated_at] DATETIME DEFAULT GETDATE()
      );
    END

    IF COL_LENGTH('dbo.teams', 'challenge_points') IS NULL
      ALTER TABLE [dbo].[teams] ADD [challenge_points] INT NOT NULL CONSTRAINT [DF_teams_challenge_points] DEFAULT 0;
    IF COL_LENGTH('dbo.teams', 'win_streak') IS NULL
      ALTER TABLE [dbo].[teams] ADD [win_streak] INT NOT NULL CONSTRAINT [DF_teams_win_streak] DEFAULT 0;
    IF COL_LENGTH('dbo.teams', 'description') IS NULL
      ALTER TABLE [dbo].[teams] ADD [description] NVARCHAR(500) NULL;
    IF COL_LENGTH('dbo.teams', 'home_area') IS NULL
      ALTER TABLE [dbo].[teams] ADD [home_area] NVARCHAR(150) NULL;
    IF COL_LENGTH('dbo.teams', 'logo_url') IS NULL
      ALTER TABLE [dbo].[teams] ADD [logo_url] NVARCHAR(500) NULL;
    IF COL_LENGTH('dbo.teams', 'max_members') IS NULL
      ALTER TABLE [dbo].[teams] ADD [max_members] INT NOT NULL CONSTRAINT [DF_teams_max_members] DEFAULT 20;
    IF COL_LENGTH('dbo.teams', 'status') IS NULL
      ALTER TABLE [dbo].[teams] ADD [status] VARCHAR(20) NOT NULL CONSTRAINT [DF_teams_status] DEFAULT 'ACTIVE';
    IF COL_LENGTH('dbo.teams', 'updated_at') IS NULL
      ALTER TABLE [dbo].[teams] ADD [updated_at] DATETIME NULL DEFAULT GETDATE();

    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'team_members')
    BEGIN
      CREATE TABLE [dbo].[team_members] (
        [member_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [team_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [role] VARCHAR(20) NOT NULL DEFAULT 'MEMBER',
        [jersey_number] INT NULL,
        [position] NVARCHAR(50) NULL,
        [joined_at] DATETIME DEFAULT GETDATE(),
        CONSTRAINT [UQ_team_members_team_user] UNIQUE NONCLUSTERED ([team_id] ASC, [user_id] ASC)
      );
    END

    IF COL_LENGTH('dbo.team_members', 'jersey_number') IS NULL
      ALTER TABLE [dbo].[team_members] ADD [jersey_number] INT NULL;
    IF COL_LENGTH('dbo.team_members', 'position') IS NULL
      ALTER TABLE [dbo].[team_members] ADD [position] NVARCHAR(50) NULL;

    -- Gỡ bỏ check constraint cũ trên team_members.role nếu không hỗ trợ VICE_CAPTAIN
    DECLARE @tmRoleChk NVARCHAR(MAX) = N'';
    SELECT @tmRoleChk = @tmRoleChk + N'ALTER TABLE [dbo].[team_members] DROP CONSTRAINT [' + name + N'];'
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.team_members')
      AND definition LIKE '%role%';
    IF LEN(@tmRoleChk) > 0 EXEC sp_executesql @tmRoleChk;

    ALTER TABLE [dbo].[team_members] WITH CHECK ADD CONSTRAINT [CK_team_members_role]
      CHECK ([role] IN ('CAPTAIN', 'VICE_CAPTAIN', 'MEMBER'));

    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'team_invitations')
    BEGIN
      CREATE TABLE [dbo].[team_invitations] (
        [invitation_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [team_id] INT NOT NULL,
        [inviter_id] INT NOT NULL,
        [invitee_user_id] INT NULL,
        [invitee_email] VARCHAR(100) NULL,
        [invitee_phone] VARCHAR(20) NULL,
        [message] NVARCHAR(300) NULL,
        [status] VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        [created_at] DATETIME DEFAULT GETDATE(),
        [responded_at] DATETIME NULL,
        CONSTRAINT [CK_team_invitations_status] CHECK ([status] IN ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED'))
      );
      CREATE NONCLUSTERED INDEX [IX_team_invitations_invitee]
        ON [dbo].[team_invitations] ([invitee_user_id] ASC, [status] ASC);
      CREATE NONCLUSTERED INDEX [IX_team_invitations_team]
        ON [dbo].[team_invitations] ([team_id] ASC, [status] ASC);
    END
  `);

  // 3. S4-11: Tạo bảng [team_challenges] (Thách đấu giữa các đội)
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'team_challenges')
    BEGIN
      CREATE TABLE [dbo].[team_challenges] (
        [challenge_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [challenger_team_id] INT NOT NULL,
        [opponent_team_id] INT NOT NULL,
        [sport_id] INT NOT NULL,
        [court_id] INT NULL,
        [booking_id] INT NULL,
        [match_id] INT NULL,
        [scheduled_date] DATE NOT NULL,
        [start_time] TIME NOT NULL,
        [end_time] TIME NOT NULL,
        [location_note] NVARCHAR(255) NULL,
        [message] NVARCHAR(500) NULL,
        [stake_points] INT NOT NULL DEFAULT 25,
        [challenge_type] VARCHAR(20) NOT NULL DEFAULT 'CHALLENGE',
        [status] VARCHAR(30) NOT NULL DEFAULT 'PENDING',
        [created_by] INT NOT NULL,
        [responded_by] INT NULL,
        [responded_at] DATETIME NULL,
        [created_at] DATETIME DEFAULT GETDATE(),
        [updated_at] DATETIME DEFAULT GETDATE(),
        CONSTRAINT [CK_team_challenges_status]
          CHECK ([status] IN ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'SCORE_SUBMITTED', 'DISPUTED', 'COMPLETED'))
      );
      CREATE NONCLUSTERED INDEX [IX_team_challenges_teams]
        ON [dbo].[team_challenges] ([challenger_team_id] ASC, [opponent_team_id] ASC, [status] ASC);
    END
  `);

  // 4. S4-09 & S4-10: Tạo bảng [team_match_results] (Nhập & xác nhận tỷ số 2 chiều) và [team_ranking_history] (Lịch sử điểm ELO)
  await pool.request().query(`
    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'team_match_results')
    BEGIN
      CREATE TABLE [dbo].[team_match_results] (
        [result_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [challenge_id] INT NULL,
        [match_id] INT NULL,
        [sport_id] INT NOT NULL,
        [team_a_id] INT NOT NULL,
        [team_b_id] INT NOT NULL,
        [match_type] VARCHAR(20) NOT NULL DEFAULT 'RANKED',
        [stake_points] INT NOT NULL DEFAULT 0,
        [team_a_score] INT NULL,
        [team_b_score] INT NULL,
        [submitted_by_team_id] INT NULL,
        [submitted_by_user_id] INT NULL,
        [submitted_at] DATETIME NULL,
        [confirmed_by_team_id] INT NULL,
        [confirmed_by_user_id] INT NULL,
        [confirmed_at] DATETIME NULL,
        [dispute_reason] NVARCHAR(500) NULL,
        [counter_team_a_score] INT NULL,
        [counter_team_b_score] INT NULL,
        [status] VARCHAR(30) NOT NULL DEFAULT 'AWAITING_CONFIRMATION',
        [team_a_points_before] INT NULL,
        [team_b_points_before] INT NULL,
        [team_a_points_delta] INT NULL,
        [team_b_points_delta] INT NULL,
        [team_a_points_after] INT NULL,
        [team_b_points_after] INT NULL,
        [challenge_bonus_a] INT NOT NULL DEFAULT 0,
        [challenge_bonus_b] INT NOT NULL DEFAULT 0,
        [winner_team_id] INT NULL,
        [note] NVARCHAR(500) NULL,
        [match_date] DATETIME DEFAULT GETDATE(),
        [created_at] DATETIME DEFAULT GETDATE(),
        [updated_at] DATETIME DEFAULT GETDATE(),
        CONSTRAINT [CK_team_match_results_status]
          CHECK ([status] IN ('PENDING_SCORE', 'AWAITING_CONFIRMATION', 'DISPUTED', 'CONFIRMED'))
      );
      CREATE NONCLUSTERED INDEX [IX_team_match_results_teams]
        ON [dbo].[team_match_results] ([team_a_id] ASC, [team_b_id] ASC, [status] ASC);
    END

    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'team_ranking_history')
    BEGIN
      CREATE TABLE [dbo].[team_ranking_history] (
        [history_id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        [team_id] INT NOT NULL,
        [result_id] INT NOT NULL,
        [opponent_team_id] INT NOT NULL,
        [outcome] VARCHAR(10) NOT NULL,
        [points_before] INT NOT NULL,
        [elo_delta] INT NOT NULL,
        [challenge_bonus] INT NOT NULL DEFAULT 0,
        [total_delta] INT NOT NULL,
        [points_after] INT NOT NULL,
        [formula_summary] NVARCHAR(500) NULL,
        [created_at] DATETIME DEFAULT GETDATE(),
        CONSTRAINT [CK_team_ranking_history_outcome] CHECK ([outcome] IN ('WIN', 'DRAW', 'LOSS'))
      );
      CREATE NONCLUSTERED INDEX [IX_team_ranking_history_team]
        ON [dbo].[team_ranking_history] ([team_id] ASC, [created_at] DESC);
    END
  `);

  // 5. Đồng bộ dữ liệu nền an toàn (idempotent): đảm bảo đội trưởng có mặt trong team_members & thêm đội mẫu phong phú để demo bảng xếp hạng
  await pool.request().query(`
    -- Đảm bảo mọi đội trưởng của bảng teams đều là CAPTAIN trong team_members
    INSERT INTO [dbo].[team_members] ([team_id], [user_id], [role], [joined_at])
    SELECT t.team_id, t.captain_id, 'CAPTAIN', ISNULL(t.created_at, GETDATE())
    FROM [dbo].[teams] t
    WHERE NOT EXISTS (
      SELECT 1 FROM [dbo].[team_members] tm
      WHERE tm.team_id = t.team_id AND tm.user_id = t.captain_id
    );

    -- Cập nhật thông tin mô tả mặc định cho 2 đội sẵn có nếu còn trống
    UPDATE [dbo].[teams]
    SET description = ISNULL(description, N'Đội bóng phong trào sinh viên Học viện Công nghệ Bưu chính Viễn thông TP.HCM'),
        home_area = ISNULL(home_area, N'TP. Thủ Đức, TP.HCM'),
        challenge_points = CASE WHEN challenge_points = 0 AND wins > 0 THEN wins * 15 ELSE challenge_points END
    WHERE invite_code = 'PTIT2026';

    UPDATE [dbo].[teams]
    SET description = ISNULL(description, N'Đội bóng giao lưu cuối tuần khu vực Thủ Đức — luôn sẵn sàng nhận kèo!'),
        home_area = ISNULL(home_area, N'TP. Thủ Đức, TP.HCM'),
        challenge_points = CASE WHEN challenge_points = 0 AND wins > 0 THEN wins * 10 ELSE challenge_points END
    WHERE invite_code = 'TDU2026';
  `);

  // Seed thêm 2 đội mẫu nếu chưa có (sử dụng user thực tế có trong DB)
  const sampleTeams = [
    {
      email: 'huu.player@sportlink.vn',
      fallbackEmail: 'player@sportlink.vn',
      teamName: 'Saigon Smashers',
      sportName: 'Cầu lông',
      level: 'Khá',
      points: 1185,
      challengePoints: 75,
      matchesPlayed: 10,
      wins: 7,
      draws: 1,
      losses: 2,
      winStreak: 3,
      inviteCode: 'SGSM2026',
      homeArea: 'Quận 9, TP. Thủ Đức',
      description: 'CLB Cầu lông giao lưu & đấu hạng cuối tuần khu vực Thủ Đức.',
    },
    {
      email: 'player@sportlink.vn',
      fallbackEmail: 'minhkhoi@sportlink.vn',
      teamName: 'Thủ Đức Strikers FC',
      sportName: 'Bóng đá',
      level: 'Trung bình',
      points: 1015,
      challengePoints: 30,
      matchesPlayed: 5,
      wins: 2,
      draws: 2,
      losses: 1,
      winStreak: 1,
      inviteCode: 'TDSF2026',
      homeArea: 'Linh Trung, TP. Thủ Đức',
      description: 'Đội bóng 7 người giao hữu vui vẻ, uy tín, đúng giờ.',
    },
  ];

  for (const st of sampleTeams) {
    const existsRes = await pool
      .request()
      .input('code', sql.VarChar(20), st.inviteCode)
      .query('SELECT team_id FROM teams WHERE invite_code = @code');
    if (existsRes.recordset.length > 0) continue;

    const capRes = await pool
      .request()
      .input('e1', sql.VarChar(100), st.email)
      .input('e2', sql.VarChar(100), st.fallbackEmail)
      .query(`
        SELECT TOP 1 user_id FROM users
        WHERE email IN (@e1, @e2)
        ORDER BY CASE WHEN email = @e1 THEN 0 ELSE 1 END
      `);
    const captainId = capRes.recordset[0]?.user_id;
    if (!captainId) continue;

    const sportRes = await pool
      .request()
      .input('sName', sql.NVarChar(100), st.sportName)
      .query("SELECT TOP 1 sport_id FROM sports WHERE sport_name LIKE @sName AND owner_id IS NULL");
    const sportId = sportRes.recordset[0]?.sport_id || 1;

    const ins = await pool
      .request()
      .input('name', sql.NVarChar(120), st.teamName)
      .input('sportId', sql.Int, sportId)
      .input('captainId', sql.Int, captainId)
      .input('level', sql.NVarChar(50), st.level)
      .input('points', sql.Int, st.points)
      .input('cPoints', sql.Int, st.challengePoints)
      .input('played', sql.Int, st.matchesPlayed)
      .input('wins', sql.Int, st.wins)
      .input('draws', sql.Int, st.draws)
      .input('losses', sql.Int, st.losses)
      .input('streak', sql.Int, st.winStreak)
      .input('code', sql.VarChar(20), st.inviteCode)
      .input('area', sql.NVarChar(150), st.homeArea)
      .input('desc', sql.NVarChar(500), st.description)
      .query(`
        INSERT INTO teams (
          team_name, sport_id, captain_id, level, points, challenge_points,
          matches_played, wins, draws, losses, win_streak, invite_code,
          home_area, description, status, created_at, updated_at
        )
        OUTPUT INSERTED.team_id
        VALUES (
          @name, @sportId, @captainId, @level, @points, @cPoints,
          @played, @wins, @draws, @losses, @streak, @code,
          @area, @desc, 'ACTIVE', GETDATE(), GETDATE()
        )
      `);

    const newTeamId = ins.recordset[0]?.team_id;
    if (newTeamId) {
      await pool
        .request()
        .input('teamId', sql.Int, newTeamId)
        .input('userId', sql.Int, captainId)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = @teamId AND user_id = @userId)
          INSERT INTO team_members (team_id, user_id, role, joined_at)
          VALUES (@teamId, @userId, 'CAPTAIN', GETDATE())
        `);
    }
  }

  await runTeamJoinRequestMigration(pool);

  console.log('✅ Hoàn tất Migration Sprint 4 (Đặng Quang Luân) thành công!');
}

if (process.argv[1]?.endsWith('migrate_sprint4_luan.js')) {
  runSprint4LuanMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Lỗi migration Sprint 4:', err);
      process.exit(1);
    });
}
