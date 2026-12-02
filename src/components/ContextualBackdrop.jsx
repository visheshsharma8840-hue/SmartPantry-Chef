import React, { useState } from 'react';

const BACKDROP_CONFIGS = {
  auth: {
    image:
      'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1920&q=75',
    fallbackGradient:
      'radial-gradient(ellipse at 20% 15%, rgba(249, 115, 22, 0.20) 0%, transparent 55%), radial-gradient(ellipse at 85% 85%, rgba(16, 185, 129, 0.18) 0%, transparent 55%), linear-gradient(135deg, #0B0F0E 0%, #121816 55%, #0D1210 100%)',
    scrim: 'rgba(11, 15, 14, 0.78)',
    auroraLeft: 'rgba(249, 115, 22, 0.14)',
    auroraRight: 'rgba(16, 185, 129, 0.12)',
  },
  pantry: {
    image:
      'https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=1920&q=75',
    fallbackGradient:
      'radial-gradient(ellipse at 18% 20%, rgba(16, 185, 129, 0.24) 0%, transparent 55%), radial-gradient(ellipse at 85% 80%, rgba(52, 211, 153, 0.15) 0%, transparent 55%), linear-gradient(135deg, #0A100D 0%, #111A16 60%, #0B0F0E 100%)',
    scrim: 'rgba(10, 16, 13, 0.78)',
    auroraLeft: 'rgba(16, 185, 129, 0.16)',
    auroraRight: 'rgba(52, 211, 153, 0.10)',
  },
  meals: {
    image:
      'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=1920&q=75',
    fallbackGradient:
      'radial-gradient(ellipse at 25% 15%, rgba(16, 185, 129, 0.22) 0%, transparent 55%), radial-gradient(ellipse at 82% 85%, rgba(249, 115, 22, 0.12) 0%, transparent 55%), linear-gradient(135deg, #0A100D 0%, #101815 60%, #0B0F0E 100%)',
    scrim: 'rgba(10, 16, 13, 0.78)',
    auroraLeft: 'rgba(16, 185, 129, 0.16)',
    auroraRight: 'rgba(249, 115, 22, 0.08)',
  },
  'workout-gym': {
    image:
      'https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=1920&q=75',
    fallbackGradient:
      'radial-gradient(ellipse at 20% 20%, rgba(249, 115, 22, 0.24) 0%, transparent 55%), radial-gradient(ellipse at 85% 80%, rgba(234, 88, 12, 0.16) 0%, transparent 55%), linear-gradient(135deg, #0E0C0B 0%, #171311 60%, #0B0F0E 100%)',
    scrim: 'rgba(14, 12, 11, 0.80)',
    auroraLeft: 'rgba(249, 115, 22, 0.18)',
    auroraRight: 'rgba(234, 88, 12, 0.12)',
  },
  'workout-home': {
    image:
      'https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=1920&q=75',
    fallbackGradient:
      'radial-gradient(ellipse at 22% 18%, rgba(249, 115, 22, 0.20) 0%, transparent 55%), radial-gradient(ellipse at 80% 82%, rgba(16, 185, 129, 0.15) 0%, transparent 55%), linear-gradient(135deg, #0D1110 0%, #141917 60%, #0B0F0E 100%)',
    scrim: 'rgba(12, 15, 14, 0.79)',
    auroraLeft: 'rgba(249, 115, 22, 0.15)',
    auroraRight: 'rgba(16, 185, 129, 0.12)',
  },
  dashboard: {
    image:
      'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?auto=format&fit=crop&w=1920&q=75',
    fallbackGradient:
      'radial-gradient(ellipse at 15% 15%, rgba(16, 185, 129, 0.18) 0%, transparent 55%), radial-gradient(ellipse at 85% 85%, rgba(249, 115, 22, 0.16) 0%, transparent 55%), linear-gradient(135deg, #0B0F0E 0%, #111715 55%, #0D1210 100%)',
    scrim: 'rgba(11, 15, 14, 0.80)',
    auroraLeft: 'rgba(16, 185, 129, 0.14)',
    auroraRight: 'rgba(249, 115, 22, 0.12)',
  },
};

export default function ContextualBackdrop({ variant = 'dashboard' }) {
  const [failedImages, setFailedImages] = useState({});
  const activeKey = BACKDROP_CONFIGS[variant] ? variant : 'dashboard';

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-[#0B0F0E]"
      aria-hidden="true"
    >
      {Object.entries(BACKDROP_CONFIGS).map(([key, cfg]) => {
        const isActive = key === activeKey;
        const imgFailed = !!failedImages[key];

        return (
          <div
            key={key}
            className={`absolute inset-0 transition-opacity duration-500 ease-out ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ background: cfg.fallbackGradient }}
          >
            {!imgFailed && (
              <img
                src={cfg.image}
                alt=""
                loading="lazy"
                onError={() => setFailedImages((prev) => ({ ...prev, [key]: true }))}
                className="w-full h-full object-cover blur-[14px] scale-105 opacity-60 transition-transform duration-700"
              />
            )}

            {/* Deep dark gradient scrim for crisp WCAG AA+ readability */}
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(180deg, ${cfg.scrim} 0%, rgba(11, 15, 14, 0.88) 100%)`,
              }}
            />

            {/* Soft dual-accent atmospheric aurora glow */}
            <div
              className="absolute -top-32 -left-32 w-[520px] h-[520px] rounded-full blur-3xl opacity-70"
              style={{ background: cfg.auroraLeft }}
            />
            <div
              className="absolute -bottom-32 -right-32 w-[520px] h-[520px] rounded-full blur-3xl opacity-70"
              style={{ background: cfg.auroraRight }}
            />
          </div>
        );
      })}
    </div>
  );
}
