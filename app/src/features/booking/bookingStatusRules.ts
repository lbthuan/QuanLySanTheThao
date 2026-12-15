/**
 * Quy tắc chuyển trạng thái đơn đặt sân theo thời gian thực dành cho vai trò quản lý (Chủ sân / Nhân viên):
 * 1. PLAYING (Đang chơi): thời gian thực nằm trong khung giờ đặt sân [slotStart, slotEnd).
 * 2. CHECKED-IN (Đã check-in): được check-in trước tối đa 30 phút so với giờ bắt đầu và trước khi hết giờ [slotStart - 30p, slotEnd).
 * 3. NO-SHOW (Khách không đến): chỉ được đánh dấu sau khi hết giờ đặt sân (now >= slotEnd).
 */

export const CHECKIN_EARLY_WINDOW_MINUTES = 30;

export interface BookingSlotTiming {
  bookingDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}

export interface BookingStatusTransitionRules {
  canCheckIn: boolean;
  checkInReason: string | null;
  checkInShortHint: string | null;
  canStartPlaying: boolean;
  playingReason: string | null;
  playingShortHint: string | null;
  canMarkNoShow: boolean;
  noShowReason: string | null;
  noShowShortHint: string | null;
  slotStart: Date;
  slotEnd: Date;
  earliestCheckIn: Date;
}

export function parseLocalSlotDateTime(
  bookingDate: string,
  timeStr: string,
): Date {
  const datePart = String(bookingDate || "").slice(0, 10);
  const timeMatch = String(timeStr || "00:00").match(/(\d{2}:\d{2})/);
  const timePart = timeMatch ? timeMatch[1] : "00:00";

  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  return new Date(
    year || 1970,
    (month || 1) - 1,
    day || 1,
    hour || 0,
    minute || 0,
    0,
    0,
  );
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatClock(dt: Date): string {
  return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

function formatShortDate(dt: Date): string {
  return `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

function formatFullDate(dt: Date): string {
  return `${formatShortDate(dt)}/${dt.getFullYear()}`;
}

function formatClockOrDate(dt: Date, now: Date): string {
  if (isSameLocalDay(dt, now)) {
    return formatClock(dt);
  }
  return `${formatClock(dt)} ${formatShortDate(dt)}`;
}

export function getBookingStatusTransitionRules(
  slot: BookingSlotTiming,
  now: Date = new Date(),
): BookingStatusTransitionRules {
  const slotStart = parseLocalSlotDateTime(slot.bookingDate, slot.startTime);
  const slotEnd = parseLocalSlotDateTime(slot.bookingDate, slot.endTime);
  const earliestCheckIn = new Date(
    slotStart.getTime() - CHECKIN_EARLY_WINDOW_MINUTES * 60 * 1000,
  );

  const nowMs = now.getTime();
  const startMs = slotStart.getTime();
  const endMs = slotEnd.getTime();
  const earliestMs = earliestCheckIn.getTime();

  const startLabel = formatClock(slotStart);
  const endLabel = formatClock(slotEnd);
  const dateLabel = formatFullDate(slotStart);

  // Ý 2: Check-in trước nhiều nhất 30 phút và trước khi hết giờ đặt sân
  let canCheckIn = false;
  let checkInReason: string | null = null;
  let checkInShortHint: string | null = null;

  if (nowMs < earliestMs) {
    checkInShortHint = `Mở từ ${formatClockOrDate(earliestCheckIn, now)}`;
    checkInReason = `Chỉ được Check-in trước tối đa ${CHECKIN_EARLY_WINDOW_MINUTES} phút so với giờ chơi (mở từ ${formatClock(earliestCheckIn)} ngày ${formatFullDate(earliestCheckIn)}).`;
  } else if (nowMs >= endMs) {
    checkInShortHint = "Đã hết giờ";
    checkInReason = `Khung giờ đặt sân (${startLabel} - ${endLabel} ngày ${dateLabel}) đã kết thúc.`;
  } else {
    canCheckIn = true;
  }

  // Ý 1: Đang chơi chỉ được chuyển khi thời gian thực trùng khung giờ đặt sân
  let canStartPlaying = false;
  let playingReason: string | null = null;
  let playingShortHint: string | null = null;

  if (nowMs < startMs) {
    playingShortHint = `Mở lúc ${formatClockOrDate(slotStart, now)}`;
    playingReason = `Chỉ được chuyển sang Đang chơi khi thời gian thực trùng khung giờ đặt sân (${startLabel} - ${endLabel} ngày ${dateLabel}).`;
  } else if (nowMs >= endMs) {
    playingShortHint = "Đã hết giờ";
    playingReason = `Khung giờ chơi (${startLabel} - ${endLabel} ngày ${dateLabel}) đã kết thúc.`;
  } else {
    canStartPlaying = true;
  }

  // Ý 3: Khách không đến chỉ được chuyển sau khi hết giờ đặt sân
  let canMarkNoShow = false;
  let noShowReason: string | null = null;
  let noShowShortHint: string | null = null;

  if (nowMs < endMs) {
    noShowShortHint = `Mở sau ${formatClockOrDate(slotEnd, now)}`;
    noShowReason = `Chỉ được chuyển sang Khách không đến sau khi hết giờ đặt sân (từ ${formatClock(slotEnd)} ngày ${formatFullDate(slotEnd)}).`;
  } else {
    canMarkNoShow = true;
  }

  return {
    canCheckIn,
    checkInReason,
    checkInShortHint,
    canStartPlaying,
    playingReason,
    playingShortHint,
    canMarkNoShow,
    noShowReason,
    noShowShortHint,
    slotStart,
    slotEnd,
    earliestCheckIn,
  };
}
