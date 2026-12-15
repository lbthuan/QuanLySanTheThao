/**
 * ============================================================================
 * LUỒNG KIỂM THỬ CHỨC NĂNG ĐẶT SÂN & HIỂN THỊ SÂN ĐÃ ĐƯỢC ĐẶT
 * ----------------------------------------------------------------------------
 * Chạy qua HTTP API thật (backend đang chạy ở cổng 3000) theo đúng chuỗi
 * thao tác mà giao diện người chơi / chủ sân đang gọi:
 *
 *  1. Đăng nhập người chơi + chủ sân
 *  2. Lấy danh sách sân (trang /courts)
 *  3. Xem lịch trống/đã đặt của sân (GET /bookings/availability)
 *  4. Báo giá 1 khung giờ (POST /bookings/quote)
 *  5. Báo giá giỏ đặt sân (POST /bookings/cart/quote)
 *  6. Đặt sân từ giỏ (POST /bookings/cart/checkout)
 *  7. Kiểm tra sân vừa đặt hiện trong lịch đã đặt (availability.bookedSlots)
 *  8. Kiểm tra đơn hiện trong "Đơn đặt sân của tôi" (GET /bookings)
 *  9. Kiểm tra đơn hiện trong lịch sân của chủ sân (GET /bookings/schedule)
 * 10. Kiểm tra đơn hiện trong danh sách đơn của chủ sân (GET /bookings)
 * 11. Đặt trùng khung giờ phải bị chặn (HTTP 409)
 * 12. Chủ sân tạo đơn tại quầy (POST /bookings) và kiểm tra hiển thị lại
 * 13. Đặt sân cho HÔM NAY (ngày mặc định của giao diện) và kiểm tra hiển thị
 * 14. Kiểm tra trực tiếp bản ghi trong DB
 *
 * Script KHÔNG sửa code. Nó chỉ ghi nhận bước nào PASS / FAIL và in ra
 * nguyên nhân lỗi thực tế (mã HTTP + thông điệp server trả về).
 * Script chỉ xóa đúng các đơn do chính nó tạo ra, không xóa đơn của người dùng.
 *
 * Cách chạy:
 *   cd backend
 *   npm run test:bookingflow
 * ============================================================================
 */
import { getPool } from '../core/config/db.js';

const API_BASE = process.env.API_BASE || 'http://localhost:3000/api';
const PASSWORD = 'password123';
const WALK_IN_PHONE = '0900999001';

const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — ${name}${detail ? `\n         ${detail}` : ''}`);
}

async function step(name, fn) {
  try {
    const detail = await fn();
    record(name, true, detail || '');
    return { ok: true, value: detail };
  } catch (err) {
    record(name, false, err?.message || String(err));
    return { ok: false, error: err };
  }
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  return { status: res.status, body: json };
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function toMin(t) {
  const [h, m] = String(t).slice(0, 5).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return toMin(aStart) < toMin(bEnd) && toMin(aEnd) > toMin(bStart);
}

function getFutureDateStr(daysAhead = 21) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Tìm 1 khung giờ trống trong lịch của sân */
function findFreeSlot(availability, durationMin, earliestMin, latestMin) {
  const busy = [...(availability.bookedSlots || []), ...(availability.maintenanceSlots || [])];
  for (let start = earliestMin; start + durationMin <= latestMin; start += 30) {
    const end = start + durationMin;
    const s = `${pad(Math.floor(start / 60))}:${pad(start % 60)}`;
    const e = `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
    const conflict = busy.some((x) => overlaps(s, e, x.startTime, x.endTime));
    if (!conflict) return { start: s, end: e };
  }
  return null;
}

async function login(email) {
  const res = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  if (res.status !== 200 || !res.body?.token) {
    throw new Error(
      `Đăng nhập ${email} thất bại: HTTP ${res.status} — ${res.body?.message || 'không có token'}`
    );
  }
  return { token: res.body.token, user: res.body.data };
}

async function getAvailability(courtId, date) {
  const res = await call('GET', `/bookings/availability?courtId=${courtId}&date=${date}`);
  if (res.status !== 200) {
    throw new Error(`HTTP ${res.status} — ${res.body?.message || 'không lấy được lịch sân'}`);
  }
  return res.body.data;
}

async function run() {
  console.log('=========================================================================');
  console.log('🚀 KIỂM THỬ LUỒNG ĐẶT SÂN & HIỂN THỊ SÂN ĐÃ ĐƯỢC ĐẶT');
  console.log(`   API: ${API_BASE}`);
  console.log('=========================================================================');

  const pool = await getPool();
  const testDate = getFutureDateStr(21);
  const today = getTodayStr();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  let testCourt = null;
  let player = null;
  let owner = null;
  let slot = null;
  let walkInSlot = null;
  let todaySlot = null;
  const createdBookingIds = [];

  try {
    // -----------------------------------------------------------------------
    // 0. Backend có đang chạy không
    // -----------------------------------------------------------------------
    await step('0. Backend phản hồi tại /api/sports', async () => {
      const res = await call('GET', '/sports');
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || 'không phản hồi'}`);
      return `HTTP 200, ${Array.isArray(res.body?.data) ? res.body.data.length : 0} môn thể thao`;
    });

    // -----------------------------------------------------------------------
    // 1. Đăng nhập
    // -----------------------------------------------------------------------
    const playerLogin = await step('1a. Đăng nhập người chơi (player@sportlink.vn)', async () => {
      player = await login('player@sportlink.vn');
      return `user_id=${player.user?.id}, role=${player.user?.role}`;
    });

    const ownerLogin = await step('1b. Đăng nhập chủ sân (owner@sportlink.vn)', async () => {
      owner = await login('owner@sportlink.vn');
      return `user_id=${owner.user?.id}, role=${owner.user?.role}`;
    });

    if (!playerLogin.ok || !ownerLogin.ok) {
      console.log('\n⛔ Không đăng nhập được nên dừng luồng kiểm thử.');
      return;
    }

    // -----------------------------------------------------------------------
    // 2. Danh sách sân + chọn 1 sân ACTIVE thuộc chủ sân đang đăng nhập
    // -----------------------------------------------------------------------
    await step('2. Lấy danh sách sân (GET /courts)', async () => {
      const res = await call('GET', '/courts');
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const courts = Array.isArray(res.body?.data) ? res.body.data : [];
      expect(courts.length > 0, 'Danh sách sân rỗng');

      const active = courts.filter((c) => (c.status || 'ACTIVE').toUpperCase() === 'ACTIVE');
      expect(active.length > 0, 'Không có sân ACTIVE nào');

      testCourt =
        active.find((c) => Number(c.owner_id) === Number(owner.user.id)) || active[0];

      // Nếu sân chọn không thuộc owner@sportlink.vn thì đăng nhập đúng chủ sân của sân đó
      if (Number(testCourt.owner_id) !== Number(owner.user.id)) {
        const ownerRow = await pool
          .request()
          .input('ownerId', testCourt.owner_id)
          .query('SELECT email FROM users WHERE user_id = @ownerId');
        const ownerEmail = ownerRow.recordset[0]?.email;
        expect(ownerEmail, `Không tìm thấy email chủ sân của sân #${testCourt.court_id}`);
        owner = await login(ownerEmail);
      }

      return `sân #${testCourt.court_id} "${testCourt.court_name}", chủ sân user_id=${testCourt.owner_id}`;
    });

    if (!testCourt) {
      console.log('\n⛔ Không chọn được sân để kiểm thử.');
      return;
    }

    const courtId = testCourt.court_id;

    // -----------------------------------------------------------------------
    // 3. Lịch trống/đã đặt trước khi đặt + chọn khung giờ trống
    // -----------------------------------------------------------------------
    await step('3. Xem lịch sân trước khi đặt (GET /bookings/availability)', async () => {
      const data = await getAvailability(courtId, testDate);
      expect(Array.isArray(data.bookedSlots), 'Thiếu mảng bookedSlots');
      expect(Array.isArray(data.maintenanceSlots), 'Thiếu mảng maintenanceSlots');

      slot = findFreeSlot(data, 90, 8 * 60, 21 * 60);
      expect(slot, `Không còn khung 1.5 giờ trống ngày ${testDate} để test`);
      return `bookedSlots=${data.bookedSlots.length}, maintenanceSlots=${data.maintenanceSlots.length}, chọn ${slot.start}-${slot.end}`;
    });

    if (!slot) {
      console.log('\n⛔ Không còn khung giờ trống để kiểm thử.');
      return;
    }

    // -----------------------------------------------------------------------
    // 4. Báo giá 1 khung giờ
    // -----------------------------------------------------------------------
    await step('4. Báo giá khung giờ (POST /bookings/quote)', async () => {
      const res = await call('POST', '/bookings/quote', {
        token: player.token,
        body: { courtId, bookingDate: testDate, startTime: slot.start, endTime: slot.end },
      });
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const q = res.body?.data;
      expect(q, 'Không có data báo giá');
      expect(q.isAvailable === true, `Báo giá báo không khả dụng: ${q.conflictReason}`);
      expect(Number(q.totalPrice) > 0, `Tổng tiền không hợp lệ: ${q.totalPrice}`);
      return `giá=${Number(q.totalPrice).toLocaleString('vi-VN')}đ, khả dụng=${q.isAvailable}`;
    });

    // -----------------------------------------------------------------------
    // 5. Báo giá giỏ đặt sân
    // -----------------------------------------------------------------------
    await step('5. Báo giá giỏ đặt sân (POST /bookings/cart/quote)', async () => {
      const res = await call('POST', '/bookings/cart/quote', {
        token: player.token,
        body: {
          items: [{ courtId, bookingDate: testDate, startTime: slot.start, endTime: slot.end }],
        },
      });
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const q = res.body?.data;
      expect(q, 'Không có data báo giá giỏ');
      expect(q.allAvailable === true, `Giỏ báo không khả dụng: ${q.conflictCount} mục trùng`);
      return `tổng=${Number(q.totalCartPrice).toLocaleString('vi-VN')}đ, allAvailable=${q.allAvailable}`;
    });

    // -----------------------------------------------------------------------
    // 6. Đặt sân từ giỏ
    // -----------------------------------------------------------------------
    const checkout = await step('6. Đặt sân từ giỏ (POST /bookings/cart/checkout)', async () => {
      const res = await call('POST', '/bookings/cart/checkout', {
        token: player.token,
        body: {
          items: [{ courtId, bookingDate: testDate, startTime: slot.start, endTime: slot.end }],
          customerName: player.user?.full_name,
          customerPhone: player.user?.phone,
          customerEmail: player.user?.email,
        },
      });
      expect(res.status === 201, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const data = res.body?.data;
      expect(data, 'Không có data đơn vừa tạo');
      expect(Number(data.totalBookings) === 1, `Số đơn tạo được = ${data.totalBookings}`);
      const booking = data.bookings?.[0];
      expect(booking?.booking_id, 'Đơn vừa tạo không có booking_id');
      createdBookingIds.push(booking.booking_id);
      return `đơn #${booking.booking_id}, trạng thái=${booking.status}, giá=${Number(
        booking.total_price
      ).toLocaleString('vi-VN')}đ`;
    });

    const newBookingId = checkout.ok ? checkout.value.match(/#(\d+)/)?.[1] : null;

    // -----------------------------------------------------------------------
    // 7. Sân vừa đặt phải hiện trong lịch "đã có người đặt"
    // -----------------------------------------------------------------------
    await step('7. Sân vừa đặt hiện trong lịch đã đặt (availability.bookedSlots)', async () => {
      expect(newBookingId, 'Không có booking_id từ bước 6 để kiểm tra');
      const data = await getAvailability(courtId, testDate);
      const slots = data.bookedSlots || [];
      const found = slots.find((s) => Number(s.bookingId) === Number(newBookingId));
      expect(
        found,
        `Không thấy đơn #${newBookingId} trong bookedSlots. Danh sách hiện tại: ${JSON.stringify(slots)}`
      );
      expect(
        found.startTime === slot.start && found.endTime === slot.end,
        `Sai khung giờ hiển thị: ${found.startTime}-${found.endTime}`
      );
      return `bookedSlots có đơn #${newBookingId} (${found.startTime}-${found.endTime}, ${found.status})`;
    });

    // -----------------------------------------------------------------------
    // 8. Đơn hiện trong "Đơn đặt sân của tôi"
    // -----------------------------------------------------------------------
    await step('8. Đơn hiện trong danh sách của người chơi (GET /bookings)', async () => {
      expect(newBookingId, 'Không có booking_id từ bước 6 để kiểm tra');
      const res = await call('GET', '/bookings', { token: player.token });
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const list = Array.isArray(res.body?.data) ? res.body.data : [];
      const found = list.find((b) => Number(b.booking_id) === Number(newBookingId));
      expect(found, `Không thấy đơn #${newBookingId} trong danh sách đơn của người chơi`);
      expect(found.court_name, 'Đơn thiếu court_name để hiển thị');
      expect(found.booking_date === testDate, `Sai ngày hiển thị: ${found.booking_date}`);
      expect(found.start_time === slot.start, `Sai giờ bắt đầu hiển thị: ${found.start_time}`);
      return `đơn #${newBookingId} — ${found.court_name}, ${found.booking_date} ${found.start_time}-${found.end_time}, ${found.status}`;
    });

    // -----------------------------------------------------------------------
    // 9. Đơn hiện trong lịch sân của chủ sân
    // -----------------------------------------------------------------------
    await step('9. Đơn hiện trong lịch sân của chủ sân (GET /bookings/schedule)', async () => {
      expect(newBookingId, 'Không có booking_id từ bước 6 để kiểm tra');
      const res = await call(
        'GET',
        `/bookings/schedule?startDate=${testDate}&endDate=${testDate}`,
        { token: owner.token }
      );
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const data = res.body?.data;
      expect(data, 'Không có data lịch sân');
      expect(Array.isArray(data.bookings), 'Thiếu mảng bookings trong lịch sân');
      const found = data.bookings.find((b) => Number(b.bookingId) === Number(newBookingId));
      expect(found, `Không thấy đơn #${newBookingId} trong lịch sân của chủ sân`);
      expect(found.courtId === courtId, `Sai sân trong lịch: ${found.courtId}`);
      expect(found.startTime === slot.start, `Sai giờ trong lịch: ${found.startTime}`);
      return `lịch sân có đơn #${newBookingId} — ${found.courtName}, ${found.bookingDate} ${found.startTime}-${found.endTime}, ${found.status}`;
    });

    // -----------------------------------------------------------------------
    // 10. Đơn hiện trong danh sách đơn của chủ sân
    // -----------------------------------------------------------------------
    await step('10. Đơn hiện trong danh sách đơn của chủ sân (GET /bookings)', async () => {
      expect(newBookingId, 'Không có booking_id từ bước 6 để kiểm tra');
      const res = await call('GET', '/bookings', { token: owner.token });
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const list = Array.isArray(res.body?.data) ? res.body.data : [];
      const found = list.find((b) => Number(b.booking_id) === Number(newBookingId));
      expect(found, `Không thấy đơn #${newBookingId} trong danh sách đơn của chủ sân`);
      return `đơn #${newBookingId} — ${found.player_name}, ${found.status}, ${found.payment_status}`;
    });

    // -----------------------------------------------------------------------
    // 11. Đặt trùng khung giờ phải bị chặn 409
    // -----------------------------------------------------------------------
    await step('11. Đặt trùng khung giờ bị chặn (HTTP 409)', async () => {
      const res = await call('POST', '/bookings/cart/checkout', {
        token: player.token,
        body: {
          items: [{ courtId, bookingDate: testDate, startTime: slot.start, endTime: slot.end }],
        },
      });
      expect(res.status === 409, `Mong đợi HTTP 409 nhưng nhận HTTP ${res.status} — ${res.body?.message || ''}`);
      return `HTTP 409 — ${res.body?.message || ''}`;
    });

    // -----------------------------------------------------------------------
    // 12. Chủ sân tạo đơn tại quầy + kiểm tra hiển thị
    // -----------------------------------------------------------------------
    await step('12a. Chủ sân tạo đơn tại quầy (POST /bookings)', async () => {
      const avail = await getAvailability(courtId, testDate);
      walkInSlot = findFreeSlot(avail, 60, 12 * 60, 20 * 60);
      expect(walkInSlot, `Không còn khung 1 giờ trống ngày ${testDate} để test đơn tại quầy`);

      const res = await call('POST', '/bookings', {
        token: owner.token,
        body: {
          courtId,
          bookingDate: testDate,
          startTime: walkInSlot.start,
          endTime: walkInSlot.end,
          status: 'CONFIRMED',
          customerName: 'Khách Kiểm Thử Tại Quầy',
          customerPhone: WALK_IN_PHONE,
        },
      });
      expect(res.status === 201, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const booking = res.body?.data;
      expect(booking?.booking_id, 'Đơn tại quầy không có booking_id');
      createdBookingIds.push(booking.booking_id);
      return `đơn #${booking.booking_id} (${walkInSlot.start}-${walkInSlot.end}), trạng thái=${booking.status}`;
    });

    await step('12b. Đơn tại quầy hiện trong lịch đã đặt của sân', async () => {
      expect(walkInSlot, 'Bước 12a không tạo được đơn tại quầy');
      const data = await getAvailability(courtId, testDate);
      const slots = data.bookedSlots || [];
      const found = slots.find(
        (s) => s.startTime === walkInSlot.start && s.endTime === walkInSlot.end
      );
      expect(
        found,
        `Không thấy khung ${walkInSlot.start}-${walkInSlot.end} trong bookedSlots. Hiện tại: ${JSON.stringify(slots)}`
      );
      return `bookedSlots có ${found.startTime}-${found.endTime} (${found.status})`;
    });

    await step('12c. Đơn tại quầy hiện trong lịch sân của chủ sân', async () => {
      expect(walkInSlot, 'Bước 12a không tạo được đơn tại quầy');
      const res = await call(
        'GET',
        `/bookings/schedule?startDate=${testDate}&endDate=${testDate}`,
        { token: owner.token }
      );
      expect(res.status === 200, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const bookings = res.body?.data?.bookings || [];
      const found = bookings.find(
        (b) => b.startTime === walkInSlot.start && b.endTime === walkInSlot.end
      );
      expect(
        found,
        `Không thấy khung ${walkInSlot.start}-${walkInSlot.end} trong lịch sân. Hiện tại: ${JSON.stringify(
          bookings.map((b) => `${b.startTime}-${b.endTime}`)
        )}`
      );
      return `lịch sân có ${found.startTime}-${found.endTime}, khách=${found.playerName}`;
    });

    // -----------------------------------------------------------------------
    // 13. Đặt sân cho HÔM NAY (ngày mặc định của giao diện)
    // -----------------------------------------------------------------------
    await step('13. Đặt sân cho hôm nay & hiển thị lại (ngày mặc định của giao diện)', async () => {
      const avail = await getAvailability(courtId, today);
      const earliest = Math.max(6 * 60, Math.ceil((nowMin + 60) / 30) * 30);
      todaySlot = findFreeSlot(avail, 60, earliest, 22 * 60);
      if (!todaySlot) {
        return `Bỏ qua: hôm nay không còn khung 1 giờ trống sau ${Math.floor(earliest / 60)}:${pad(earliest % 60)}`;
      }

      const res = await call('POST', '/bookings/cart/checkout', {
        token: player.token,
        body: {
          items: [
            { courtId, bookingDate: today, startTime: todaySlot.start, endTime: todaySlot.end },
          ],
        },
      });
      expect(res.status === 201, `HTTP ${res.status} — ${res.body?.message || ''}`);
      const booking = res.body?.data?.bookings?.[0];
      expect(booking?.booking_id, 'Đơn hôm nay không có booking_id');
      createdBookingIds.push(booking.booking_id);

      const after = await getAvailability(courtId, today);
      const found = (after.bookedSlots || []).find(
        (s) => Number(s.bookingId) === Number(booking.booking_id)
      );
      expect(
        found,
        `Đơn #${booking.booking_id} hôm nay không hiện trong bookedSlots: ${JSON.stringify(
          after.bookedSlots
        )}`
      );
      return `đơn #${booking.booking_id} hôm nay ${todaySlot.start}-${todaySlot.end}, đã hiện trong lịch đã đặt`;
    });

    // -----------------------------------------------------------------------
    // 14. Kiểm tra trực tiếp trong DB
    // -----------------------------------------------------------------------
    await step('14. Bản ghi đơn tồn tại trong DB', async () => {
      expect(createdBookingIds.length > 0, 'Không có đơn nào được tạo');
      const placeholders = createdBookingIds.map((_, i) => `@id${i}`).join(',');
      const req = pool.request();
      createdBookingIds.forEach((id, i) => req.input(`id${i}`, id));
      const res = await req.query(`
        SELECT booking_id, status, start_time, end_time
        FROM bookings
        WHERE booking_id IN (${placeholders})
        ORDER BY booking_id ASC
      `);
      expect(
        res.recordset.length === createdBookingIds.length,
        `DB chỉ có ${res.recordset.length}/${createdBookingIds.length} đơn vừa tạo`
      );
      const hhmm = (v) => {
        if (v instanceof Date) {
          return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
        }
        return String(v).slice(0, 5);
      };
      return res.recordset
        .map((r) => `#${r.booking_id} ${hhmm(r.start_time)}-${hhmm(r.end_time)} ${r.status}`)
        .join(' | ');
    });
  } finally {
    // Chỉ dọn đúng các đơn do script này tạo ra
    try {
      if (createdBookingIds.length > 0) {
        const placeholders = createdBookingIds.map((_, i) => `@id${i}`).join(',');
        const req = pool.request();
        createdBookingIds.forEach((id, i) => req.input(`id${i}`, id));
        await req.query(`
          DELETE FROM transactions WHERE booking_id IN (${placeholders});
          DELETE FROM bookings WHERE booking_id IN (${placeholders});
        `);
      }
      await pool
        .request()
        .input('phone', WALK_IN_PHONE)
        .query(`
          DELETE FROM customers
          WHERE phone = @phone
            AND NOT EXISTS (SELECT 1 FROM bookings WHERE customer_id = customers.customer_id)
        `);
    } catch (err) {
      console.log(`⚠️  Không dọn được dữ liệu test: ${err.message}`);
    }

    const passed = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok);
    console.log('-------------------------------------------------------------------------');
    console.log(`📊 KẾT QUẢ: ${passed}/${results.length} bước PASS, ${failed.length} bước FAIL`);
    if (failed.length > 0) {
      console.log('❌ CÁC BƯỚC ĐANG LỖI:');
      failed.forEach((f, i) => console.log(`   ${i + 1}. ${f.name}\n      → ${f.detail}`));
    }
    console.log('=========================================================================');
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Lỗi khi chạy luồng kiểm thử đặt sân:', err);
    process.exit(1);
  });
