import crypto from 'crypto';
import sql, { getPool } from '../../core/config/db.js';
import { AppError } from '../../core/errors/AppError.js';
import {
  createNotificationSafe,
  createNotificationsForUsers,
} from '../notifications/notification.service.js';
import {
  RANKING_FORMULA_CONFIG,
  calculateTeamRatingUpdate,
  compareLeaderboardTeams,
  getTeamTier,
} from './ranking.engine.js';
import { runTeamJoinRequestMigration } from '../../scripts/migrate_team_join_requests.js';

let joinRequestsSchemaPromise = null;

async function ensureJoinRequestsSchema(pool) {
  if (!joinRequestsSchemaPromise) {
    joinRequestsSchemaPromise = runTeamJoinRequestMigration(pool).catch((err) => {
      joinRequestsSchemaPromise = null;
      throw err;
    });
  }
  await joinRequestsSchemaPromise;
}

function decodeOriginalFilename(raw) {
  if (!raw) return null;
  try {
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    return decoded.includes('\uFFFD') ? raw : decoded;
  } catch {
    return raw;
  }
}

function mapJoinRequestRow(row) {
  if (!row) return null;
  const dobRaw = row.applicant_date_of_birth || row.applicant_dob || null;
  let dobStr = null;
  if (dobRaw) {
    dobStr = formatDateShort(dobRaw);
  }
  return {
    requestId: Number(row.request_id),
    teamId: Number(row.team_id),
    teamName: row.team_name || '',
    sportId: row.sport_id != null ? Number(row.sport_id) : null,
    sportName: row.sport_name || 'Thể thao',
    teamLevel: row.team_level || 'Phong trào',
    teamHomeArea: row.team_home_area || '',
    captainId: row.captain_id != null ? Number(row.captain_id) : null,
    captainName: row.captain_name || '',
    userId: Number(row.user_id),
    applicantName: row.full_name || row.applicant_full_name || 'Người chơi',
    applicantEmail: row.applicant_email || '',
    applicantPhone: row.contact_phone || row.applicant_phone || '',
    applicantAvatar: row.applicant_avatar || null,
    applicantReputation: Number(row.applicant_reputation ?? 5.0),
    applicantGender: row.applicant_gender || '',
    applicantDob: dobStr,
    applicantAddress: row.applicant_address || '',
    applicantBio: row.applicant_bio || '',
    position: row.position || '',
    skillLevel: row.skill_level || 'Phong trào',
    preferredJerseyNumber:
      row.preferred_jersey_number != null ? Number(row.preferred_jersey_number) : null,
    heightCm: row.height_cm != null ? Number(row.height_cm) : null,
    weightKg: row.weight_kg != null ? Number(row.weight_kg) : null,
    experience: row.experience || '',
    availability: row.availability || '',
    achievements: row.achievements || '',
    introduction: row.introduction || '',
    cvFileUrl: row.cv_file_url || null,
    cvFileName: row.cv_file_name || null,
    status: String(row.status || 'PENDING').toUpperCase(),
    responseNote: row.response_note || '',
    respondedBy: row.responded_by != null ? Number(row.responded_by) : null,
    respondedByName: row.responded_by_name || null,
    respondedAt: row.responded_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

/**
 * ============================================================================
 * SPORTLINK - TEAM, SCORE CONFIRMATION, LEADERBOARD & CHALLENGE SERVICE
 * Phụ trách: Đặng Quang Luân (Sprint 4)
 * - S4-08 (WBS 5.2.6): Quản lý đội bóng (tạo đội, mời thành viên, phân quyền)
 * - S4-09 (WBS 5.3.4): Nhập và xác nhận tỷ số hai chiều giữa hai đội
 * - S4-10 (WBS 5.3.5): Công thức điểm xếp hạng đội ELO & bảng xếp hạng (TC05)
 * - S4-11 (WBS 5.3.6): Hệ thống thách đấu và tính điểm thách đấu
 * ============================================================================
 */

function generateInviteCode(teamName = 'TEAM') {
  const prefix = String(teamName)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'X');
  const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}${randomSuffix}`;
}

function formatTimeShort(val) {
  if (!val) return '18:00';
  if (val instanceof Date) {
    return `${String(val.getUTCHours()).padStart(2, '0')}:${String(val.getUTCMinutes()).padStart(2, '0')}`;
  }
  const m = String(val).match(/(\d{2}:\d{2})/);
  return m ? m[1] : String(val).slice(0, 5);
}

function formatDateShort(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return `${val.getUTCFullYear()}-${String(val.getUTCMonth() + 1).padStart(2, '0')}-${String(
      val.getUTCDate()
    ).padStart(2, '0')}`;
  }
  return String(val).slice(0, 10);
}

/**
 * Kiểm tra người dùng có phải Đội trưởng hoặc Đội phó của một đội bóng không.
 */
async function assertTeamManager(pool, teamId, userId, captainOnly = false) {
  const res = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .input('userId', sql.Int, Number(userId))
    .query(`
      SELECT t.team_id, t.team_name, t.captain_id, t.sport_id, t.points, t.challenge_points,
             t.max_members, tm.role AS member_role
      FROM teams t
      LEFT JOIN team_members tm ON tm.team_id = t.team_id AND tm.user_id = @userId
      WHERE t.team_id = @teamId AND ISNULL(t.status, 'ACTIVE') = 'ACTIVE'
    `);

  const row = res.recordset[0];
  if (!row) {
    throw new AppError('Không tìm thấy đội bóng.', 404);
  }

  const isCaptain = Number(row.captain_id) === Number(userId) || row.member_role === 'CAPTAIN';
  const isViceCaptain = row.member_role === 'VICE_CAPTAIN';

  if (captainOnly && !isCaptain) {
    throw new AppError('Chỉ Đội trưởng mới có quyền thực hiện thao tác này.', 403);
  }
  if (!captainOnly && !isCaptain && !isViceCaptain) {
    throw new AppError('Chỉ Đội trưởng hoặc Đội phó của đội mới được phép thực hiện thao tác này.', 403);
  }

  return { ...row, isCaptain, isViceCaptain };
}

/**
 * Lấy danh sách ID các thành viên của 1 đội để gửi thông báo.
 */
async function getTeamMemberUserIds(pool, teamId) {
  const res = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .query('SELECT user_id FROM team_members WHERE team_id = @teamId');
  return res.recordset.map((r) => Number(r.user_id));
}

// ============================================================================
// S4-08: QUẢN LÝ ĐỘI BÓNG (TẠO ĐỘI, CẬP NHẬT, MỜI THÀNH VIÊN, THAM GIA)
// ============================================================================

export async function listTeams(filters = {}, currentUser = null) {
  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);
  const req = pool.request();
  const conditions = ["ISNULL(t.status, 'ACTIVE') = 'ACTIVE'"];

  if (filters.sportId && filters.sportId !== 'ALL') {
    req.input('sportId', sql.Int, Number(filters.sportId));
    conditions.push('t.sport_id = @sportId');
  }
  if (filters.level && filters.level !== 'ALL') {
    req.input('level', sql.NVarChar(50), String(filters.level));
    conditions.push('t.level = @level');
  }
  if (filters.search && String(filters.search).trim()) {
    req.input('search', sql.NVarChar(150), `%${String(filters.search).trim()}%`);
    conditions.push(
      "(t.team_name LIKE @search OR ISNULL(t.home_area, N'') LIKE @search OR ISNULL(u.full_name, N'') LIKE @search)"
    );
  }
  if (String(filters.mine).toLowerCase() === 'true' && currentUser?.id) {
    req.input('myUserId', sql.Int, Number(currentUser.id));
    conditions.push(
      '(t.captain_id = @myUserId OR EXISTS (SELECT 1 FROM team_members tm2 WHERE tm2.team_id = t.team_id AND tm2.user_id = @myUserId))'
    );
  }

  const userIdForRole = currentUser?.id ? Number(currentUser.id) : 0;
  req.input('viewerId', sql.Int, userIdForRole);

  const result = await req.query(`
    SELECT
      t.team_id, t.team_name, t.sport_id, t.captain_id, t.level,
      ISNULL(t.points, 1000) AS points,
      ISNULL(t.challenge_points, 0) AS challenge_points,
      ISNULL(t.matches_played, 0) AS matches_played,
      ISNULL(t.wins, 0) AS wins,
      ISNULL(t.draws, 0) AS draws,
      ISNULL(t.losses, 0) AS losses,
      ISNULL(t.win_streak, 0) AS win_streak,
      t.description, t.home_area, t.logo_url,
      ISNULL(t.max_members, 20) AS max_members,
      t.created_at,
      s.sport_name,
      u.full_name AS captain_name,
      u.avatar_url AS captain_avatar,
      (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.team_id) AS member_count,
      (SELECT TOP 1 tm3.role FROM team_members tm3 WHERE tm3.team_id = t.team_id AND tm3.user_id = @viewerId) AS my_role,
      (SELECT TOP 1 jr.request_id FROM team_join_requests jr WHERE jr.team_id = t.team_id AND jr.user_id = @viewerId AND jr.status = 'PENDING' ORDER BY jr.created_at DESC) AS my_pending_request_id,
      (SELECT TOP 1 jr2.status FROM team_join_requests jr2 WHERE jr2.team_id = t.team_id AND jr2.user_id = @viewerId AND jr2.status <> 'CANCELLED' ORDER BY CASE WHEN jr2.status = 'PENDING' THEN 0 ELSE 1 END, jr2.created_at DESC) AS my_join_request_status,
      (SELECT COUNT(*) FROM team_join_requests jr3 WHERE jr3.team_id = t.team_id AND jr3.status = 'PENDING') AS pending_join_request_count
    FROM teams t
    LEFT JOIN sports s ON t.sport_id = s.sport_id
    LEFT JOIN users u ON t.captain_id = u.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY ISNULL(t.points, 1000) DESC, t.team_id ASC
  `);

  return result.recordset.map((t) => {
    const matchesPlayed = Number(t.matches_played || 0);
    const wins = Number(t.wins || 0);
    const points = Number(t.points || 1000);
    const myRole = t.my_role || (Number(t.captain_id) === userIdForRole ? 'CAPTAIN' : null);
    const isCaptain = myRole === 'CAPTAIN';
    return {
      teamId: t.team_id,
      teamName: t.team_name,
      sportId: t.sport_id,
      sportName: t.sport_name || 'Thể thao',
      captainId: t.captain_id,
      captainName: t.captain_name || 'Đội trưởng',
      captainAvatar: t.captain_avatar || null,
      level: t.level || 'Phong trào',
      points,
      challengePoints: Number(t.challenge_points || 0),
      matchesPlayed,
      wins,
      draws: Number(t.draws || 0),
      losses: Number(t.losses || 0),
      winStreak: Number(t.win_streak || 0),
      winRate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
      tier: getTeamTier(points),
      description: t.description || '',
      homeArea: t.home_area || '',
      logoUrl: t.logo_url || null,
      maxMembers: Number(t.max_members || 20),
      memberCount: Number(t.member_count || 1),
      myRole,
      isMember: Boolean(t.my_role) || Number(t.captain_id) === userIdForRole,
      myJoinRequestId: t.my_pending_request_id != null ? Number(t.my_pending_request_id) : null,
      myJoinRequestStatus: t.my_join_request_status || null,
      pendingJoinRequestCount: isCaptain ? Number(t.pending_join_request_count || 0) : 0,
      createdAt: t.created_at,
    };
  });
}

export async function getTeamDetail(teamId, currentUser = null) {
  const cleanId = Number(teamId);
  if (!cleanId || Number.isNaN(cleanId)) {
    throw new AppError('Mã đội bóng không hợp lệ.', 400);
  }

  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);
  const viewerId = currentUser?.id ? Number(currentUser.id) : 0;

  const teamRes = await pool
    .request()
    .input('teamId', sql.Int, cleanId)
    .input('viewerId', sql.Int, viewerId)
    .query(`
      SELECT
        t.*, s.sport_name, u.full_name AS captain_name, u.email AS captain_email, u.phone AS captain_phone,
        (SELECT TOP 1 tm3.role FROM team_members tm3 WHERE tm3.team_id = t.team_id AND tm3.user_id = @viewerId) AS my_role
      FROM teams t
      LEFT JOIN sports s ON t.sport_id = s.sport_id
      LEFT JOIN users u ON t.captain_id = u.user_id
      WHERE t.team_id = @teamId AND ISNULL(t.status, 'ACTIVE') = 'ACTIVE'
    `);

  const t = teamRes.recordset[0];
  if (!t) {
    throw new AppError('Không tìm thấy đội bóng.', 404);
  }

  const membersRes = await pool
    .request()
    .input('teamId', sql.Int, cleanId)
    .query(`
      SELECT tm.member_id, tm.team_id, tm.user_id, tm.role, tm.jersey_number, tm.position, tm.joined_at,
             u.full_name, u.email, u.phone, u.avatar_url, ISNULL(u.reputation_score, 5.0) AS reputation_score
      FROM team_members tm
      JOIN users u ON tm.user_id = u.user_id
      WHERE tm.team_id = @teamId
      ORDER BY CASE tm.role WHEN 'CAPTAIN' THEN 0 WHEN 'VICE_CAPTAIN' THEN 1 ELSE 2 END, tm.joined_at ASC
    `);

  const invitationsRes = await pool
    .request()
    .input('teamId', sql.Int, cleanId)
    .query(`
      SELECT inv.invitation_id, inv.team_id, inv.inviter_id, inv.invitee_user_id,
             inv.invitee_email, inv.invitee_phone, inv.message, inv.status, inv.created_at, inv.responded_at,
             u.full_name AS invitee_name, inviter.full_name AS inviter_name
      FROM team_invitations inv
      LEFT JOIN users u ON inv.invitee_user_id = u.user_id
      LEFT JOIN users inviter ON inv.inviter_id = inviter.user_id
      WHERE inv.team_id = @teamId AND inv.status = 'PENDING'
      ORDER BY inv.created_at DESC
    `);

  const historyRes = await pool
    .request()
    .input('teamId', sql.Int, cleanId)
    .query(`
      SELECT TOP 15 h.*, opp.team_name AS opponent_name,
             r.team_a_id, r.team_b_id, r.team_a_score, r.team_b_score, r.match_type
      FROM team_ranking_history h
      LEFT JOIN teams opp ON h.opponent_team_id = opp.team_id
      LEFT JOIN team_match_results r ON h.result_id = r.result_id
      WHERE h.team_id = @teamId
      ORDER BY h.created_at DESC, h.history_id DESC
    `);

  const myRole = t.my_role || (Number(t.captain_id) === viewerId ? 'CAPTAIN' : null);
  const isMember = Boolean(t.my_role) || Number(t.captain_id) === viewerId;
  const isCaptain = myRole === 'CAPTAIN';

  let joinRequests = [];
  if (isCaptain) {
    const jrRes = await pool
      .request()
      .input('teamId', sql.Int, cleanId)
      .query(`
        SELECT r.*,
               t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
               s.sport_name,
               cap.full_name AS captain_name,
               u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
               u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
               u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
               u.address AS applicant_address, u.bio AS applicant_bio,
               resp.full_name AS responded_by_name
        FROM team_join_requests r
        JOIN teams t ON r.team_id = t.team_id
        LEFT JOIN sports s ON t.sport_id = s.sport_id
        LEFT JOIN users cap ON t.captain_id = cap.user_id
        JOIN users u ON r.user_id = u.user_id
        LEFT JOIN users resp ON r.responded_by = resp.user_id
        WHERE r.team_id = @teamId AND r.status <> 'CANCELLED'
        ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
      `);
    joinRequests = jrRes.recordset.map(mapJoinRequestRow);
  }

  let myJoinRequest = null;
  if (viewerId > 0 && !isMember) {
    const myJrRes = await pool
      .request()
      .input('teamId', sql.Int, cleanId)
      .input('userId', sql.Int, viewerId)
      .query(`
        SELECT TOP 1 r.*,
               t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
               s.sport_name,
               cap.full_name AS captain_name,
               u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
               u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
               u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
               u.address AS applicant_address, u.bio AS applicant_bio,
               resp.full_name AS responded_by_name
        FROM team_join_requests r
        JOIN teams t ON r.team_id = t.team_id
        LEFT JOIN sports s ON t.sport_id = s.sport_id
        LEFT JOIN users cap ON t.captain_id = cap.user_id
        JOIN users u ON r.user_id = u.user_id
        LEFT JOIN users resp ON r.responded_by = resp.user_id
        WHERE r.team_id = @teamId AND r.user_id = @userId AND r.status <> 'CANCELLED'
        ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
      `);
    myJoinRequest = myJrRes.recordset[0] ? mapJoinRequestRow(myJrRes.recordset[0]) : null;
  }

  const matchesPlayed = Number(t.matches_played || 0);
  const wins = Number(t.wins || 0);
  const points = Number(t.points || 1000);
  const pendingJoinRequestCount = joinRequests.filter((r) => r.status === 'PENDING').length;

  return {
    teamId: t.team_id,
    teamName: t.team_name,
    sportId: t.sport_id,
    sportName: t.sport_name || 'Thể thao',
    captainId: t.captain_id,
    captainName: t.captain_name || 'Đội trưởng',
    level: t.level || 'Phong trào',
    points,
    challengePoints: Number(t.challenge_points || 0),
    matchesPlayed,
    wins,
    draws: Number(t.draws || 0),
    losses: Number(t.losses || 0),
    winStreak: Number(t.win_streak || 0),
    winRate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
    tier: getTeamTier(points),
    description: t.description || '',
    homeArea: t.home_area || '',
    logoUrl: t.logo_url || null,
    maxMembers: Number(t.max_members || 20),
    memberCount: membersRes.recordset.length,
    myRole,
    isMember,
    myJoinRequestId: myJoinRequest?.status === 'PENDING' ? myJoinRequest.requestId : null,
    myJoinRequestStatus: myJoinRequest?.status || null,
    myJoinRequest,
    pendingJoinRequestCount,
    joinRequests,
    createdAt: t.created_at,
    members: membersRes.recordset.map((m) => ({
      memberId: m.member_id,
      userId: m.user_id,
      fullName: m.full_name,
      email: m.email,
      phone: m.phone,
      avatarUrl: m.avatar_url,
      reputationScore: Number(m.reputation_score ?? 5.0),
      role: m.role,
      jerseyNumber: m.jersey_number,
      position: m.position || '',
      joinedAt: m.joined_at,
    })),
    pendingInvitations: invitationsRes.recordset.map((inv) => ({
      invitationId: inv.invitation_id,
      inviteeUserId: inv.invitee_user_id,
      inviteeName: inv.invitee_name || inv.invitee_email || inv.invitee_phone || 'Thành viên',
      inviteeEmail: inv.invitee_email,
      inviteePhone: inv.invitee_phone,
      inviterName: inv.inviter_name,
      message: inv.message || '',
      status: inv.status,
      createdAt: inv.created_at,
    })),
    rankingHistory: historyRes.recordset.map((h) => ({
      historyId: h.history_id,
      resultId: h.result_id,
      opponentTeamId: h.opponent_team_id,
      opponentName: h.opponent_name || `Đội #${h.opponent_team_id}`,
      outcome: h.outcome,
      scoreDisplay:
        h.team_a_score !== null && h.team_b_score !== null
          ? Number(h.team_a_id) === cleanId
            ? `${h.team_a_score} - ${h.team_b_score}`
            : `${h.team_b_score} - ${h.team_a_score}`
          : '',
      matchType: h.match_type || 'RANKED',
      pointsBefore: Number(h.points_before),
      eloDelta: Number(h.elo_delta),
      challengeBonus: Number(h.challenge_bonus || 0),
      totalDelta: Number(h.total_delta),
      pointsAfter: Number(h.points_after),
      formulaSummary: h.formula_summary || '',
      createdAt: h.created_at,
    })),
  };
}

export async function createTeam(data = {}, actorUser) {
  const teamName = String(data.teamName || data.name || '').trim();
  const sportId = Number(data.sportId || 1);
  const level = String(data.level || 'Phong trào').trim();
  const description = String(data.description || '').trim();
  const homeArea = String(data.homeArea || '').trim();
  const maxMembers = Math.max(2, Math.min(50, Number(data.maxMembers || 20)));

  if (!teamName || teamName.length < 2) {
    throw new AppError('Tên đội bóng phải có ít nhất 2 ký tự.', 400);
  }
  if (!sportId || Number.isNaN(sportId)) {
    throw new AppError('Vui lòng chọn môn thể thao hợp lệ.', 400);
  }

  const pool = await getPool();
  const sportCheck = await pool
    .request()
    .input('sportId', sql.Int, sportId)
    .query('SELECT sport_id, sport_name FROM sports WHERE sport_id = @sportId');
  if (sportCheck.recordset.length === 0) {
    throw new AppError('Môn thể thao không tồn tại.', 404);
  }

  let inviteCode = generateInviteCode(teamName);
  // Đảm bảo mã mời không trùng
  for (let i = 0; i < 5; i++) {
    const dup = await pool
      .request()
      .input('code', sql.VarChar(20), inviteCode)
      .query('SELECT team_id FROM teams WHERE invite_code = @code');
    if (dup.recordset.length === 0) break;
    inviteCode = generateInviteCode(teamName);
  }

  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);

  let createdTeamId = null;
  try {
    const ins = await new sql.Request(transaction)
      .input('teamName', sql.NVarChar(120), teamName)
      .input('sportId', sql.Int, sportId)
      .input('captainId', sql.Int, Number(actorUser.id))
      .input('level', sql.NVarChar(50), level)
      .input('points', sql.Int, RANKING_FORMULA_CONFIG.initialPoints)
      .input('inviteCode', sql.VarChar(20), inviteCode)
      .input('description', sql.NVarChar(500), description || null)
      .input('homeArea', sql.NVarChar(150), homeArea || null)
      .input('maxMembers', sql.Int, maxMembers)
      .query(`
        INSERT INTO teams (
          team_name, sport_id, captain_id, level, points, challenge_points,
          matches_played, wins, draws, losses, win_streak, invite_code,
          description, home_area, max_members, status, created_at, updated_at
        )
        OUTPUT INSERTED.team_id
        VALUES (
          @teamName, @sportId, @captainId, @level, @points, 0,
          0, 0, 0, 0, 0, @inviteCode,
          @description, @homeArea, @maxMembers, 'ACTIVE', GETDATE(), GETDATE()
        )
      `);

    createdTeamId = ins.recordset[0].team_id;

    await new sql.Request(transaction)
      .input('teamId', sql.Int, createdTeamId)
      .input('userId', sql.Int, Number(actorUser.id))
      .query(`
        INSERT INTO team_members (team_id, user_id, role, joined_at)
        VALUES (@teamId, @userId, 'CAPTAIN', GETDATE())
      `);

    await transaction.commit();
  } catch (err) {
    try {
      await transaction.rollback();
    } catch {}
    throw err;
  }

  return getTeamDetail(createdTeamId, actorUser);
}

export async function updateTeam(teamId, data = {}, actorUser) {
  const pool = await getPool();
  await assertTeamManager(pool, teamId, actorUser.id, false);

  const teamName = data.teamName !== undefined ? String(data.teamName).trim() : null;
  if (teamName !== null && teamName.length < 2) {
    throw new AppError('Tên đội bóng phải có ít nhất 2 ký tự.', 400);
  }
  const level = data.level !== undefined ? String(data.level).trim() : null;
  const description = data.description !== undefined ? String(data.description).trim() : null;
  const homeArea = data.homeArea !== undefined ? String(data.homeArea).trim() : null;
  const maxMembers =
    data.maxMembers !== undefined ? Math.max(2, Math.min(50, Number(data.maxMembers))) : null;

  await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .input('teamName', sql.NVarChar(120), teamName)
    .input('level', sql.NVarChar(50), level)
    .input('description', sql.NVarChar(500), description)
    .input('homeArea', sql.NVarChar(150), homeArea)
    .input('maxMembers', sql.Int, maxMembers)
    .query(`
      UPDATE teams
      SET team_name = COALESCE(@teamName, team_name),
          level = COALESCE(@level, level),
          description = COALESCE(@description, description),
          home_area = COALESCE(@homeArea, home_area),
          max_members = COALESCE(@maxMembers, max_members),
          updated_at = GETDATE()
      WHERE team_id = @teamId
    `);

  return getTeamDetail(teamId, actorUser);
}

// ============================================================================
// XIN GIA NHẬP ĐỘI BÓNG BẰNG CV CÁ NHÂN & ĐỘI TRƯỞNG DUYỆT / TỪ CHỐI
// ============================================================================

function parseOptionalInt(val, min, max, label) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AppError(`${label} phải là số nguyên từ ${min} đến ${max}.`, 400);
  }
  return num;
}

export async function submitTeamJoinRequest(teamId, data = {}, file = null, actorUser) {
  const cleanTeamId = Number(teamId);
  if (!cleanTeamId || Number.isNaN(cleanTeamId)) {
    throw new AppError('Mã đội bóng không hợp lệ.', 400);
  }

  const position = String(data.position || '').trim();
  const skillLevel = String(data.skillLevel || 'Phong trào').trim().slice(0, 50);
  const experience = String(data.experience || '').trim();
  const introduction = String(data.introduction || '').trim();
  const availability = String(data.availability || '').trim().slice(0, 300);
  const achievements = String(data.achievements || '').trim().slice(0, 500);
  const contactPhoneInput = String(data.contactPhone || '').trim().slice(0, 30);

  if (position.length < 2 || position.length > 100) {
    throw new AppError('Vui lòng nhập vị trí thi đấu / sở trường (2 - 100 ký tự).', 400);
  }
  if (experience.length < 5 || experience.length > 1000) {
    throw new AppError('Vui lòng mô tả kinh nghiệm thi đấu (tối thiểu 5 ký tự).', 400);
  }
  if (introduction.length < 5 || introduction.length > 1000) {
    throw new AppError('Vui lòng nhập lời giới thiệu bản thân / lý do xin vào đội (tối thiểu 5 ký tự).', 400);
  }

  const preferredJerseyNumber = parseOptionalInt(data.preferredJerseyNumber, 1, 99, 'Số áo mong muốn');
  const heightCm = parseOptionalInt(data.heightCm, 100, 250, 'Chiều cao (cm)');
  const weightKg = parseOptionalInt(data.weightKg, 30, 200, 'Cân nặng (kg)');

  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);

  const teamRes = await pool
    .request()
    .input('teamId', sql.Int, cleanTeamId)
    .query(`
      SELECT t.team_id, t.team_name, t.captain_id, t.sport_id, t.level, t.home_area,
             ISNULL(t.max_members, 20) AS max_members,
             (SELECT COUNT(*) FROM team_members WHERE team_id = t.team_id) AS member_count
      FROM teams t
      WHERE t.team_id = @teamId AND ISNULL(t.status, 'ACTIVE') = 'ACTIVE'
    `);

  const team = teamRes.recordset[0];
  if (!team) {
    throw new AppError('Không tìm thấy đội bóng.', 404);
  }

  const userId = Number(actorUser.id);
  if (Number(team.captain_id) === userId) {
    throw new AppError('Bạn là Đội trưởng của đội bóng này rồi.', 409);
  }

  const memberCheck = await pool
    .request()
    .input('teamId', sql.Int, cleanTeamId)
    .input('userId', sql.Int, userId)
    .query('SELECT member_id FROM team_members WHERE team_id = @teamId AND user_id = @userId');
  if (memberCheck.recordset.length > 0) {
    throw new AppError(`Bạn đã là thành viên của đội "${team.team_name}" rồi.`, 409);
  }

  if (Number(team.member_count) >= Number(team.max_members)) {
    throw new AppError(
      `Đội "${team.team_name}" đã đủ số lượng thành viên tối đa (${team.max_members}).`,
      400
    );
  }

  const pendingCheck = await pool
    .request()
    .input('teamId', sql.Int, cleanTeamId)
    .input('userId', sql.Int, userId)
    .query(`
      SELECT request_id FROM team_join_requests
      WHERE team_id = @teamId AND user_id = @userId AND status = 'PENDING'
    `);
  if (pendingCheck.recordset.length > 0) {
    throw new AppError(
      `Bạn đã gửi CV xin gia nhập đội "${team.team_name}" và đang chờ Đội trưởng xét duyệt.`,
      409
    );
  }

  const userRes = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query('SELECT full_name, phone, email FROM users WHERE user_id = @userId');
  const applicant = userRes.recordset[0] || {};
  const applicantName = String(data.fullName || applicant.full_name || actorUser.fullName || 'Người chơi')
    .trim()
    .slice(0, 120);
  const finalPhone = contactPhoneInput || applicant.phone || null;

  const cvFileUrl = file ? `/uploads/team-cvs/${file.filename}` : null;
  const cvFileName = file ? decodeOriginalFilename(file.originalname)?.slice(0, 255) : null;

  const ins = await pool
    .request()
    .input('teamId', sql.Int, cleanTeamId)
    .input('userId', sql.Int, userId)
    .input('fullName', sql.NVarChar(120), applicantName)
    .input('contactPhone', sql.VarChar(30), finalPhone)
    .input('position', sql.NVarChar(100), position)
    .input('skillLevel', sql.NVarChar(50), skillLevel || 'Phong trào')
    .input('preferredJerseyNumber', sql.Int, preferredJerseyNumber)
    .input('heightCm', sql.Int, heightCm)
    .input('weightKg', sql.Int, weightKg)
    .input('experience', sql.NVarChar(1000), experience)
    .input('availability', sql.NVarChar(300), availability || null)
    .input('achievements', sql.NVarChar(500), achievements || null)
    .input('introduction', sql.NVarChar(1000), introduction)
    .input('cvFileUrl', sql.NVarChar(500), cvFileUrl)
    .input('cvFileName', sql.NVarChar(255), cvFileName)
    .query(`
      INSERT INTO team_join_requests (
        team_id, user_id, full_name, contact_phone, position, skill_level,
        preferred_jersey_number, height_cm, weight_kg, experience, availability,
        achievements, introduction, cv_file_url, cv_file_name, status, created_at, updated_at
      )
      OUTPUT INSERTED.request_id
      VALUES (
        @teamId, @userId, @fullName, @contactPhone, @position, @skillLevel,
        @preferredJerseyNumber, @heightCm, @weightKg, @experience, @availability,
        @achievements, @introduction, @cvFileUrl, @cvFileName, 'PENDING', GETDATE(), GETDATE()
      )
    `);

  const createdRequestId = ins.recordset[0].request_id;

  await createNotificationSafe(pool, {
    userId: team.captain_id,
    type: 'TEAM',
    link: `/teams?tab=requests&teamId=${cleanTeamId}`,
    title: `CV mới xin gia nhập đội "${team.team_name}"`,
    content: `${applicantName} (Vị trí: ${position} · Trình độ: ${skillLevel}) vừa gửi CV cá nhân xin vào đội "${team.team_name}". Hãy xem xét và duyệt hồ sơ!`,
  });

  const detailRes = await pool
    .request()
    .input('requestId', sql.Int, createdRequestId)
    .query(`
      SELECT r.*,
             t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
             s.sport_name,
             cap.full_name AS captain_name,
             u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
             u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
             u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
             u.address AS applicant_address, u.bio AS applicant_bio,
             resp.full_name AS responded_by_name
      FROM team_join_requests r
      JOIN teams t ON r.team_id = t.team_id
      LEFT JOIN sports s ON t.sport_id = s.sport_id
      LEFT JOIN users cap ON t.captain_id = cap.user_id
      JOIN users u ON r.user_id = u.user_id
      LEFT JOIN users resp ON r.responded_by = resp.user_id
      WHERE r.request_id = @requestId
    `);

  return mapJoinRequestRow(detailRes.recordset[0]);
}

export async function getMyTeamJoinRequests(actorUser) {
  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);

  const res = await pool
    .request()
    .input('userId', sql.Int, Number(actorUser.id))
    .query(`
      SELECT r.*,
             t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
             s.sport_name,
             cap.full_name AS captain_name,
             u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
             u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
             u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
             u.address AS applicant_address, u.bio AS applicant_bio,
             resp.full_name AS responded_by_name
      FROM team_join_requests r
      JOIN teams t ON r.team_id = t.team_id
      LEFT JOIN sports s ON t.sport_id = s.sport_id
      LEFT JOIN users cap ON t.captain_id = cap.user_id
      JOIN users u ON r.user_id = u.user_id
      LEFT JOIN users resp ON r.responded_by = resp.user_id
      WHERE r.user_id = @userId
      ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
    `);

  return res.recordset.map(mapJoinRequestRow);
}

export async function getCaptainTeamJoinRequests(filters = {}, actorUser) {
  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);

  const req = pool.request().input('captainId', sql.Int, Number(actorUser.id));
  const conditions = [
    "ISNULL(t.status, 'ACTIVE') = 'ACTIVE'",
    "r.status <> 'CANCELLED'",
    "(t.captain_id = @captainId OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = t.team_id AND tm.user_id = @captainId AND tm.role = 'CAPTAIN'))",
  ];

  if (filters.teamId) {
    req.input('teamId', sql.Int, Number(filters.teamId));
    conditions.push('r.team_id = @teamId');
  }
  if (filters.status && String(filters.status).toUpperCase() !== 'ALL') {
    req.input('status', sql.VarChar(20), String(filters.status).toUpperCase());
    conditions.push('r.status = @status');
  }

  const res = await req.query(`
    SELECT r.*,
           t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
           s.sport_name,
           cap.full_name AS captain_name,
           u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
           u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
           u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
           u.address AS applicant_address, u.bio AS applicant_bio,
           resp.full_name AS responded_by_name
    FROM team_join_requests r
    JOIN teams t ON r.team_id = t.team_id
    LEFT JOIN sports s ON t.sport_id = s.sport_id
    LEFT JOIN users cap ON t.captain_id = cap.user_id
    JOIN users u ON r.user_id = u.user_id
    LEFT JOIN users resp ON r.responded_by = resp.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
  `);

  return res.recordset.map(mapJoinRequestRow);
}

export async function getTeamJoinRequestsForCaptain(teamId, actorUser) {
  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);
  await assertTeamManager(pool, teamId, actorUser.id, true);

  const res = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .query(`
      SELECT r.*,
             t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
             s.sport_name,
             cap.full_name AS captain_name,
             u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
             u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
             u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
             u.address AS applicant_address, u.bio AS applicant_bio,
             resp.full_name AS responded_by_name
      FROM team_join_requests r
      JOIN teams t ON r.team_id = t.team_id
      LEFT JOIN sports s ON t.sport_id = s.sport_id
      LEFT JOIN users cap ON t.captain_id = cap.user_id
      JOIN users u ON r.user_id = u.user_id
      LEFT JOIN users resp ON r.responded_by = resp.user_id
      WHERE r.team_id = @teamId AND r.status <> 'CANCELLED'
      ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.created_at DESC
    `);

  return res.recordset.map(mapJoinRequestRow);
}

export async function respondToTeamJoinRequest(teamId, requestId, payload = {}, actorUser) {
  const cleanTeamId = Number(teamId);
  const cleanRequestId = Number(requestId);
  if (!cleanTeamId || Number.isNaN(cleanTeamId) || !cleanRequestId || Number.isNaN(cleanRequestId)) {
    throw new AppError('Mã đội bóng hoặc mã đơn xin gia nhập không hợp lệ.', 400);
  }

  const rawAction = String(payload.action || '').trim().toUpperCase();
  const normalizedAction = rawAction === 'ACCEPT' ? 'APPROVE' : rawAction;
  if (!['APPROVE', 'REJECT'].includes(normalizedAction)) {
    throw new AppError('Hành động không hợp lệ (chỉ chấp nhận APPROVE hoặc REJECT).', 400);
  }
  const responseNote = String(payload.responseNote || payload.note || '').trim().slice(0, 500) || null;

  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);

  // Chỉ Đội trưởng mới được duyệt / từ chối CV xin vào đội
  const team = await assertTeamManager(pool, cleanTeamId, actorUser.id, true);

  const tx = new sql.Transaction(pool);
  await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);

  let targetRequest = null;
  const nextStatus = normalizedAction === 'APPROVE' ? 'APPROVED' : 'REJECTED';

  try {
    const reqRes = await new sql.Request(tx)
      .input('requestId', sql.Int, cleanRequestId)
      .input('teamId', sql.Int, cleanTeamId)
      .query(`
        SELECT r.*, u.full_name AS applicant_full_name
        FROM team_join_requests r WITH (UPDLOCK, HOLDLOCK)
        JOIN users u ON r.user_id = u.user_id
        WHERE r.request_id = @requestId AND r.team_id = @teamId
      `);

    targetRequest = reqRes.recordset[0];
    if (!targetRequest) {
      throw new AppError('Không tìm thấy đơn xin gia nhập đội bóng.', 404);
    }
    if (String(targetRequest.status).toUpperCase() !== 'PENDING') {
      throw new AppError('Đơn xin gia nhập này đã được xử lý trước đó.', 400);
    }

    if (normalizedAction === 'APPROVE') {
      const cntRes = await new sql.Request(tx)
        .input('teamId', sql.Int, cleanTeamId)
        .query('SELECT COUNT(*) AS cnt FROM team_members WHERE team_id = @teamId');
      if (Number(cntRes.recordset[0]?.cnt || 0) >= Number(team.max_members || 20)) {
        throw new AppError(
          `Đội "${team.team_name}" đã đủ số lượng thành viên tối đa (${team.max_members || 20}).`,
          400
        );
      }

      const memberPosition = targetRequest.position ? String(targetRequest.position).slice(0, 50) : null;
      const memberJersey =
        targetRequest.preferred_jersey_number != null ? Number(targetRequest.preferred_jersey_number) : null;

      await new sql.Request(tx)
        .input('teamId', sql.Int, cleanTeamId)
        .input('userId', sql.Int, Number(targetRequest.user_id))
        .input('jersey', sql.Int, memberJersey)
        .input('position', sql.NVarChar(50), memberPosition)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = @teamId AND user_id = @userId)
          INSERT INTO team_members (team_id, user_id, role, jersey_number, position, joined_at)
          VALUES (@teamId, @userId, 'MEMBER', @jersey, @position, GETDATE())
        `);

      // Tự động đóng lời mời đang chờ nếu có
      await new sql.Request(tx)
        .input('teamId', sql.Int, cleanTeamId)
        .input('userId', sql.Int, Number(targetRequest.user_id))
        .query(`
          UPDATE team_invitations
          SET status = 'ACCEPTED', responded_at = GETDATE()
          WHERE team_id = @teamId AND invitee_user_id = @userId AND status = 'PENDING'
        `);
    }

    await new sql.Request(tx)
      .input('requestId', sql.Int, cleanRequestId)
      .input('status', sql.VarChar(20), nextStatus)
      .input('responseNote', sql.NVarChar(500), responseNote)
      .input('respondedBy', sql.Int, Number(actorUser.id))
      .query(`
        UPDATE team_join_requests
        SET status = @status,
            response_note = @responseNote,
            responded_by = @respondedBy,
            responded_at = GETDATE(),
            updated_at = GETDATE()
        WHERE request_id = @requestId
      `);

    await tx.commit();
  } catch (err) {
    try {
      await tx.rollback();
    } catch {}
    throw err;
  }

  await createNotificationSafe(pool, {
    userId: Number(targetRequest.user_id),
    type: 'TEAM',
    link: normalizedAction === 'APPROVE' ? `/teams?teamId=${cleanTeamId}` : '/teams?tab=requests',
    title:
      normalizedAction === 'APPROVE'
        ? `Chúc mừng! Bạn đã được duyệt vào đội "${team.team_name}"`
        : `Đơn xin gia nhập đội "${team.team_name}" chưa được duyệt`,
    content:
      normalizedAction === 'APPROVE'
        ? `Đội trưởng đã xét duyệt CV cá nhân của bạn vào đội "${team.team_name}".${
            responseNote ? ` Lời nhắn từ đội trưởng: ${responseNote}` : ''
          }`
        : `Đội trưởng đội "${team.team_name}" đã từ chối đơn xin gia nhập của bạn.${
            responseNote ? ` Lý do: ${responseNote}` : ''
          }`,
  });

  const updatedRes = await pool
    .request()
    .input('requestId', sql.Int, cleanRequestId)
    .query(`
      SELECT r.*,
             t.team_name, t.sport_id, t.level AS team_level, t.home_area AS team_home_area, t.captain_id,
             s.sport_name,
             cap.full_name AS captain_name,
             u.full_name AS applicant_full_name, u.email AS applicant_email, u.phone AS applicant_phone,
             u.avatar_url AS applicant_avatar, ISNULL(u.reputation_score, 5.0) AS applicant_reputation,
             u.gender AS applicant_gender, u.dob AS applicant_dob, u.date_of_birth AS applicant_date_of_birth,
             u.address AS applicant_address, u.bio AS applicant_bio,
             resp.full_name AS responded_by_name
      FROM team_join_requests r
      JOIN teams t ON r.team_id = t.team_id
      LEFT JOIN sports s ON t.sport_id = s.sport_id
      LEFT JOIN users cap ON t.captain_id = cap.user_id
      JOIN users u ON r.user_id = u.user_id
      LEFT JOIN users resp ON r.responded_by = resp.user_id
      WHERE r.request_id = @requestId
    `);

  return mapJoinRequestRow(updatedRes.recordset[0]);
}

export async function cancelMyTeamJoinRequest(teamId, requestId, actorUser) {
  const cleanTeamId = Number(teamId);
  const cleanRequestId = Number(requestId);
  if (!cleanTeamId || Number.isNaN(cleanTeamId) || !cleanRequestId || Number.isNaN(cleanRequestId)) {
    throw new AppError('Mã đội bóng hoặc mã đơn không hợp lệ.', 400);
  }

  const pool = await getPool();
  await ensureJoinRequestsSchema(pool);

  const res = await pool
    .request()
    .input('requestId', sql.Int, cleanRequestId)
    .input('teamId', sql.Int, cleanTeamId)
    .query('SELECT request_id, team_id, user_id, status FROM team_join_requests WHERE request_id = @requestId AND team_id = @teamId');

  const row = res.recordset[0];
  if (!row) {
    throw new AppError('Không tìm thấy đơn xin gia nhập đội bóng.', 404);
  }
  if (Number(row.user_id) !== Number(actorUser.id)) {
    throw new AppError('Bạn chỉ có thể hủy đơn xin gia nhập của chính mình.', 403);
  }
  if (String(row.status).toUpperCase() !== 'PENDING') {
    throw new AppError('Chỉ có thể hủy đơn đang ở trạng thái chờ duyệt.', 400);
  }

  await pool
    .request()
    .input('requestId', sql.Int, cleanRequestId)
    .query(`
      UPDATE team_join_requests
      SET status = 'CANCELLED', updated_at = GETDATE()
      WHERE request_id = @requestId
    `);

  return {
    requestId: cleanRequestId,
    teamId: cleanTeamId,
    status: 'CANCELLED',
  };
}

export async function searchInvitableUsers(query = '', teamId = null) {
  const pool = await getPool();
  const kw = String(query || '').trim();
  const req = pool.request();
  let whereSql = "ISNULL(u.status, 'ACTIVE') = 'ACTIVE'";

  if (kw) {
    req.input('kw', sql.NVarChar(150), `%${kw}%`);
    whereSql += ' AND (u.full_name LIKE @kw OR u.email LIKE @kw OR ISNULL(u.phone, \'\') LIKE @kw)';
  }
  if (teamId) {
    req.input('teamId', sql.Int, Number(teamId));
    whereSql += ' AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = @teamId AND tm.user_id = u.user_id)';
  }

  const res = await req.query(`
    SELECT TOP 15 u.user_id, u.full_name, u.email, u.phone, u.avatar_url, ISNULL(u.reputation_score, 5.0) AS reputation_score
    FROM users u
    WHERE ${whereSql}
    ORDER BY u.full_name ASC
  `);

  return res.recordset.map((u) => ({
    userId: u.user_id,
    fullName: u.full_name,
    email: u.email,
    phone: u.phone || '',
    avatarUrl: u.avatar_url || null,
    reputationScore: Number(u.reputation_score ?? 5.0),
  }));
}

export async function inviteMemberToTeam(teamId, data = {}, actorUser) {
  const pool = await getPool();
  const team = await assertTeamManager(pool, teamId, actorUser.id, false);

  const countRes = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .query('SELECT COUNT(*) AS cnt FROM team_members WHERE team_id = @teamId');
  if (Number(countRes.recordset[0]?.cnt || 0) >= Number(team.max_members || 20)) {
    throw new AppError(`Đội "${team.team_name}" đã đạt giới hạn thành viên tối đa.`, 400);
  }

  const targetUserId = data.userId ? Number(data.userId) : null;
  const identifier = String(data.identifier || data.email || data.phone || '').trim();
  const message = String(data.message || '').trim() || `Mời bạn gia nhập đội "${team.team_name}" trên SportLink!`;

  let invitee = null;
  if (targetUserId) {
    const r = await pool
      .request()
      .input('uid', sql.Int, targetUserId)
      .query('SELECT user_id, full_name, email, phone FROM users WHERE user_id = @uid');
    invitee = r.recordset[0] || null;
  } else if (identifier) {
    const r = await pool
      .request()
      .input('ident', sql.VarChar(100), identifier)
      .query('SELECT TOP 1 user_id, full_name, email, phone FROM users WHERE LOWER(email) = LOWER(@ident) OR phone = @ident');
    invitee = r.recordset[0] || null;
  }

  if (!invitee) {
    throw new AppError(
      'Không tìm thấy người chơi với Email / SĐT này trên hệ thống SportLink.',
      404
    );
  }

  if (Number(invitee.user_id) === Number(actorUser.id)) {
    throw new AppError('Bạn không thể tự gửi lời mời cho chính mình.', 400);
  }

  const existingMember = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .input('uid', sql.Int, invitee.user_id)
    .query('SELECT member_id FROM team_members WHERE team_id = @teamId AND user_id = @uid');
  if (existingMember.recordset.length > 0) {
    throw new AppError(`${invitee.full_name} đã là thành viên của đội "${team.team_name}".`, 409);
  }

  const existingInv = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .input('uid', sql.Int, invitee.user_id)
    .query("SELECT invitation_id FROM team_invitations WHERE team_id = @teamId AND invitee_user_id = @uid AND status = 'PENDING'");
  if (existingInv.recordset.length > 0) {
    throw new AppError(`Bạn đã gửi lời mời cho ${invitee.full_name} và đang chờ phản hồi.`, 409);
  }

  const ins = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .input('inviterId', sql.Int, Number(actorUser.id))
    .input('inviteeUserId', sql.Int, invitee.user_id)
    .input('inviteeEmail', sql.VarChar(100), invitee.email || null)
    .input('inviteePhone', sql.VarChar(20), invitee.phone || null)
    .input('message', sql.NVarChar(300), message)
    .query(`
      INSERT INTO team_invitations (
        team_id, inviter_id, invitee_user_id, invitee_email, invitee_phone, message, status, created_at
      )
      OUTPUT INSERTED.*
      VALUES (
        @teamId, @inviterId, @inviteeUserId, @inviteeEmail, @inviteePhone, @message, 'PENDING', GETDATE()
      )
    `);

  await createNotificationSafe(pool, {
    userId: invitee.user_id,
    type: 'TEAM',
    link: '/teams?tab=invitations',
    title: `Lời mời gia nhập đội "${team.team_name}"`,
    content: `${actorUser.fullName || 'Đội trưởng'} đã mời bạn gia nhập đội "${team.team_name}". Lời nhắn: ${message}`,
  });

  return {
    invitationId: ins.recordset[0].invitation_id,
    teamId: Number(teamId),
    teamName: team.team_name,
    inviteeUserId: invitee.user_id,
    inviteeName: invitee.full_name,
    inviteeEmail: invitee.email,
    status: 'PENDING',
    message,
  };
}

export async function getMyTeamInvitations(actorUser) {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('userId', sql.Int, Number(actorUser.id))
    .query(`
      SELECT inv.invitation_id, inv.team_id, inv.inviter_id, inv.message, inv.status, inv.created_at,
             t.team_name, t.level, t.points, s.sport_name,
             u.full_name AS inviter_name
      FROM team_invitations inv
      JOIN teams t ON inv.team_id = t.team_id
      LEFT JOIN sports s ON t.sport_id = s.sport_id
      LEFT JOIN users u ON inv.inviter_id = u.user_id
      WHERE inv.invitee_user_id = @userId AND inv.status = 'PENDING'
      ORDER BY inv.created_at DESC
    `);

  return res.recordset.map((r) => ({
    invitationId: r.invitation_id,
    teamId: r.team_id,
    teamName: r.team_name,
    sportName: r.sport_name || 'Thể thao',
    level: r.level || 'Phong trào',
    points: Number(r.points || 1000),
    inviterName: r.inviter_name || 'Đội trưởng',
    message: r.message || '',
    status: r.status,
    createdAt: r.created_at,
  }));
}

export async function respondToTeamInvitation(invitationId, action, actorUser) {
  const cleanAction = String(action || '').toUpperCase();
  if (!['ACCEPT', 'REJECT'].includes(cleanAction)) {
    throw new AppError('Hành động không hợp lệ (chỉ chấp nhận ACCEPT hoặc REJECT).', 400);
  }

  const pool = await getPool();
  const invRes = await pool
    .request()
    .input('id', sql.Int, Number(invitationId))
    .query(`
      SELECT inv.*, t.team_name, t.captain_id, ISNULL(t.max_members, 20) AS max_members
      FROM team_invitations inv
      JOIN teams t ON inv.team_id = t.team_id
      WHERE inv.invitation_id = @id
    `);

  const inv = invRes.recordset[0];
  if (!inv) {
    throw new AppError('Không tìm thấy lời mời gia nhập đội.', 404);
  }
  if (Number(inv.invitee_user_id) !== Number(actorUser.id)) {
    throw new AppError('Bạn không có quyền phản hồi lời mời này.', 403);
  }
  if (inv.status !== 'PENDING') {
    throw new AppError('Lời mời này đã được xử lý trước đó.', 400);
  }

  const nextStatus = cleanAction === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';

  if (cleanAction === 'ACCEPT') {
    const cntRes = await pool
      .request()
      .input('teamId', sql.Int, inv.team_id)
      .query('SELECT COUNT(*) AS cnt FROM team_members WHERE team_id = @teamId');
    if (Number(cntRes.recordset[0]?.cnt || 0) >= Number(inv.max_members)) {
      throw new AppError(`Đội "${inv.team_name}" đã đủ số lượng thành viên tối đa.`, 400);
    }

    await pool
      .request()
      .input('teamId', sql.Int, inv.team_id)
      .input('userId', sql.Int, Number(actorUser.id))
      .query(`
        IF NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = @teamId AND user_id = @userId)
        INSERT INTO team_members (team_id, user_id, role, joined_at)
        VALUES (@teamId, @userId, 'MEMBER', GETDATE())
      `);
  }

  await pool
    .request()
    .input('id', sql.Int, Number(invitationId))
    .input('status', sql.VarChar(20), nextStatus)
    .query(`
      UPDATE team_invitations
      SET status = @status, responded_at = GETDATE()
      WHERE invitation_id = @id
    `);

  await createNotificationSafe(pool, {
    userId: inv.inviter_id || inv.captain_id,
    type: 'TEAM',
    link: `/teams?teamId=${inv.team_id}`,
    title:
      cleanAction === 'ACCEPT'
        ? `${actorUser.fullName || 'Người chơi'} đã gia nhập đội ${inv.team_name}`
        : `${actorUser.fullName || 'Người chơi'} đã từ chối lời mời vào đội ${inv.team_name}`,
    content:
      cleanAction === 'ACCEPT'
        ? `${actorUser.fullName || 'Thành viên mới'} đã chấp nhận lời mời và chính thức trở thành thành viên của "${inv.team_name}".`
        : `${actorUser.fullName || 'Người chơi'} đã từ chối lời mời gia nhập đội "${inv.team_name}".`,
  });

  return {
    invitationId: Number(invitationId),
    teamId: inv.team_id,
    teamName: inv.team_name,
    status: nextStatus,
  };
}

export async function updateMemberRole(teamId, targetUserId, newRole, actorUser) {
  const cleanRole = String(newRole || '').toUpperCase();
  if (!['CAPTAIN', 'VICE_CAPTAIN', 'MEMBER'].includes(cleanRole)) {
    throw new AppError('Vai trò thành viên không hợp lệ (CAPTAIN, VICE_CAPTAIN, MEMBER).', 400);
  }

  const pool = await getPool();
  await assertTeamManager(pool, teamId, actorUser.id, true);

  const memberCheck = await pool
    .request()
    .input('teamId', sql.Int, Number(teamId))
    .input('uid', sql.Int, Number(targetUserId))
    .query('SELECT member_id, role FROM team_members WHERE team_id = @teamId AND user_id = @uid');
  if (memberCheck.recordset.length === 0) {
    throw new AppError('Người dùng này không phải là thành viên của đội.', 404);
  }

  if (cleanRole === 'CAPTAIN') {
    // Chuyển giao quyền Đội trưởng
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx)
        .input('teamId', sql.Int, Number(teamId))
        .input('oldCapId', sql.Int, Number(actorUser.id))
        .input('newCapId', sql.Int, Number(targetUserId))
        .query(`
          UPDATE team_members SET role = 'VICE_CAPTAIN' WHERE team_id = @teamId AND user_id = @oldCapId;
          UPDATE team_members SET role = 'CAPTAIN' WHERE team_id = @teamId AND user_id = @newCapId;
          UPDATE teams SET captain_id = @newCapId, updated_at = GETDATE() WHERE team_id = @teamId;
        `);
      await tx.commit();
    } catch (err) {
      try { await tx.rollback(); } catch {}
      throw err;
    }
  } else {
    if (Number(targetUserId) === Number(actorUser.id)) {
      throw new AppError('Đội trưởng không thể tự hạ quyền của mình trước khi chuyển giao cho thành viên khác.', 400);
    }
    await pool
      .request()
      .input('teamId', sql.Int, Number(teamId))
      .input('uid', sql.Int, Number(targetUserId))
      .input('role', sql.VarChar(20), cleanRole)
      .query('UPDATE team_members SET role = @role WHERE team_id = @teamId AND user_id = @uid');
  }

  return getTeamDetail(teamId, actorUser);
}

export async function removeOrLeaveTeamMember(teamId, targetUserId, actorUser) {
  const pool = await getPool();
  const cleanTeamId = Number(teamId);
  const cleanTargetId = Number(targetUserId);
  const isSelf = cleanTargetId === Number(actorUser.id);

  const teamRes = await pool
    .request()
    .input('teamId', sql.Int, cleanTeamId)
    .query('SELECT team_id, team_name, captain_id FROM teams WHERE team_id = @teamId');
  const team = teamRes.recordset[0];
  if (!team) {
    throw new AppError('Không tìm thấy đội bóng.', 404);
  }

  if (Number(team.captain_id) === cleanTargetId) {
    throw new AppError('Đội trưởng không thể rời đội khi chưa chuyển giao quyền đội trưởng cho thành viên khác.', 400);
  }

  if (!isSelf) {
    await assertTeamManager(pool, cleanTeamId, actorUser.id, false);
  }

  await pool
    .request()
    .input('teamId', sql.Int, cleanTeamId)
    .input('uid', sql.Int, cleanTargetId)
    .query('DELETE FROM team_members WHERE team_id = @teamId AND user_id = @uid');

  return { removedUserId: cleanTargetId, teamId: cleanTeamId };
}

// ============================================================================
// S4-11: HỆ THỐNG THÁCH ĐẤU GIỮA CÁC ĐỘI
// ============================================================================

export async function listChallenges(filters = {}, currentUser = null) {
  const pool = await getPool();
  const req = pool.request();
  const conditions = ['1=1'];

  const myTeamIds = [];
  if (currentUser?.id) {
    const myRes = await pool
      .request()
      .input('uid', sql.Int, Number(currentUser.id))
      .query(`
        SELECT DISTINCT team_id FROM (
          SELECT team_id FROM teams WHERE captain_id = @uid
          UNION
          SELECT team_id FROM team_members WHERE user_id = @uid
        ) x
      `);
    myRes.recordset.forEach((r) => myTeamIds.push(Number(r.team_id)));
  }

  if (filters.status && filters.status !== 'ALL') {
    req.input('status', sql.VarChar(30), String(filters.status).toUpperCase());
    conditions.push('ch.status = @status');
  }
  if (filters.sportId && filters.sportId !== 'ALL') {
    req.input('sportId', sql.Int, Number(filters.sportId));
    conditions.push('ch.sport_id = @sportId');
  }

  const scope = String(filters.scope || 'all').toLowerCase();
  if (scope === 'my_teams' || scope === 'incoming' || scope === 'outgoing') {
    if (myTeamIds.length === 0) return [];
    const idList = myTeamIds.join(',');
    if (scope === 'incoming') {
      conditions.push(`ch.opponent_team_id IN (${idList})`);
    } else if (scope === 'outgoing') {
      conditions.push(`ch.challenger_team_id IN (${idList})`);
    } else {
      conditions.push(`(ch.challenger_team_id IN (${idList}) OR ch.opponent_team_id IN (${idList}))`);
    }
  }

  const res = await req.query(`
    SELECT
      ch.*,
      s.sport_name,
      c.court_name,
      ta.team_name AS challenger_name, ta.points AS challenger_points, ta.captain_id AS challenger_captain_id,
      tb.team_name AS opponent_name, tb.points AS opponent_points, tb.captain_id AS opponent_captain_id,
      r.result_id, r.team_a_score, r.team_b_score, r.status AS result_status,
      r.submitted_by_team_id, r.confirmed_by_team_id, r.dispute_reason,
      r.counter_team_a_score, r.counter_team_b_score,
      r.team_a_points_delta, r.team_b_points_delta,
      r.challenge_bonus_a, r.challenge_bonus_b
    FROM team_challenges ch
    JOIN teams ta ON ch.challenger_team_id = ta.team_id
    JOIN teams tb ON ch.opponent_team_id = tb.team_id
    LEFT JOIN sports s ON ch.sport_id = s.sport_id
    LEFT JOIN courts c ON ch.court_id = c.court_id
    LEFT JOIN team_match_results r ON r.challenge_id = ch.challenge_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY ch.created_at DESC
  `);

  const viewerId = currentUser?.id ? Number(currentUser.id) : 0;

  return res.recordset.map((row) => ({
    challengeId: row.challenge_id,
    challengerTeamId: row.challenger_team_id,
    challengerName: row.challenger_name,
    challengerPoints: Number(row.challenger_points || 1000),
    opponentTeamId: row.opponent_team_id,
    opponentName: row.opponent_name,
    opponentPoints: Number(row.opponent_points || 1000),
    sportId: row.sport_id,
    sportName: row.sport_name || 'Thể thao',
    courtId: row.court_id,
    courtName: row.court_name || null,
    scheduledDate: formatDateShort(row.scheduled_date),
    startTime: formatTimeShort(row.start_time),
    endTime: formatTimeShort(row.end_time),
    locationNote: row.location_note || '',
    message: row.message || '',
    stakePoints: Number(row.stake_points || 25),
    challengeType: row.challenge_type || 'CHALLENGE',
    status: row.status,
    canRespondAsOpponent:
      row.status === 'PENDING' &&
      (Number(row.opponent_captain_id) === viewerId || myTeamIds.includes(Number(row.opponent_team_id))),
    canCancelAsChallenger:
      row.status === 'PENDING' &&
      (Number(row.challenger_captain_id) === viewerId || myTeamIds.includes(Number(row.challenger_team_id))),
    result: row.result_id
      ? {
          resultId: row.result_id,
          teamAScore: row.team_a_score,
          teamBScore: row.team_b_score,
          status: row.result_status,
          submittedByTeamId: row.submitted_by_team_id,
          confirmedByTeamId: row.confirmed_by_team_id,
          disputeReason: row.dispute_reason,
          counterTeamAScore: row.counter_team_a_score,
          counterTeamBScore: row.counter_team_b_score,
          teamAPointsDelta: row.team_a_points_delta,
          teamBPointsDelta: row.team_b_points_delta,
          challengeBonusA: Number(row.challenge_bonus_a || 0),
          challengeBonusB: Number(row.challenge_bonus_b || 0),
        }
      : null,
    createdAt: row.created_at,
  }));
}

export async function createChallenge(data = {}, actorUser) {
  const challengerTeamId = Number(data.challengerTeamId);
  const opponentTeamId = Number(data.opponentTeamId);
  const scheduledDate = String(data.scheduledDate || '').slice(0, 10);
  const startTime = formatTimeShort(data.startTime || '18:00');
  const endTime = formatTimeShort(data.endTime || '19:30');
  const stakePoints = Math.max(
    RANKING_FORMULA_CONFIG.challengeBonus.minStakePoints,
    Math.min(
      RANKING_FORMULA_CONFIG.challengeBonus.maxStakePoints,
      Math.round(Number(data.stakePoints || RANKING_FORMULA_CONFIG.challengeBonus.defaultStakePoints))
    )
  );
  const courtId = data.courtId ? Number(data.courtId) : null;
  const locationNote = String(data.locationNote || '').trim();
  const message = String(data.message || '').trim();

  if (!challengerTeamId || !opponentTeamId) {
    throw new AppError('Vui lòng chọn đầy đủ đội gửi thách đấu và đội đối thủ.', 400);
  }
  if (challengerTeamId === opponentTeamId) {
    throw new AppError('Không thể tự gửi lời thách đấu cho chính đội của mình.', 400);
  }
  if (!scheduledDate) {
    throw new AppError('Vui lòng chọn ngày thi đấu dự kiến.', 400);
  }

  const pool = await getPool();
  const challenger = await assertTeamManager(pool, challengerTeamId, actorUser.id, false);

  const oppRes = await pool
    .request()
    .input('oppId', sql.Int, opponentTeamId)
    .query("SELECT team_id, team_name, sport_id, captain_id, points FROM teams WHERE team_id = @oppId AND ISNULL(status, 'ACTIVE') = 'ACTIVE'");
  const opponent = oppRes.recordset[0];
  if (!opponent) {
    throw new AppError('Không tìm thấy đội đối thủ.', 404);
  }

  if (Number(challenger.sport_id) !== Number(opponent.sport_id)) {
    throw new AppError('Hai đội bóng phải thi đấu cùng một môn thể thao mới có thể thách đấu.', 400);
  }

  const ins = await pool
    .request()
    .input('challengerId', sql.Int, challengerTeamId)
    .input('opponentId', sql.Int, opponentTeamId)
    .input('sportId', sql.Int, Number(challenger.sport_id))
    .input('courtId', sql.Int, courtId)
    .input('scheduledDate', sql.Date, scheduledDate)
    .input('startTime', sql.VarChar(8), `${startTime}:00`)
    .input('endTime', sql.VarChar(8), `${endTime}:00`)
    .input('locationNote', sql.NVarChar(255), locationNote || null)
    .input('message', sql.NVarChar(500), message || null)
    .input('stakePoints', sql.Int, stakePoints)
    .input('createdBy', sql.Int, Number(actorUser.id))
    .query(`
      INSERT INTO team_challenges (
        challenger_team_id, opponent_team_id, sport_id, court_id,
        scheduled_date, start_time, end_time, location_note, message,
        stake_points, challenge_type, status, created_by, created_at, updated_at
      )
      OUTPUT INSERTED.*
      VALUES (
        @challengerId, @opponentId, @sportId, @courtId,
        @scheduledDate, CAST(@startTime AS TIME), CAST(@endTime AS TIME), @locationNote, @message,
        @stakePoints, 'CHALLENGE', 'PENDING', @createdBy, GETDATE(), GETDATE()
      )
    `);

  const created = ins.recordset[0];

  await createNotificationSafe(pool, {
    userId: opponent.captain_id,
    type: 'CHALLENGE',
    link: '/rankings?tab=challenges',
    title: `Lời thách đấu mới từ đội ${challenger.team_name} (+${stakePoints} điểm)`,
    content: `Đội "${challenger.team_name}" thách đấu đội "${opponent.team_name}" vào ${startTime}-${endTime} ngày ${scheduledDate} (Điểm thưởng thách đấu: ${stakePoints}).${message ? ` Lời nhắn: ${message}` : ''}`,
  });

  return {
    challengeId: created.challenge_id,
    challengerTeamId,
    challengerName: challenger.team_name,
    opponentTeamId,
    opponentName: opponent.team_name,
    sportId: Number(challenger.sport_id),
    scheduledDate,
    startTime,
    endTime,
    stakePoints,
    status: created.status,
  };
}

export async function respondChallenge(challengeId, action, actorUser) {
  const cleanId = Number(challengeId);
  const cleanAction = String(action || '').toUpperCase();
  if (!['ACCEPT', 'REJECT', 'CANCEL'].includes(cleanAction)) {
    throw new AppError('Hành động phản hồi thách đấu không hợp lệ (ACCEPT, REJECT, CANCEL).', 400);
  }

  const pool = await getPool();
  const chRes = await pool
    .request()
    .input('id', sql.Int, cleanId)
    .query(`
      SELECT ch.*, ta.team_name AS challenger_name, ta.captain_id AS challenger_captain_id,
             tb.team_name AS opponent_name, tb.captain_id AS opponent_captain_id
      FROM team_challenges ch
      JOIN teams ta ON ch.challenger_team_id = ta.team_id
      JOIN teams tb ON ch.opponent_team_id = tb.team_id
      WHERE ch.challenge_id = @id
    `);

  const ch = chRes.recordset[0];
  if (!ch) {
    throw new AppError('Không tìm thấy lời thách đấu.', 404);
  }
  if (ch.status !== 'PENDING') {
    throw new AppError(`Lời thách đấu hiện ở trạng thái "${ch.status}", không thể thay đổi.`, 400);
  }

  if (cleanAction === 'CANCEL') {
    await assertTeamManager(pool, ch.challenger_team_id, actorUser.id, false);
  } else {
    await assertTeamManager(pool, ch.opponent_team_id, actorUser.id, false);
  }

  const nextStatus =
    cleanAction === 'ACCEPT' ? 'ACCEPTED' : cleanAction === 'REJECT' ? 'REJECTED' : 'CANCELLED';

  await pool
    .request()
    .input('id', sql.Int, cleanId)
    .input('status', sql.VarChar(30), nextStatus)
    .input('respondedBy', sql.Int, Number(actorUser.id))
    .query(`
      UPDATE team_challenges
      SET status = @status,
          responded_by = @respondedBy,
          responded_at = GETDATE(),
          updated_at = GETDATE()
      WHERE challenge_id = @id
    `);

  if (cleanAction === 'ACCEPT') {
    const memberIdsA = await getTeamMemberUserIds(pool, ch.challenger_team_id);
    await createNotificationsForUsers(pool, memberIdsA, {
      type: 'CHALLENGE',
      link: '/rankings?tab=challenges',
      title: `Đội ${ch.opponent_name} đã chấp nhận thách đấu!`,
      content: `Trận thách đấu giữa ${ch.challenger_name} vs ${ch.opponent_name} (+${ch.stake_points} điểm) đã được xác nhận. Sau trận hãy vào nhập tỷ số để tính điểm xếp hạng!`,
    });
  } else if (cleanAction === 'REJECT') {
    await createNotificationSafe(pool, {
      userId: ch.challenger_captain_id,
      type: 'CHALLENGE',
      link: '/rankings?tab=challenges',
      title: `Đội ${ch.opponent_name} đã từ chối lời thách đấu`,
      content: `Lời thách đấu tới đội "${ch.opponent_name}" đã bị từ chối.`,
    });
  }

  return {
    challengeId: cleanId,
    status: nextStatus,
    challengerName: ch.challenger_name,
    opponentName: ch.opponent_name,
  };
}

// ============================================================================
// S4-09 & S4-10: NHẬP & XÁC NHẬN TỶ SỐ 2 CHIỀU -> TÍNH ĐIỂM ELO & THÁCH ĐẤU (TC05)
// ============================================================================

export async function listMatchResults(filters = {}, currentUser = null) {
  const pool = await getPool();
  const req = pool.request();
  const conditions = ['1=1'];

  const myManagedTeamIds = [];
  if (currentUser?.id) {
    const mRes = await pool
      .request()
      .input('uid', sql.Int, Number(currentUser.id))
      .query(`
        SELECT DISTINCT team_id FROM (
          SELECT team_id FROM teams WHERE captain_id = @uid
          UNION
          SELECT team_id FROM team_members WHERE user_id = @uid AND role IN ('CAPTAIN', 'VICE_CAPTAIN')
        ) x
      `);
    mRes.recordset.forEach((r) => myManagedTeamIds.push(Number(r.team_id)));
  }

  if (filters.status && filters.status !== 'ALL') {
    req.input('status', sql.VarChar(30), String(filters.status).toUpperCase());
    conditions.push('r.status = @status');
  }
  if (filters.teamId) {
    req.input('teamId', sql.Int, Number(filters.teamId));
    conditions.push('(r.team_a_id = @teamId OR r.team_b_id = @teamId)');
  }
  if (filters.sportId && filters.sportId !== 'ALL') {
    req.input('sportId', sql.Int, Number(filters.sportId));
    conditions.push('r.sport_id = @sportId');
  }

  const res = await req.query(`
    SELECT
      r.*,
      s.sport_name,
      ta.team_name AS team_a_name, ta.points AS team_a_current_points,
      tb.team_name AS team_b_name, tb.points AS team_b_current_points,
      subu.full_name AS submitted_by_name,
      confu.full_name AS confirmed_by_name
    FROM team_match_results r
    JOIN teams ta ON r.team_a_id = ta.team_id
    JOIN teams tb ON r.team_b_id = tb.team_id
    LEFT JOIN sports s ON r.sport_id = s.sport_id
    LEFT JOIN users subu ON r.submitted_by_user_id = subu.user_id
    LEFT JOIN users confu ON r.confirmed_by_user_id = confu.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY r.updated_at DESC, r.result_id DESC
  `);

  return res.recordset.map((r) => {
    const isTeamAManager = myManagedTeamIds.includes(Number(r.team_a_id));
    const isTeamBManager = myManagedTeamIds.includes(Number(r.team_b_id));
    const submittedByTeamId = Number(r.submitted_by_team_id || 0);
    const canConfirmAsOpponent =
      r.status === 'AWAITING_CONFIRMATION' &&
      ((isTeamAManager && submittedByTeamId !== Number(r.team_a_id)) ||
        (isTeamBManager && submittedByTeamId !== Number(r.team_b_id)));
    const canResolveDispute =
      r.status === 'DISPUTED' && (isTeamAManager || isTeamBManager);

    return {
      resultId: r.result_id,
      challengeId: r.challenge_id,
      matchId: r.match_id,
      sportId: r.sport_id,
      sportName: r.sport_name || 'Thể thao',
      matchType: r.match_type || 'RANKED',
      stakePoints: Number(r.stake_points || 0),
      teamAId: r.team_a_id,
      teamAName: r.team_a_name,
      teamBId: r.team_b_id,
      teamBName: r.team_b_name,
      teamAScore: r.team_a_score,
      teamBScore: r.team_b_score,
      submittedByTeamId: r.submitted_by_team_id,
      submittedByName: r.submitted_by_name || null,
      submittedAt: r.submitted_at,
      confirmedByTeamId: r.confirmed_by_team_id,
      confirmedByName: r.confirmed_by_name || null,
      confirmedAt: r.confirmed_at,
      disputeReason: r.dispute_reason || null,
      counterTeamAScore: r.counter_team_a_score,
      counterTeamBScore: r.counter_team_b_score,
      status: r.status,
      teamAPointsBefore: r.team_a_points_before,
      teamBPointsBefore: r.team_b_points_before,
      teamAPointsDelta: r.team_a_points_delta,
      teamBPointsDelta: r.team_b_points_delta,
      teamAPointsAfter: r.team_a_points_after,
      teamBPointsAfter: r.team_b_points_after,
      challengeBonusA: Number(r.challenge_bonus_a || 0),
      challengeBonusB: Number(r.challenge_bonus_b || 0),
      winnerTeamId: r.winner_team_id,
      note: r.note || '',
      matchDate: r.match_date,
      canConfirmAsOpponent,
      canResolveDispute,
      createdAt: r.created_at,
    };
  });
}

/**
 * [S4-09] Một đội nhập tỷ số trận đấu (từ Thách đấu đã ACCEPTED hoặc trận giao hữu/xếp hạng giữa 2 đội).
 * Trạng thái sẽ chuyển sang AWAITING_CONFIRMATION chờ đội đối thủ xác nhận.
 */
export async function submitTeamScore(data = {}, actorUser) {
  const scoreA = Number(data.teamAScore);
  const scoreB = Number(data.teamBScore);
  if (
    data.teamAScore === undefined ||
    data.teamBScore === undefined ||
    Number.isNaN(scoreA) ||
    Number.isNaN(scoreB) ||
    scoreA < 0 ||
    scoreB < 0 ||
    !Number.isInteger(scoreA) ||
    !Number.isInteger(scoreB)
  ) {
    throw new AppError('Tỷ số của hai đội phải là số nguyên không âm (>= 0).', 400);
  }

  const pool = await getPool();
  let teamAId = data.teamAId ? Number(data.teamAId) : null;
  let teamBId = data.teamBId ? Number(data.teamBId) : null;
  let sportId = data.sportId ? Number(data.sportId) : null;
  let matchType = String(data.matchType || 'RANKED').toUpperCase();
  let stakePoints = Number(data.stakePoints || 0);
  const challengeId = data.challengeId ? Number(data.challengeId) : null;
  const note = String(data.note || '').trim();

  if (challengeId) {
    const chRes = await pool
      .request()
      .input('chId', sql.Int, challengeId)
      .query('SELECT * FROM team_challenges WHERE challenge_id = @chId');
    const ch = chRes.recordset[0];
    if (!ch) {
      throw new AppError('Không tìm thấy trận thách đấu.', 404);
    }
    if (!['ACCEPTED', 'DISPUTED', 'SCORE_SUBMITTED'].includes(ch.status)) {
      throw new AppError(
        `Chỉ có thể nhập tỷ số cho trận thách đấu đã được chấp nhận (trạng thái hiện tại: ${ch.status}).`,
        400
      );
    }
    teamAId = Number(ch.challenger_team_id);
    teamBId = Number(ch.opponent_team_id);
    sportId = Number(ch.sport_id);
    matchType = 'CHALLENGE';
    stakePoints = Number(ch.stake_points || 25);
  }

  if (!teamAId || !teamBId) {
    throw new AppError('Vui lòng chọn đầy đủ Đội A và Đội B.', 400);
  }
  if (teamAId === teamBId) {
    throw new AppError('Đội A và Đội B không được trùng nhau.', 400);
  }

  // Xác định người nhập thuộc quản lý của Đội A hay Đội B
  let submittingTeamId = null;
  const roleCheck = await pool
    .request()
    .input('teamAId', sql.Int, teamAId)
    .input('teamBId', sql.Int, teamBId)
    .input('uid', sql.Int, Number(actorUser.id))
    .query(`
      SELECT t.team_id, t.team_name, t.sport_id, t.captain_id, tm.role AS member_role
      FROM teams t
      LEFT JOIN team_members tm ON tm.team_id = t.team_id AND tm.user_id = @uid
      WHERE t.team_id IN (@teamAId, @teamBId)
    `);

  const teamA = roleCheck.recordset.find((t) => Number(t.team_id) === teamAId);
  const teamB = roleCheck.recordset.find((t) => Number(t.team_id) === teamBId);
  if (!teamA || !teamB) {
    throw new AppError('Một trong hai đội bóng không tồn tại.', 404);
  }
  if (Number(teamA.sport_id) !== Number(teamB.sport_id)) {
    throw new AppError('Hai đội phải thuộc cùng một môn thể thao.', 400);
  }
  sportId = Number(teamA.sport_id);

  const managesA =
    Number(teamA.captain_id) === Number(actorUser.id) ||
    ['CAPTAIN', 'VICE_CAPTAIN'].includes(teamA.member_role);
  const managesB =
    Number(teamB.captain_id) === Number(actorUser.id) ||
    ['CAPTAIN', 'VICE_CAPTAIN'].includes(teamB.member_role);

  if (!managesA && !managesB) {
    throw new AppError('Chỉ Đội trưởng hoặc Đội phó của một trong hai đội mới được phép nhập tỷ số.', 403);
  }
  submittingTeamId = managesA ? teamAId : teamBId;
  const opponentTeam = submittingTeamId === teamAId ? teamB : teamA;
  const submittingTeam = submittingTeamId === teamAId ? teamA : teamB;

  if (!['FRIENDLY', 'RANKED', 'CHALLENGE'].includes(matchType)) {
    matchType = 'RANKED';
  }

  let resultId = null;
  if (challengeId) {
    const existing = await pool
      .request()
      .input('chId', sql.Int, challengeId)
      .query('SELECT result_id, status FROM team_match_results WHERE challenge_id = @chId');
    if (existing.recordset[0]) {
      if (existing.recordset[0].status === 'CONFIRMED') {
        throw new AppError('Tỷ số trận thách đấu này đã được hai đội xác nhận, không thể chỉnh sửa.', 400);
      }
      resultId = existing.recordset[0].result_id;
      await pool
        .request()
        .input('resultId', sql.Int, resultId)
        .input('scoreA', sql.Int, scoreA)
        .input('scoreB', sql.Int, scoreB)
        .input('subTeamId', sql.Int, submittingTeamId)
        .input('subUserId', sql.Int, Number(actorUser.id))
        .input('note', sql.NVarChar(500), note || null)
        .query(`
          UPDATE team_match_results
          SET team_a_score = @scoreA,
              team_b_score = @scoreB,
              submitted_by_team_id = @subTeamId,
              submitted_by_user_id = @subUserId,
              submitted_at = GETDATE(),
              dispute_reason = NULL,
              counter_team_a_score = NULL,
              counter_team_b_score = NULL,
              status = 'AWAITING_CONFIRMATION',
              note = COALESCE(@note, note),
              updated_at = GETDATE()
          WHERE result_id = @resultId
        `);
    }
  }

  if (!resultId) {
    const ins = await pool
      .request()
      .input('challengeId', sql.Int, challengeId)
      .input('sportId', sql.Int, sportId)
      .input('teamAId', sql.Int, teamAId)
      .input('teamBId', sql.Int, teamBId)
      .input('matchType', sql.VarChar(20), matchType)
      .input('stakePoints', sql.Int, matchType === 'CHALLENGE' ? stakePoints || 25 : 0)
      .input('scoreA', sql.Int, scoreA)
      .input('scoreB', sql.Int, scoreB)
      .input('subTeamId', sql.Int, submittingTeamId)
      .input('subUserId', sql.Int, Number(actorUser.id))
      .input('note', sql.NVarChar(500), note || null)
      .query(`
        INSERT INTO team_match_results (
          challenge_id, sport_id, team_a_id, team_b_id, match_type, stake_points,
          team_a_score, team_b_score, submitted_by_team_id, submitted_by_user_id,
          submitted_at, status, note, match_date, created_at, updated_at
        )
        OUTPUT INSERTED.result_id
        VALUES (
          @challengeId, @sportId, @teamAId, @teamBId, @matchType, @stakePoints,
          @scoreA, @scoreB, @subTeamId, @subUserId,
          GETDATE(), 'AWAITING_CONFIRMATION', @note, GETDATE(), GETDATE(), GETDATE()
        )
      `);
    resultId = ins.recordset[0].result_id;
  }

  if (challengeId) {
    await pool
      .request()
      .input('chId', sql.Int, challengeId)
      .query("UPDATE team_challenges SET status = 'SCORE_SUBMITTED', updated_at = GETDATE() WHERE challenge_id = @chId");
  }

  await createNotificationSafe(pool, {
    userId: opponentTeam.captain_id,
    type: 'SCORE',
    link: '/rankings?tab=scores',
    title: `Xác nhận tỷ số trận ${teamA.team_name} ${scoreA} - ${scoreB} ${teamB.team_name}`,
    content: `Đội "${submittingTeam.team_name}" vừa nhập tỷ số ${scoreA} - ${scoreB}. Vui lòng vào xác nhận để hệ thống tự động cập nhật điểm xếp hạng ELO!`,
  });

  const all = await listMatchResults({}, actorUser);
  return all.find((r) => r.resultId === resultId);
}

/**
 * [S4-09 & S4-10 TC05] Đội đối thủ xác nhận (CONFIRM) hoặc khiếu nại (DISPUTE) tỷ số.
 * - Chặn nghiêm ngặt hành vi đội đã nhập tỷ số tự xác nhận (HTTP 403).
 * - Khi CONFIRM: Thực thi trong 1 SQL Transaction nguyên tử:
 *   tính điểm ELO + điểm thách đấu -> cập nhật bảng teams -> ghi team_ranking_history -> chốt challenge.
 */
export async function confirmOrDisputeTeamScore(resultId, data = {}, actorUser) {
  const cleanId = Number(resultId);
  const action = String(data.action || 'CONFIRM').toUpperCase();
  if (!['CONFIRM', 'DISPUTE', 'CONFIRM_COUNTER'].includes(action)) {
    throw new AppError('Hành động không hợp lệ (CONFIRM, DISPUTE, CONFIRM_COUNTER).', 400);
  }

  const pool = await getPool();
  const resQ = await pool
    .request()
    .input('id', sql.Int, cleanId)
    .query('SELECT * FROM team_match_results WHERE result_id = @id');
  const record = resQ.recordset[0];
  if (!record) {
    throw new AppError('Không tìm thấy bản ghi tỷ số trận đấu.', 404);
  }

  if (record.status === 'CONFIRMED') {
    throw new AppError('Tỷ số trận đấu này đã được xác nhận và cộng điểm xếp hạng trước đó.', 400);
  }

  // Kiểm tra người dùng quản lý đội nào trong 2 đội
  const teamsRes = await pool
    .request()
    .input('teamAId', sql.Int, record.team_a_id)
    .input('teamBId', sql.Int, record.team_b_id)
    .input('uid', sql.Int, Number(actorUser.id))
    .query(`
      SELECT t.team_id, t.team_name, t.captain_id, ISNULL(t.points, 1000) AS points,
             ISNULL(t.challenge_points, 0) AS challenge_points,
             ISNULL(t.win_streak, 0) AS win_streak,
             tm.role AS member_role
      FROM teams t
      LEFT JOIN team_members tm ON tm.team_id = t.team_id AND tm.user_id = @uid
      WHERE t.team_id IN (@teamAId, @teamBId)
    `);

  const teamA = teamsRes.recordset.find((t) => Number(t.team_id) === Number(record.team_a_id));
  const teamB = teamsRes.recordset.find((t) => Number(t.team_id) === Number(record.team_b_id));
  if (!teamA || !teamB) {
    throw new AppError('Không tìm thấy thông tin hai đội bóng.', 404);
  }

  const managesA =
    Number(teamA.captain_id) === Number(actorUser.id) ||
    ['CAPTAIN', 'VICE_CAPTAIN'].includes(teamA.member_role);
  const managesB =
    Number(teamB.captain_id) === Number(actorUser.id) ||
    ['CAPTAIN', 'VICE_CAPTAIN'].includes(teamB.member_role);

  if (!managesA && !managesB) {
    throw new AppError('Chỉ Đội trưởng hoặc Đội phó của một trong hai đội mới có quyền xác nhận tỷ số.', 403);
  }

  const actorTeamId =
    managesA && Number(record.submitted_by_team_id) !== Number(teamA.team_id)
      ? Number(teamA.team_id)
      : managesB && Number(record.submitted_by_team_id) !== Number(teamB.team_id)
        ? Number(teamB.team_id)
        : managesA
          ? Number(teamA.team_id)
          : Number(teamB.team_id);

  // CHỐNG GIAN LẬN: Đội vừa nhập tỷ số không được phép tự xác nhận
  if (action !== 'CONFIRM_COUNTER' && actorTeamId === Number(record.submitted_by_team_id)) {
    throw new AppError(
      'Đội vừa nhập tỷ số không thể tự xác nhận kết quả của chính mình. Cần Đội đối thủ xác nhận!',
      403
    );
  }

  if (action === 'DISPUTE') {
    const reason = String(data.reason || data.disputeReason || '').trim();
    if (!reason) {
      throw new AppError('Vui lòng nhập lý do khiếu nại / điều chỉnh tỷ số.', 400);
    }
    const counterA =
      data.counterTeamAScore !== undefined && data.counterTeamAScore !== ''
        ? Number(data.counterTeamAScore)
        : null;
    const counterB =
      data.counterTeamBScore !== undefined && data.counterTeamBScore !== ''
        ? Number(data.counterTeamBScore)
        : null;

    await pool
      .request()
      .input('id', sql.Int, cleanId)
      .input('reason', sql.NVarChar(500), reason)
      .input('counterA', sql.Int, counterA)
      .input('counterB', sql.Int, counterB)
      .query(`
        UPDATE team_match_results
        SET status = 'DISPUTED',
            dispute_reason = @reason,
            counter_team_a_score = @counterA,
            counter_team_b_score = @counterB,
            updated_at = GETDATE()
        WHERE result_id = @id
      `);

    if (record.challenge_id) {
      await pool
        .request()
        .input('chId', sql.Int, record.challenge_id)
        .query("UPDATE team_challenges SET status = 'DISPUTED', updated_at = GETDATE() WHERE challenge_id = @chId");
    }

    const submitterTeam = Number(record.submitted_by_team_id) === Number(teamA.team_id) ? teamA : teamB;
    await createNotificationSafe(pool, {
      userId: submitterTeam.captain_id,
      type: 'SCORE',
      link: '/rankings?tab=scores',
      title: `Tỷ số trận ${teamA.team_name} vs ${teamB.team_name} cần đối chiếu lại`,
      content: `Đội đối thủ phản hồi tỷ số chưa khớp: "${reason}".${
        counterA !== null && counterB !== null ? ` Tỷ số đề xuất: ${counterA} - ${counterB}.` : ''
      }`,
    });

    const list = await listMatchResults({}, actorUser);
    return { status: 'DISPUTED', result: list.find((x) => x.resultId === cleanId) };
  }

  // Xác định tỷ số chốt cuối cùng
  const finalScoreA =
    action === 'CONFIRM_COUNTER' && record.counter_team_a_score !== null
      ? Number(record.counter_team_a_score)
      : Number(record.team_a_score);
  const finalScoreB =
    action === 'CONFIRM_COUNTER' && record.counter_team_b_score !== null
      ? Number(record.counter_team_b_score)
      : Number(record.team_b_score);

  // Thực thi trong SQL Transaction nguyên tử: khóa 2 đội -> tính ELO/Challenge -> cập nhật bảng teams & lịch sử
  const tx = new sql.Transaction(pool);
  await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);

  let ratingCalc = null;
  try {
    const lockedRes = await new sql.Request(tx)
      .input('teamAId', sql.Int, record.team_a_id)
      .input('teamBId', sql.Int, record.team_b_id)
      .query(`
        SELECT team_id, team_name, ISNULL(points, 1000) AS points,
               ISNULL(challenge_points, 0) AS challenge_points,
               ISNULL(matches_played, 0) AS matches_played,
               ISNULL(wins, 0) AS wins, ISNULL(draws, 0) AS draws, ISNULL(losses, 0) AS losses,
               ISNULL(win_streak, 0) AS win_streak
        FROM teams WITH (UPDLOCK, HOLDLOCK)
        WHERE team_id IN (@teamAId, @teamBId)
        ORDER BY team_id ASC
      `);

    const lockedA = lockedRes.recordset.find((t) => Number(t.team_id) === Number(record.team_a_id));
    const lockedB = lockedRes.recordset.find((t) => Number(t.team_id) === Number(record.team_b_id));

    ratingCalc = calculateTeamRatingUpdate({
      ratingA: Number(lockedA.points),
      ratingB: Number(lockedB.points),
      scoreA: finalScoreA,
      scoreB: finalScoreB,
      matchType: record.match_type || 'RANKED',
      stakePoints: Number(record.stake_points || 0),
    });

    const winnerTeamId =
      finalScoreA > finalScoreB
        ? Number(record.team_a_id)
        : finalScoreB > finalScoreA
          ? Number(record.team_b_id)
          : null;

    // 1. Cập nhật đội A
    const nextStreakA = ratingCalc.teamA.outcome === 'WIN' ? Number(lockedA.win_streak || 0) + 1 : 0;
    const nextChallengePtsA = Math.max(0, Number(lockedA.challenge_points || 0) + ratingCalc.teamA.challengeBonus);
    await new sql.Request(tx)
      .input('teamId', sql.Int, Number(record.team_a_id))
      .input('points', sql.Int, ratingCalc.teamA.pointsAfter)
      .input('cPoints', sql.Int, nextChallengePtsA)
      .input('winInc', sql.Int, ratingCalc.teamA.outcome === 'WIN' ? 1 : 0)
      .input('drawInc', sql.Int, ratingCalc.teamA.outcome === 'DRAW' ? 1 : 0)
      .input('lossInc', sql.Int, ratingCalc.teamA.outcome === 'LOSS' ? 1 : 0)
      .input('streak', sql.Int, nextStreakA)
      .query(`
        UPDATE teams
        SET points = @points,
            challenge_points = @cPoints,
            matches_played = ISNULL(matches_played, 0) + 1,
            wins = ISNULL(wins, 0) + @winInc,
            draws = ISNULL(draws, 0) + @drawInc,
            losses = ISNULL(losses, 0) + @lossInc,
            win_streak = @streak,
            updated_at = GETDATE()
        WHERE team_id = @teamId
      `);

    // 2. Cập nhật đội B
    const nextStreakB = ratingCalc.teamB.outcome === 'WIN' ? Number(lockedB.win_streak || 0) + 1 : 0;
    const nextChallengePtsB = Math.max(0, Number(lockedB.challenge_points || 0) + ratingCalc.teamB.challengeBonus);
    await new sql.Request(tx)
      .input('teamId', sql.Int, Number(record.team_b_id))
      .input('points', sql.Int, ratingCalc.teamB.pointsAfter)
      .input('cPoints', sql.Int, nextChallengePtsB)
      .input('winInc', sql.Int, ratingCalc.teamB.outcome === 'WIN' ? 1 : 0)
      .input('drawInc', sql.Int, ratingCalc.teamB.outcome === 'DRAW' ? 1 : 0)
      .input('lossInc', sql.Int, ratingCalc.teamB.outcome === 'LOSS' ? 1 : 0)
      .input('streak', sql.Int, nextStreakB)
      .query(`
        UPDATE teams
        SET points = @points,
            challenge_points = @cPoints,
            matches_played = ISNULL(matches_played, 0) + 1,
            wins = ISNULL(wins, 0) + @winInc,
            draws = ISNULL(draws, 0) + @drawInc,
            losses = ISNULL(losses, 0) + @lossInc,
            win_streak = @streak,
            updated_at = GETDATE()
        WHERE team_id = @teamId
      `);

    // 3. Cập nhật bản ghi team_match_results -> CONFIRMED
    await new sql.Request(tx)
      .input('id', sql.Int, cleanId)
      .input('scoreA', sql.Int, finalScoreA)
      .input('scoreB', sql.Int, finalScoreB)
      .input('confTeamId', sql.Int, actorTeamId)
      .input('confUserId', sql.Int, Number(actorUser.id))
      .input('pBeforeA', sql.Int, ratingCalc.teamA.pointsBefore)
      .input('pBeforeB', sql.Int, ratingCalc.teamB.pointsBefore)
      .input('pDeltaA', sql.Int, ratingCalc.teamA.totalDelta)
      .input('pDeltaB', sql.Int, ratingCalc.teamB.totalDelta)
      .input('pAfterA', sql.Int, ratingCalc.teamA.pointsAfter)
      .input('pAfterB', sql.Int, ratingCalc.teamB.pointsAfter)
      .input('cBonusA', sql.Int, ratingCalc.teamA.challengeBonus)
      .input('cBonusB', sql.Int, ratingCalc.teamB.challengeBonus)
      .input('winnerTeamId', sql.Int, winnerTeamId)
      .query(`
        UPDATE team_match_results
        SET team_a_score = @scoreA,
            team_b_score = @scoreB,
            confirmed_by_team_id = @confTeamId,
            confirmed_by_user_id = @confUserId,
            confirmed_at = GETDATE(),
            status = 'CONFIRMED',
            team_a_points_before = @pBeforeA,
            team_b_points_before = @pBeforeB,
            team_a_points_delta = @pDeltaA,
            team_b_points_delta = @pDeltaB,
            team_a_points_after = @pAfterA,
            team_b_points_after = @pAfterB,
            challenge_bonus_a = @cBonusA,
            challenge_bonus_b = @cBonusB,
            winner_team_id = @winnerTeamId,
            updated_at = GETDATE()
        WHERE result_id = @id
      `);

    // 4. Ghi 2 bản ghi lịch sử biến động điểm ELO / thách đấu (team_ranking_history)
    await new sql.Request(tx)
      .input('teamId', sql.Int, Number(record.team_a_id))
      .input('resultId', sql.Int, cleanId)
      .input('oppId', sql.Int, Number(record.team_b_id))
      .input('outcome', sql.VarChar(10), ratingCalc.teamA.outcome)
      .input('pBefore', sql.Int, ratingCalc.teamA.pointsBefore)
      .input('eloDelta', sql.Int, ratingCalc.teamA.eloDelta)
      .input('cBonus', sql.Int, ratingCalc.teamA.challengeBonus)
      .input('totalDelta', sql.Int, ratingCalc.teamA.totalDelta)
      .input('pAfter', sql.Int, ratingCalc.teamA.pointsAfter)
      .input('summary', sql.NVarChar(500), ratingCalc.formulaSummary)
      .query(`
        INSERT INTO team_ranking_history (
          team_id, result_id, opponent_team_id, outcome,
          points_before, elo_delta, challenge_bonus, total_delta, points_after, formula_summary, created_at
        )
        VALUES (
          @teamId, @resultId, @oppId, @outcome,
          @pBefore, @eloDelta, @cBonus, @totalDelta, @pAfter, @summary, GETDATE()
        )
      `);

    await new sql.Request(tx)
      .input('teamId', sql.Int, Number(record.team_b_id))
      .input('resultId', sql.Int, cleanId)
      .input('oppId', sql.Int, Number(record.team_a_id))
      .input('outcome', sql.VarChar(10), ratingCalc.teamB.outcome)
      .input('pBefore', sql.Int, ratingCalc.teamB.pointsBefore)
      .input('eloDelta', sql.Int, ratingCalc.teamB.eloDelta)
      .input('cBonus', sql.Int, ratingCalc.teamB.challengeBonus)
      .input('totalDelta', sql.Int, ratingCalc.teamB.totalDelta)
      .input('pAfter', sql.Int, ratingCalc.teamB.pointsAfter)
      .input('summary', sql.NVarChar(500), ratingCalc.formulaSummary)
      .query(`
        INSERT INTO team_ranking_history (
          team_id, result_id, opponent_team_id, outcome,
          points_before, elo_delta, challenge_bonus, total_delta, points_after, formula_summary, created_at
        )
        VALUES (
          @teamId, @resultId, @oppId, @outcome,
          @pBefore, @eloDelta, @cBonus, @totalDelta, @pAfter, @summary, GETDATE()
        )
      `);

    // 5. Nếu gắn với Challenge -> cập nhật Challenge sang COMPLETED
    if (record.challenge_id) {
      await new sql.Request(tx)
        .input('chId', sql.Int, record.challenge_id)
        .query("UPDATE team_challenges SET status = 'COMPLETED', updated_at = GETDATE() WHERE challenge_id = @chId");
    }

    await tx.commit();
  } catch (err) {
    try { await tx.rollback(); } catch {}
    throw err;
  }

  // Thông báo cho thành viên cả 2 đội
  const [membersA, membersB] = await Promise.all([
    getTeamMemberUserIds(pool, record.team_a_id),
    getTeamMemberUserIds(pool, record.team_b_id),
  ]);
  const signA = ratingCalc.teamA.totalDelta >= 0 ? `+${ratingCalc.teamA.totalDelta}` : `${ratingCalc.teamA.totalDelta}`;
  const signB = ratingCalc.teamB.totalDelta >= 0 ? `+${ratingCalc.teamB.totalDelta}` : `${ratingCalc.teamB.totalDelta}`;

  await createNotificationsForUsers(pool, [...membersA, ...membersB], {
    type: 'RANKING',
    link: '/rankings?tab=leaderboard',
    title: `Đã chốt tỷ số: ${teamA.team_name} ${finalScoreA} - ${finalScoreB} ${teamB.team_name}`,
    content: `Cập nhật BXH: ${teamA.team_name} (${signA} → ${ratingCalc.teamA.pointsAfter}đ) | ${teamB.team_name} (${signB} → ${ratingCalc.teamB.pointsAfter}đ).`,
  });

  const list = await listMatchResults({}, actorUser);
  return {
    status: 'CONFIRMED',
    ratingUpdate: ratingCalc,
    result: list.find((x) => x.resultId === cleanId),
  };
}

// ============================================================================
// S4-10 (TC05): BẢNG XẾP HẠNG ĐỘI BÓNG & MÔ PHỎNG CÔNG THỨC ĐIỂM
// ============================================================================

export async function getTeamLeaderboard(filters = {}, currentUser = null) {
  const teams = await listTeams(
    {
      sportId: filters.sportId,
      level: filters.level,
      search: filters.search,
    },
    currentUser
  );

  const pool = await getPool();
  const teamIds = teams.map((t) => t.teamId);
  const recentFormMap = {};

  if (teamIds.length > 0) {
    const formRes = await pool.request().query(`
      SELECT team_id, outcome, created_at, history_id
      FROM team_ranking_history
      WHERE team_id IN (${teamIds.join(',')})
      ORDER BY created_at DESC, history_id DESC
    `);
    for (const row of formRes.recordset) {
      if (!recentFormMap[row.team_id]) recentFormMap[row.team_id] = [];
      if (recentFormMap[row.team_id].length < 5) {
        recentFormMap[row.team_id].push(
          row.outcome === 'WIN' ? 'W' : row.outcome === 'DRAW' ? 'D' : 'L'
        );
      }
    }
  }

  const sorted = [...teams].sort(compareLeaderboardTeams);

  return {
    formula: RANKING_FORMULA_CONFIG,
    totalTeams: sorted.length,
    leaderboard: sorted.map((t, index) => ({
      ...t,
      rank: index + 1,
      recentForm: recentFormMap[t.teamId] || [],
    })),
  };
}

export function previewRankingFormula(params = {}) {
  return calculateTeamRatingUpdate({
    ratingA: Number(params.ratingA ?? 1100),
    ratingB: Number(params.ratingB ?? 1050),
    scoreA: Number(params.scoreA ?? 3),
    scoreB: Number(params.scoreB ?? 1),
    matchType: params.matchType || 'RANKED',
    stakePoints: Number(params.stakePoints ?? 25),
  });
}
