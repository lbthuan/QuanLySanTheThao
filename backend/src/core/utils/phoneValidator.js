import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { AppError } from '../errors/AppError.js';

/**
 * Bảng đầu số 3 chữ số chính thức của các nhà mạng di động Việt Nam (theo quy hoạch Bộ TT&TT).
 */
export const VN_MOBILE_PREFIX_CARRIERS = Object.freeze({
  // Viettel
  '032': 'Viettel',
  '033': 'Viettel',
  '034': 'Viettel',
  '035': 'Viettel',
  '036': 'Viettel',
  '037': 'Viettel',
  '038': 'Viettel',
  '039': 'Viettel',
  '086': 'Viettel',
  '096': 'Viettel',
  '097': 'Viettel',
  '098': 'Viettel',
  // MobiFone
  '070': 'MobiFone',
  '076': 'MobiFone',
  '077': 'MobiFone',
  '078': 'MobiFone',
  '079': 'MobiFone',
  '089': 'MobiFone',
  '090': 'MobiFone',
  '093': 'MobiFone',
  // VinaPhone
  '081': 'VinaPhone',
  '082': 'VinaPhone',
  '083': 'VinaPhone',
  '084': 'VinaPhone',
  '085': 'VinaPhone',
  '088': 'VinaPhone',
  '091': 'VinaPhone',
  '094': 'VinaPhone',
  // Vietnamobile
  '052': 'Vietnamobile',
  '056': 'Vietnamobile',
  '058': 'Vietnamobile',
  '092': 'Vietnamobile',
  // Gmobile
  '059': 'Gmobile',
  '099': 'Gmobile',
  // Wintel / Itelecom (MVNO)
  '055': 'Wintel',
  '087': 'Itelecom',
});

const BLACKLISTED_SAMPLE_PHONES = new Set([
  '0912345678',
  '0987654321',
  '0901234567',
  '0909123456',
  '0912345679',
  '0934567890',
  '0345678901',
  '0909090909',
  '0989898989',
  '0912121212',
]);

/**
 * Chuẩn hóa số điện thoại Việt Nam về dạng 10 chữ số bắt đầu bằng 0 (0XXXXXXXXX).
 * Chỉ loại bỏ các ký tự phân tách hợp lệ (khoảng trắng, gạch ngang, dấu chấm, ngoặc đơn).
 * @param {string | null | undefined} rawPhone
 * @returns {string}
 */
export function normalizeVietnamPhone(rawPhone) {
  if (rawPhone === undefined || rawPhone === null) return '';
  let cleaned = String(rawPhone).trim().replace(/[\s.\-()]/g, '');
  if (!cleaned) return '';

  if (cleaned.startsWith('+840') && cleaned.length === 13) {
    cleaned = '0' + cleaned.slice(4);
  } else if (cleaned.startsWith('+84')) {
    cleaned = '0' + cleaned.slice(3);
  } else if (cleaned.startsWith('84') && cleaned.length === 11 && /^[35789]/.test(cleaned[2])) {
    cleaned = '0' + cleaned.slice(2);
  }

  return cleaned;
}

/**
 * Kiểm tra xem chuỗi số có chứa ít nhất `runLength` chữ số tăng liên tiếp (+1) hoặc giảm liên tiếp (-1) hay không.
 * @param {string} digits
 * @param {number} runLength
 * @returns {boolean}
 */
function hasSequentialDigitRun(digits, runLength = 7) {
  if (!digits || digits.length < runLength) return false;
  let asc = 1;
  let desc = 1;
  for (let i = 1; i < digits.length; i++) {
    const diff = digits.charCodeAt(i) - digits.charCodeAt(i - 1);
    asc = diff === 1 ? asc + 1 : 1;
    desc = diff === -1 ? desc + 1 : 1;
    if (asc >= runLength || desc >= runLength) {
      return true;
    }
  }
  return false;
}

/**
 * Kiểm tra các dấu hiệu số điện thoại ảo / số mẫu / số rác thường bị nhập giả khi đăng ký.
 * @param {string} normalized - Chuỗi 10 chữ số 0XXXXXXXXX
 * @returns {boolean} true nếu bị phát hiện là số giả/mẫu
 */
function isFakeOrSamplePattern(normalized) {
  if (BLACKLISTED_SAMPLE_PHONES.has(normalized)) return true;

  // Chặn 6 chữ số giống hệt nhau liên tiếp trở lên (vd: 0900000000, 0988888888, 0399999999)
  if (/(\d)\1{5,}/.test(normalized)) return true;

  // Chặn 7 chữ số tiến hoặc lùi liên tiếp trong phần số sau chữ số 0 đầu (vd: 0912345678, 0987654321, 0312345678)
  if (hasSequentialDigitRun(normalized.slice(1), 7)) return true;

  // Chặn mẫu lặp cặp 2 chữ số đơn điệu ở 8 số cuối (vd: 0909090909, 0923232323)
  if (/(\d\d)\1{3}$/.test(normalized)) return true;

  return false;
}

/**
 * Kiểm tra toàn diện số điện thoại di động Việt Nam thật.
 * @param {string | null | undefined} rawPhone
 * @param {{ required?: boolean }} options
 * @returns {{ valid: boolean, normalized: string, carrier: string | null, message: string | null }}
 */
export function validateRealVietnamPhone(rawPhone, { required = true } = {}) {
  const normalized = normalizeVietnamPhone(rawPhone);

  if (!normalized) {
    if (!required) {
      return { valid: true, normalized: '', carrier: null, message: null };
    }
    return {
      valid: false,
      normalized: '',
      carrier: null,
      message: 'Vui lòng nhập số điện thoại di động của bạn.',
    };
  }

  if (!/^\d+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      carrier: null,
      message: 'Số điện thoại chỉ được chứa chữ số (hỗ trợ định dạng 09xxxxxxxx hoặc +849xxxxxxxx).',
    };
  }

  if (/^02\d{8,9}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      carrier: null,
      message: 'Vui lòng sử dụng số điện thoại di động 10 chữ số (không dùng số điện thoại bàn cố định).',
    };
  }

  if (!/^0\d{9}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      carrier: null,
      message: 'Số điện thoại di động Việt Nam phải gồm đúng 10 chữ số (ví dụ: 0987654312).',
    };
  }

  const prefix = normalized.slice(0, 3);
  const carrier = VN_MOBILE_PREFIX_CARRIERS[prefix] || null;
  const parsed = parsePhoneNumberFromString(normalized, 'VN');

  if (!carrier || !parsed || !parsed.isValid() || parsed.getType() !== 'MOBILE') {
    return {
      valid: false,
      normalized,
      carrier: null,
      message:
        'Đầu số điện thoại không thuộc nhà mạng di động Việt Nam đang hoạt động (chỉ chấp nhận đầu số thật của Viettel, MobiFone, VinaPhone, Vietnamobile, Gmobile, Wintel, Itelecom).',
    };
  }

  if (isFakeOrSamplePattern(normalized)) {
    return {
      valid: false,
      normalized,
      carrier,
      message:
        'Số điện thoại có dấu hiệu là số mẫu hoặc số ảo không có thực. Vui lòng nhập số điện thoại thật đang hoạt động của bạn.',
    };
  }

  return {
    valid: true,
    normalized,
    carrier,
    message: null,
  };
}

/**
 * Kiểm tra và ném AppError(400) nếu số điện thoại không phải số di động Việt Nam thật.
 * @param {string | null | undefined} rawPhone
 * @param {{ required?: boolean }} options
 * @returns {{ phone: string, carrier: string | null }}
 */
export function assertRealVietnamPhone(rawPhone, { required = true } = {}) {
  const check = validateRealVietnamPhone(rawPhone, { required });
  if (!check.valid) {
    throw new AppError(check.message, 400);
  }
  return {
    phone: check.normalized,
    carrier: check.carrier,
  };
}
