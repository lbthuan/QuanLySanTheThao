import React, { useEffect, useRef } from 'react';

interface OtpInputProps {
  value: string;
  onChange: (nextOtp: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * Ô nhập mã xác thực OTP 6 chữ số riêng biệt:
 * Hỗ trợ tự động nhảy sang ô kế tiếp, phím Backspace/Mũi tên và dán (Ctrl+V) toàn bộ 6 số.
 */
export default function OtpInput({
  value,
  onChange,
  length = 6,
  disabled = false,
  autoFocus = false,
}: OtpInputProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, idx) => value[idx] || '');

  useEffect(() => {
    if (autoFocus && !disabled) {
      inputRefs.current[0]?.focus();
    }
  }, [autoFocus, disabled]);

  function updateAt(index: number, char: string) {
    const next = [...digits];
    next[index] = char;
    onChange(next.join(''));
  }

  function handleChange(index: number, raw: string) {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      updateAt(index, '');
      return;
    }

    if (clean.length > 1) {
      const next = [...digits];
      for (let i = 0; i < clean.length && index + i < length; i++) {
        next[index + i] = clean[i];
      }
      onChange(next.join(''));
      const focusIdx = Math.min(index + clean.length, length - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    updateAt(index, clean[0]);
    if (index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        e.preventDefault();
        updateAt(index, '');
      } else if (index > 0) {
        e.preventDefault();
        updateAt(index - 1, '');
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < length - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (!pasted) return;
    onChange(pasted);
    const focusIdx = Math.min(pasted.length, length) - 1;
    if (focusIdx >= 0) {
      inputRefs.current[focusIdx]?.focus();
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 sm:gap-2.5">
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={`Chữ số OTP thứ ${idx + 1}`}
          className={`w-full h-12 sm:h-14 rounded-2xl border-2 text-center font-mono text-lg sm:text-xl font-black transition-all focus:outline-none ${
            digit
              ? 'border-blue-600 bg-blue-50/40 text-slate-900'
              : 'border-slate-200 bg-white text-slate-900'
          } focus:border-blue-600 focus:ring-4 focus:ring-blue-100 disabled:opacity-50 disabled:cursor-not-allowed`}
        />
      ))}
    </div>
  );
}
