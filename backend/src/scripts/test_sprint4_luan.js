import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import express from 'express';
import sql, { getPool } from '../core/config/db.js';
import { getJwtSecret } from '../core/utils/crypto.js';
import { errorHandler } from '../core/middlewares/errorHandler.js';
import teamRouter from '../modules/teams/team.route.js';
import facilityRouter from '../modules/facilities/facility.route.js';
import bookingRouter from '../modules/bookings/booking.route.js';
import {
  calculateTeamRatingUpdate,
  compareLeaderboardTeams,
  getGoalDiffMultiplier,
  getTeamTier,
} from '../modules/teams/ranking.engine.js';

/**
 * ============================================================================
 * BỘ KIỂM THỬ TỰ ĐỘNG SPRINT 4 - ĐẶNG QUANG LUÂN (TC05 + S4-08..11 + S4-16)
 * Chạy lệnh:
 *   cd backend
 *   npm run test:s4luan
 * ============================================================================
 */

let passed = 0;
let failed = 0;

async function runCase(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     -> ${err.message}`);
    failed++;
  }
}

function makeToken(user) {
  return jwt.sign(
    { id: user.user_id, email: user.email, role: user.role, fullName: user.full_name },
    getJwtSecret(),
    { expiresIn: '2h' }
  );
}

async function apiReq(baseUrl, method, path, { token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function main() {
  console.log('====================================================================');
  console.log('🧪 SPORTLINK - BỘ KIỂM THỬ TỰ ĐỘNG SPRINT 4 (QUANG LUÂN)');
  console.log('   Phạm vi: TC05 (ELO Engine), S4-08, S4-09, S4-10, S4-11 & S4-16');
  console.log('====================================================================\n');

  // ------------------------------------------------------------------
  // PHẦN 1: UNIT TESTS CÔNG THỨC XẾP HẠNG ELO & THÁCH ĐẤU (TC05)
  // ------------------------------------------------------------------
  console.log('📌 PHẦN 1: UNIT TEST CÔNG THỨC ĐIỂM XẾP HẠNG & THÁCH ĐẤU (TC05)');

  await runCase('TC05-1: Hệ số cách biệt tỷ số (Goal Diff Multiplier) chính xác ở mọi mốc biên', () => {
    assert.equal(getGoalDiffMultiplier(0), 1.0);
    assert.equal(getGoalDiffMultiplier(1), 1.0);
    assert.equal(getGoalDiffMultiplier(2), 1.15);
    assert.equal(getGoalDiffMultiplier(3), 1.25);
    assert.equal(getGoalDiffMultiplier(4), 1.25);
    assert.equal(getGoalDiffMultiplier(5), 1.35);
    assert.equal(getGoalDiffMultiplier(9), 1.35);
  });

  await runCase('TC05-2: Trận RANKED (K=32) giữa 2 đội ngang điểm (1000 vs 1000) hòa 2-2 -> Δ=0', () => {
    const r = calculateTeamRatingUpdate({
      ratingA: 1000,
      ratingB: 1000,
      scoreA: 2,
      scoreB: 2,
      matchType: 'RANKED',
    });
    assert.equal(r.kFactor, 32);
    assert.equal(r.teamA.outcome, 'DRAW');
    assert.equal(r.teamA.totalDelta, 0);
    assert.equal(r.teamB.totalDelta, 0);
  });

  await runCase('TC05-3: Trận RANKED thắng đậm (+3 bàn, M=1.25) cộng điểm lớn hơn thắng sát nút (+1 bàn, M=1.0)', () => {
    const closeWin = calculateTeamRatingUpdate({
      ratingA: 1100,
      ratingB: 1100,
      scoreA: 2,
      scoreB: 1,
      matchType: 'RANKED',
    });
    const bigWin = calculateTeamRatingUpdate({
      ratingA: 1100,
      ratingB: 1100,
      scoreA: 4,
      scoreB: 1,
      matchType: 'RANKED',
    });
    assert.equal(closeWin.teamA.eloDelta, 16);
    assert.equal(bigWin.teamA.eloDelta, 20);
    assert.ok(bigWin.teamA.totalDelta > closeWin.teamA.totalDelta);
  });

  await runCase('TC05-4: Trận CHALLENGE (K=40) đội yếu thắng đội mạnh kích hoạt Upset Bonus (+50% stake)', () => {
    const r = calculateTeamRatingUpdate({
      ratingA: 1000,
      ratingB: 1200,
      scoreA: 3,
      scoreB: 1,
      matchType: 'CHALLENGE',
      stakePoints: 30,
    });
    assert.equal(r.kFactor, 40);
    assert.equal(r.isUpsetWin, true);
    assert.equal(r.teamA.challengeBonus, 45); // 30 + 50% upset bonus
    assert.equal(r.teamB.challengeBonus, -15); // -50% stake
    assert.ok(r.teamA.pointsAfter > 1000 + 45);
  });

  await runCase('TC05-5: Đội mạnh thắng đội rất yếu vẫn đảm bảo tối thiểu +5 điểm ELO & không tụt dưới sàn 100', () => {
    const r = calculateTeamRatingUpdate({
      ratingA: 1800,
      ratingB: 110,
      scoreA: 5,
      scoreB: 0,
      matchType: 'FRIENDLY',
    });
    assert.ok(r.teamA.eloDelta >= 5);
    assert.ok(r.teamB.pointsAfter >= 100);
    assert.equal(getTeamTier(1450).code, 'LEGEND');
    assert.equal(getTeamTier(1150).code, 'GOLD');
  });

  await runCase('TC05-6: Tie-breaker Bảng xếp hạng ưu tiên Points -> ChallengePoints -> WinRate -> Wins', () => {
    const list = [
      { teamName: 'C', points: 1100, challengePoints: 20, matchesPlayed: 5, wins: 3 },
      { teamName: 'A', points: 1100, challengePoints: 50, matchesPlayed: 5, wins: 2 },
      { teamName: 'B', points: 1100, challengePoints: 20, matchesPlayed: 4, wins: 3 },
    ];
    list.sort(compareLeaderboardTeams);
    assert.deepEqual(
      list.map((x) => x.teamName),
      ['A', 'B', 'C']
    );
  });

  // ------------------------------------------------------------------
  // PHẦN 2: E2E API TESTS (S4-08, S4-09, S4-10, S4-11, S4-16)
  // ------------------------------------------------------------------
  console.log('\n📌 PHẦN 2: KIỂM THỬ TÍCH HỢP E2E API TRÊN SQL SERVER THỰC TẾ');

  const app = express();
  app.use(express.json());
  app.use('/api/teams', teamRouter);
  app.use('/api/facilities', facilityRouter);
  app.use('/api/bookings', bookingRouter);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const pool = await getPool();
  const cleanup = {
    teamIds: [],
    challengeIds: [],
    resultIds: [],
    bookingIds: [],
    originalFacilityRate: null,
    facilityId: null,
  };

  try {
    // Lấy user mẫu từ DB (1 Owner, 3 Players)
    const usersRes = await pool.request().query(`
      SELECT user_id, full_name, email, role FROM users
      WHERE status = 'ACTIVE'
      ORDER BY user_id ASC
    `);
    const ownerUser = usersRes.recordset.find((u) => u.role.toUpperCase() === 'OWNER' && u.email === 'owner@sportlink.vn')
      || usersRes.recordset.find((u) => u.role.toUpperCase() === 'OWNER');
    const players = usersRes.recordset.filter((u) => u.role.toUpperCase() === 'PLAYER');
    assert.ok(ownerUser && players.length >= 3, 'Cần tối thiểu 1 OWNER và 3 PLAYER trong DB');

    const [p1, p2, p3] = players;
    const ownerToken = makeToken(ownerUser);
    const p1Token = makeToken(p1);
    const p2Token = makeToken(p2);
    const p3Token = makeToken(p3);

    let teamA = null;
    let teamB = null;
    let challengeId = null;
    let resultId = null;

    // --- S4-08 ---
    await runCase('S4-08-1: Tạo 2 đội bóng mới (Đội A & Đội B) với điểm khởi tạo 1000 và không lộ mã mời', async () => {
      const rA = await apiReq(baseUrl, 'POST', '/api/teams', {
        token: p1Token,
        body: { teamName: `QA Alpha FC ${Date.now()}`, sportId: 1, level: 'Khá', homeArea: 'Thủ Đức' },
      });
      assert.equal(rA.status, 201);
      teamA = rA.json.data;
      cleanup.teamIds.push(teamA.teamId);
      assert.equal(teamA.points, 1000);
      assert.equal(teamA.inviteCode, undefined, 'Không còn trả về inviteCode trong API');

      const rB = await apiReq(baseUrl, 'POST', '/api/teams', {
        token: p2Token,
        body: { teamName: `QA Beta FC ${Date.now()}`, sportId: 1, level: 'Khá', homeArea: 'Quận 9' },
      });
      assert.equal(rB.status, 201);
      teamB = rB.json.data;
      cleanup.teamIds.push(teamB.teamId);
    });

    await runCase('S4-08-2: Mời thành viên (p3) vào Đội A, chấp nhận lời mời & cấp quyền VICE_CAPTAIN', async () => {
      const invRes = await apiReq(baseUrl, 'POST', `/api/teams/${teamA.teamId}/invitations`, {
        token: p1Token,
        body: { userId: p3.user_id, message: 'Vào đá giải Sprint 4 nhé!' },
      });
      assert.equal(invRes.status, 201);
      const invId = invRes.json.data.invitationId;

      const myInvs = await apiReq(baseUrl, 'GET', '/api/teams/invitations/mine', { token: p3Token });
      assert.equal(myInvs.status, 200);
      assert.ok(myInvs.json.data.some((x) => x.invitationId === invId));

      const acc = await apiReq(baseUrl, 'POST', `/api/teams/invitations/${invId}/respond`, {
        token: p3Token,
        body: { action: 'ACCEPT' },
      });
      assert.equal(acc.status, 200);
      assert.equal(acc.json.data.status, 'ACCEPTED');

      const roleRes = await apiReq(baseUrl, 'PATCH', `/api/teams/${teamA.teamId}/members/${p3.user_id}/role`, {
        token: p1Token,
        body: { role: 'VICE_CAPTAIN' },
      });
      assert.equal(roleRes.status, 200);
      const memberP3 = roleRes.json.data.members.find((m) => m.userId === p3.user_id);
      assert.equal(memberP3.role, 'VICE_CAPTAIN');
    });

    await runCase('S4-08-3: Bỏ tham gia bằng mã mời & Xin vào đội bằng CV cá nhân -> Đội trưởng duyệt / từ chối', async () => {
      // Endpoint join-by-code đã bị gỡ bỏ
      const oldJoin = await apiReq(baseUrl, 'POST', '/api/teams/join-by-code', {
        token: p3Token,
        body: { inviteCode: 'ANYCODE' },
      });
      assert.equal(oldJoin.status, 404, 'Endpoint /api/teams/join-by-code phải bị gỡ bỏ');

      // 1. p3 gửi CV xin vào Đội B
      const apply1 = await apiReq(baseUrl, 'POST', `/api/teams/${teamB.teamId}/join-requests`, {
        token: p3Token,
        body: {
          position: 'Tiền vệ trung tâm',
          skillLevel: 'Khá',
          preferredJerseyNumber: 8,
          heightCm: 174,
          weightKg: 66,
          experience: '3 năm đá sân 7 phong trào tại Thủ Đức',
          availability: 'Tối T3, T5, CN',
          introduction: 'Rất mong được gia nhập đội để giao lưu và thi đấu thường xuyên!',
        },
      });
      assert.equal(apply1.status, 201);
      const reqId1 = apply1.json.data.requestId;
      assert.equal(apply1.json.data.status, 'PENDING');

      // 2. Chặn gửi trùng khi đang có CV PENDING
      const dupApply = await apiReq(baseUrl, 'POST', `/api/teams/${teamB.teamId}/join-requests`, {
        token: p3Token,
        body: {
          position: 'Tiền đạo',
          skillLevel: 'Khá',
          experience: '3 năm đá sân 7 phong trào',
          introduction: 'Gửi trùng để test 409',
        },
      });
      assert.equal(dupApply.status, 409);

      // 3. Người không phải Đội trưởng (p1) không được duyệt CV (HTTP 403)
      const nonCapApprove = await apiReq(
        baseUrl,
        'POST',
        `/api/teams/${teamB.teamId}/join-requests/${reqId1}/respond`,
        { token: p1Token, body: { action: 'APPROVE' } }
      );
      assert.equal(nonCapApprove.status, 403);

      // 4. Đội trưởng (p2) xem danh sách CV và từ chối đơn đầu tiên
      const capList = await apiReq(baseUrl, 'GET', '/api/teams/join-requests/manage?status=PENDING', {
        token: p2Token,
      });
      assert.equal(capList.status, 200);
      assert.ok(capList.json.data.some((r) => r.requestId === reqId1));

      const rejRes = await apiReq(
        baseUrl,
        'POST',
        `/api/teams/${teamB.teamId}/join-requests/${reqId1}/respond`,
        { token: p2Token, body: { action: 'REJECT', responseNote: 'Đội đang cần bổ sung thêm vị trí hậu vệ.' } }
      );
      assert.equal(rejRes.status, 200);
      assert.equal(rejRes.json.data.status, 'REJECTED');

      // 5. p3 gửi lại CV cập nhật & Đội trưởng (p2) duyệt vào đội
      const apply2 = await apiReq(baseUrl, 'POST', `/api/teams/${teamB.teamId}/join-requests`, {
        token: p3Token,
        body: {
          position: 'Hậu vệ cánh',
          skillLevel: 'Khá',
          preferredJerseyNumber: 4,
          experience: '4 năm chơi hậu vệ cánh và trung vệ sân 7',
          availability: 'Mọi buổi tối trong tuần',
          introduction: 'Tôi có thể đá tốt vị trí hậu vệ theo nhu cầu của đội!',
        },
      });
      assert.equal(apply2.status, 201);
      const reqId2 = apply2.json.data.requestId;

      const approveRes = await apiReq(
        baseUrl,
        'POST',
        `/api/teams/${teamB.teamId}/join-requests/${reqId2}/respond`,
        { token: p2Token, body: { action: 'APPROVE', responseNote: 'Chào mừng bạn gia nhập đội!' } }
      );
      assert.equal(approveRes.status, 200);
      assert.equal(approveRes.json.data.status, 'APPROVED');

      const detailB = await apiReq(baseUrl, 'GET', `/api/teams/${teamB.teamId}`, { token: p2Token });
      assert.equal(detailB.status, 200);
      const joinedMember = detailB.json.data.members.find((m) => m.userId === p3.user_id);
      assert.ok(joinedMember, 'p3 phải trở thành thành viên sau khi Đội trưởng duyệt CV');
      assert.equal(joinedMember.position, 'Hậu vệ cánh');
      assert.equal(joinedMember.jerseyNumber, 4);
    });

    // --- S4-11 + S4-09 + S4-10 ---
    await runCase('S4-11-1: Đội A gửi lời thách đấu (+30 điểm) cho Đội B & Đội B chấp nhận', async () => {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const createCh = await apiReq(baseUrl, 'POST', '/api/teams/challenges', {
        token: p1Token,
        body: {
          challengerTeamId: teamA.teamId,
          opponentTeamId: teamB.teamId,
          scheduledDate: tomorrow,
          startTime: '19:00',
          endTime: '20:30',
          stakePoints: 30,
          message: 'Kèo thách đấu test TC05',
        },
      });
      assert.equal(createCh.status, 201);
      challengeId = createCh.json.data.challengeId;
      cleanup.challengeIds.push(challengeId);

      const acceptCh = await apiReq(baseUrl, 'POST', `/api/teams/challenges/${challengeId}/respond`, {
        token: p2Token,
        body: { action: 'ACCEPT' },
      });
      assert.equal(acceptCh.status, 200);
      assert.equal(acceptCh.json.data.status, 'ACCEPTED');
    });

    await runCase('S4-09-1: Đội A nhập tỷ số 4-1 & Chặn hành vi tự xác nhận (HTTP 403)', async () => {
      const sub = await apiReq(baseUrl, 'POST', `/api/teams/challenges/${challengeId}/submit-score`, {
        token: p1Token,
        body: { teamAScore: 4, teamBScore: 1, note: 'Đội A thắng 4-1' },
      });
      assert.equal(sub.status, 201);
      resultId = sub.json.data.resultId;
      cleanup.resultIds.push(resultId);
      assert.equal(sub.json.data.status, 'AWAITING_CONFIRMATION');

      // Chống gian lận: Đội A không thể tự xác nhận tỷ số vừa nhập
      const selfConfirm = await apiReq(baseUrl, 'POST', `/api/teams/results/${resultId}/confirm`, {
        token: p1Token,
        body: { action: 'CONFIRM' },
      });
      assert.equal(selfConfirm.status, 403);
    });

    await runCase('S4-09-2 & S4-10 (TC05): Đội B xác nhận tỷ số -> tự động tính ELO + điểm Thách đấu & cập nhật BXH', async () => {
      const conf = await apiReq(baseUrl, 'POST', `/api/teams/results/${resultId}/confirm`, {
        token: p2Token,
        body: { action: 'CONFIRM' },
      });
      assert.equal(conf.status, 200);
      assert.equal(conf.json.data.status, 'CONFIRMED');

      // K=40, M=1.25 (diff=3), expected=0.5 -> eloDelta = +25, challengeBonus = +30 -> totalDeltaA = +55
      const ru = conf.json.data.ratingUpdate;
      assert.equal(ru.teamA.eloDelta, 25);
      assert.equal(ru.teamA.challengeBonus, 30);
      assert.equal(ru.teamA.pointsAfter, 1055);
      assert.equal(ru.teamB.pointsAfter, 960); // 1000 - 25 - 15 = 960

      const lb = await apiReq(baseUrl, 'GET', '/api/teams/leaderboard?sportId=1');
      assert.equal(lb.status, 200);
      const entryA = lb.json.data.leaderboard.find((t) => t.teamId === teamA.teamId);
      const entryB = lb.json.data.leaderboard.find((t) => t.teamId === teamB.teamId);
      assert.equal(entryA.points, 1055);
      assert.equal(entryA.challengePoints, 30);
      assert.equal(entryA.wins, 1);
      assert.equal(entryB.points, 960);
      assert.ok(entryA.rank < entryB.rank);
    });

    // --- S4-16 ---
    await runCase('S4-16-1: Chủ sân cấu hình tỷ lệ cọc 40% cho cơ sở & Báo giá phản ánh đúng 40%', async () => {
      const facRes = await pool
        .request()
        .input('ownerId', sql.Int, ownerUser.user_id)
        .query(`
          SELECT TOP 1 f.facility_id, ISNULL(f.deposit_rate, 30) AS deposit_rate, c.court_id
          FROM facilities f
          JOIN courts c ON c.facility_id = f.facility_id
          WHERE f.owner_id = @ownerId AND f.status = 'ACTIVE' AND c.status = 'ACTIVE'
          ORDER BY f.facility_id ASC, c.court_id ASC
        `);
      const target = facRes.recordset[0];
      assert.ok(target, 'Không tìm thấy cơ sở/sân hoạt động của chủ sân');
      cleanup.facilityId = target.facility_id;
      cleanup.originalFacilityRate = Number(target.deposit_rate);

      const upd = await apiReq(baseUrl, 'PATCH', `/api/facilities/${target.facility_id}/deposit-rate`, {
        token: ownerToken,
        body: { depositRate: 40 },
      });
      assert.equal(upd.status, 200);
      assert.equal(Number(upd.json.data.deposit_rate), 40);

      const futureDate = new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10);
      const quote = await apiReq(baseUrl, 'POST', '/api/bookings/quote', {
        body: { courtId: target.court_id, bookingDate: futureDate, startTime: '08:00', endTime: '10:00' },
      });
      assert.equal(quote.status, 200);
      assert.equal(quote.json.data.depositRate, 40);
      assert.equal(quote.json.data.depositSuggested, Math.round(quote.json.data.totalPrice * 0.4));

      // Tạo đơn -> thanh toán cọc 40% online qua Webhook HMAC -> thu 60% phần còn lại tại quầy -> đối soát
      const bkRes = await apiReq(baseUrl, 'POST', '/api/bookings', {
        token: p1Token,
        body: { courtId: target.court_id, bookingDate: futureDate, startTime: '08:00', endTime: '10:00' },
      });
      assert.equal(bkRes.status, 201);
      const bookingId = bkRes.json.data.booking_id;
      cleanup.bookingIds.push(bookingId);
      const totalPrice = Number(bkRes.json.data.total_price);
      const expectedDeposit = Math.round(totalPrice * 0.4);

      const initPay = await apiReq(baseUrl, 'POST', `/api/bookings/${bookingId}/payment/init`, {
        token: p1Token,
        body: { paymentMethod: 'VNPAY', paymentType: 'DEPOSIT' },
      });
      assert.equal(initPay.status, 201);
      assert.equal(initPay.json.data.depositRate, 40);
      assert.equal(initPay.json.data.amount, expectedDeposit);

      const whRes = await apiReq(baseUrl, 'POST', '/api/bookings/payment/webhook', {
        body: initPay.json.data.sandboxGateway.webhookPayloads.success,
      });
      assert.equal(whRes.status, 200);
      assert.equal(whRes.json.data.booking.payment_status, 'DEPOSIT_PAID');

      // Chủ sân thu phần còn lại (60%) tại quầy
      const remainingExpected = totalPrice - expectedDeposit;
      const settleRes = await apiReq(baseUrl, 'POST', `/api/bookings/${bookingId}/settle-remaining`, {
        token: ownerToken,
        body: { paymentMethod: 'CASH', amount: remainingExpected, markCompleted: true },
      });
      assert.equal(settleRes.status, 200);
      assert.equal(settleRes.json.data.remainingAfter, 0);
      assert.equal(settleRes.json.data.booking.payment_status, 'PAID');
      assert.equal(settleRes.json.data.booking.status, 'COMPLETED');

      // Kiểm tra API Đối soát
      const recon = await apiReq(baseUrl, 'GET', `/api/bookings/reconciliation?keyword=${bookingId}`, {
        token: ownerToken,
      });
      assert.equal(recon.status, 200);
      const recItem = recon.json.data.items.find((i) => i.bookingId === bookingId);
      assert.ok(recItem, 'Đơn đặt sân phải xuất hiện trong bảng đối soát');
      assert.equal(recItem.depositRate, 40);
      assert.equal(recItem.outstandingBalance, 0);
      assert.equal(recItem.reconciliationState, 'RECONCILED_PAID');
      assert.equal(recItem.isBalanced, true);
    });
  } finally {
    // Dọn dẹp dữ liệu test sạch sẽ
    if (cleanup.resultIds.length > 0) {
      const ids = cleanup.resultIds.join(',');
      await pool.request().query(`DELETE FROM team_ranking_history WHERE result_id IN (${ids})`);
      await pool.request().query(`DELETE FROM team_match_results WHERE result_id IN (${ids})`);
    }
    if (cleanup.challengeIds.length > 0) {
      await pool.request().query(`DELETE FROM team_challenges WHERE challenge_id IN (${cleanup.challengeIds.join(',')})`);
    }
    if (cleanup.teamIds.length > 0) {
      const ids = cleanup.teamIds.join(',');
      await pool.request().query(`DELETE FROM team_join_requests WHERE team_id IN (${ids})`);
      await pool.request().query(`DELETE FROM team_invitations WHERE team_id IN (${ids})`);
      await pool.request().query(`DELETE FROM team_members WHERE team_id IN (${ids})`);
      await pool.request().query(`DELETE FROM teams WHERE team_id IN (${ids})`);
    }
    if (cleanup.bookingIds.length > 0) {
      const ids = cleanup.bookingIds.join(',');
      await pool.request().query(`DELETE FROM transactions WHERE booking_id IN (${ids})`);
      await pool.request().query(`DELETE FROM bookings WHERE booking_id IN (${ids})`);
    }
    if (cleanup.facilityId && cleanup.originalFacilityRate !== null) {
      await pool
        .request()
        .input('fid', sql.Int, cleanup.facilityId)
        .input('rate', sql.Decimal(5, 2), cleanup.originalFacilityRate)
        .query('UPDATE facilities SET deposit_rate = @rate WHERE facility_id = @fid');
    }

    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n====================================================================');
  console.log(`📊 TỔNG KẾT KIỂM THỬ SPRINT 4: ${passed} PASSED / ${failed} FAILED`);
  console.log('====================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('❌ Lỗi khi chạy test Sprint 4:', err);
  process.exit(1);
});
