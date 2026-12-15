/**
 * Bảng đầu số 3 chữ số chính thức của các nhà mạng di động Việt Nam (đồng bộ với Backend).
 */
export const VN_MOBILE_PREFIX_CARRIERS: Readonly<Record<string, string>> = {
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
};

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

export interface PhoneValidationResult {
  valid: boolean;
  normalized: string;
  carrier: string | null;
  message: string | null;
}

export function normalizeVietnamPhone(rawPhone?: string | null): string {
  if (!rawPhone) return '';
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

function hasSequentialDigitRun(digits: string, runLength = 7): boolean {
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

function isFakeOrSamplePattern(normalized: string): boolean {
  if (BLACKLISTED_SAMPLE_PHONES.has(normalized)) return true;
  if (/(\d)\1{5,}/.test(normalized)) return true;
  if (hasSequentialDigitRun(normalized.slice(1), 7)) return true;
  if (/(\d\d)\1{3}$/.test(normalized)) return true;
  return false;
}

export function validateRealVietnamPhone(
  rawPhone?: string | null,
  options: { required?: boolean } = {}
): PhoneValidationResult {
  const { required = true } = options;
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
      message: 'Số điện thoại chỉ được chứa chữ số (ví dụ: 0987654312 hoặc +84987654312).',
    };
  }

  if (/^02\d{8,9}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      carrier: null,
      message: 'Vui lòng sử dụng số điện thoại di động 10 chữ số (không dùng số máy bàn cố định).',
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
  const subBlockInvalid =
    (prefix === '055' && normalized[3] !== '9') ||
    (prefix === '052' && !['2', '3', '8'].includes(normalized[3])) ||
    (prefix === '089' && !['6', '7', '8', '9'].includes(normalized[3])) ||
    (prefix === '099' && normalized[3] === '2');

  if (!carrier || subBlockInvalid) {
    return {
      valid: false,
      normalized,
      carrier: null,
      message:
        'Đầu số không thuộc dải số di động Việt Nam đang hoạt động (Viettel, MobiFone, VinaPhone, Vietnamobile, Gmobile, Wintel, Itelecom).',
    };
  }

  if (isFakeOrSamplePattern(normalized)) {
    return {
      valid: false,
      normalized,
      carrier,
      message:
        'Số điện thoại có dấu hiệu là số mẫu hoặc số ảo không có thực. Vui lòng nhập số điện thoại thật đang sử dụng.',
    };
  }

  return {
    valid: true,
    normalized,
    carrier,
    message: null,
  };
}
