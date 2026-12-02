import React, { useState } from 'react';
import { usePhotoTheme } from '../context/PhotoThemeContext';

export default function ContextualBackdrop() {
  const { activePhoto, activePalette, allPhotos, handleImageLoaded } = usePhotoTheme();
  const [failedUrls, setFailedUrls] = useState({});

  const surfaceRgb = activePalette?.surfaceRgb || '14, 16, 14';
  const accentRgb = activePalette?.accentRgb || '234, 128, 68';
  const accentSoftRgb = activePalette?.accentSoftRgb || '253, 186, 116';

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-[#0B0F0E]"
      aria-hidden="true"
    >
      {allPhotos.map((photo) => {
        const isActive = activePhoto?.id === photo.id;
        const imgFailed = !!failedUrls[photo.url];

        return (
          <div
            key={photo.id}
            className={`absolute inset-0 transition-opacity duration-700 ease-out ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background: `radial-gradient(ellipse at 25% 20%, rgba(${accentRgb}, 0.28) 0%, transparent 60%), linear-gradient(135deg, rgb(${surfaceRgb}) 0%, #090C0B 100%)`,
            }}
          >
            {!imgFailed && (
              <img
                src={photo.url}
                alt=""
                crossOrigin="anonymous"
                onLoad={(e) => handleImageLoaded(e.currentTarget, photo)}
                onError={() =>
                  setFailedUrls((prev) => ({ ...prev, [photo.url]: true }))
                }
                className="w-full h-full object-cover blur-[2px] sm:blur-[3px] scale-[1.03] opacity-90 transition-all duration-700"
              />
            )}
          </div>
        );
      })}

      {/* Balanced translucent scrim: keeps food/gym photography clearly visible while protecting text contrast */}
      <div
        className="absolute inset-0 transition-colors duration-700"
        style={{
          background: `radial-gradient(circle at 50% 35%, rgba(${surfaceRgb}, 0.28) 0%, rgba(${surfaceRgb}, 0.56) 65%, rgba(${surfaceRgb}, 0.72) 100%)`,
        }}
      />

      {/* Dynamic atmospheric photo-extracted color aurora */}
      <div
        className="absolute -top-36 -left-36 w-[540px] h-[540px] rounded-full blur-3xl opacity-45 transition-colors duration-700"
        style={{ background: `rgba(${accentRgb}, 0.35)` }}
      />
      <div
        className="absolute -bottom-36 -right-36 w-[540px] h-[540px] rounded-full blur-3xl opacity-40 transition-colors duration-700"
        style={{ background: `rgba(${accentSoftRgb}, 0.28)` }}
      />
    </div>
  );
}
