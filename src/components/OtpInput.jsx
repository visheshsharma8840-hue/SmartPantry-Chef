import React, { useRef } from 'react';

export default function OtpInput({ value = '', onChange, hasError = false, disabled = false }) {
  const inputRefs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const focusBox = (index) => {
    const clamped = Math.max(0, Math.min(5, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const handleChange = (index, rawVal) => {
    if (disabled) return;
    const onlyDigits = rawVal.replace(/\D/g, '');
    if (!onlyDigits) {
      const next = [...digits];
      next[index] = '';
      onChange(next.join(''));
      return;
    }

    // Handle multi-digit paste or fast typing
    const next = [...digits];
    let cursor = index;
    for (const ch of onlyDigits) {
      if (cursor > 5) break;
      next[cursor] = ch;
      cursor += 1;
    }
    onChange(next.join(''));
    focusBox(Math.min(5, cursor));
  };

  const handleKeyDown = (index, e) => {
    if (disabled) return;
    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        e.preventDefault();
        const next = [...digits];
        next[index - 1] = '';
        onChange(next.join(''));
        focusBox(index - 1);
      } else {
        const next = [...digits];
        next[index] = '';
        onChange(next.join(''));
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      focusBox(index - 1);
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (e) => {
    if (disabled) return;
    e.preventDefault();
    const pasted = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    onChange(pasted.padEnd(6, '').slice(0, 6));
    focusBox(Math.min(5, pasted.length));
  };

  return (
    <div
      className={`flex items-center justify-center gap-2 sm:gap-3 ${hasError ? 'animate-shake' : ''}`}
      onPaste={handlePaste}
    >
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => (inputRefs.current[idx] = el)}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          aria-label={`OTP digit ${idx + 1}`}
          className={`w-11 h-14 sm:w-12 sm:h-14 text-center text-xl font-extrabold font-mono-num rounded-2xl border backdrop-blur-md transition-all focus:outline-none ${
            hasError
              ? 'bg-rose-950/50 border-rose-400 text-rose-200 focus:ring-2 focus:ring-rose-500/40'
              : digit
              ? 'bg-[#0B0F0E]/85 border-emerald-400/70 text-[#F3F7F5] shadow-emerald-glow focus:border-emerald-300 focus:ring-2 focus:ring-emerald-500/30'
              : 'bg-[#0B0F0E]/65 border-white/15 text-[#F3F7F5] focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/25'
          }`}
        />
      ))}
    </div>
  );
}
