import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

// Real photos bundled in public/photos/ (mirrored from backend/photos/)
const FOOD_PHOTOS = [
  {
    id: 'food-1',
    url: '/photos/food-1.jpg',
    category: 'food',
    palette: {
      accentRgb: '234, 128, 68',     // Spiced terracotta copper
      accentSoftRgb: '253, 186, 116',
      accent2Rgb: '217, 95, 45',
      surfaceRgb: '20, 13, 10',      // Deep espresso terracotta glass
      onAccent: '#0B0F0E',
      hex: '#EA8044',
      softHex: '#FDBA74',
      label: 'Warm Terracotta Spice',
    },
  },
  {
    id: 'food-2',
    url: '/photos/food-2.jpg',
    category: 'food',
    palette: {
      accentRgb: '235, 174, 52',     // Golden saffron amber
      accentSoftRgb: '253, 224, 120',
      accent2Rgb: '202, 138, 28',
      surfaceRgb: '19, 15, 9',       // Deep roasted gold glass
      onAccent: '#0B0F0E',
      hex: '#EBAE34',
      softHex: '#FDE078',
      label: 'Golden Saffron',
    },
  },
  {
    id: 'food-3',
    url: '/photos/food-3.webp',
    category: 'food',
    palette: {
      accentRgb: '148, 196, 56',     // Fresh herb olive-lime
      accentSoftRgb: '190, 242, 100',
      accent2Rgb: '101, 163, 13',
      surfaceRgb: '13, 17, 10',      // Deep botanical herb glass
      onAccent: '#0B0F0E',
      hex: '#94C438',
      softHex: '#BEF264',
      label: 'Fresh Herb Olive',
    },
  },
  {
    id: 'food-4',
    url: '/photos/food-4.webp',
    category: 'food',
    palette: {
      accentRgb: '224, 118, 72',     // Cinnamon ember coral
      accentSoftRgb: '251, 168, 130',
      accent2Rgb: '185, 82, 48',
      surfaceRgb: '20, 12, 10',      // Deep cinnamon mahogany glass
      onAccent: '#FFFFFF',
      hex: '#E07648',
      softHex: '#FBA882',
      label: 'Cinnamon Ember',
    },
  },
  {
    id: 'food-5',
    url: '/photos/food-5.avif',
    category: 'food',
    palette: {
      accentRgb: '245, 166, 35',     // Vibrant turmeric marigold
      accentSoftRgb: '253, 212, 112',
      accent2Rgb: '214, 118, 16',
      surfaceRgb: '18, 14, 8',       // Deep warm turmeric glass
      onAccent: '#0B0F0E',
      hex: '#F5A623',
      softHex: '#FDD470',
      label: 'Turmeric Gold',
    },
  },
];

const GYM_PHOTOS = [
  {
    id: 'gym-1',
    url: '/photos/gym-1.avif',
    category: 'gym',
    palette: {
      accentRgb: '56, 189, 248',     // Steel-cyan athletic glow
      accentSoftRgb: '125, 211, 252',
      accent2Rgb: '14, 165, 233',
      surfaceRgb: '9, 15, 20',       // Deep moody gym steel glass
      onAccent: '#0B0F0E',
      hex: '#38BDF8',
      softHex: '#7DD3FC',
      label: 'Iron Steel Cyan',
    },
  },
  {
    id: 'gym-2',
    url: '/photos/gym-2.avif',
    category: 'gym',
    palette: {
      accentRgb: '163, 198, 92',     // Brushed olive titanium
      accentSoftRgb: '217, 249, 157',
      accent2Rgb: '132, 169, 64',
      surfaceRgb: '13, 15, 12',      // Smoked iron olive glass
      onAccent: '#0B0F0E',
      hex: '#A3C65C',
      softHex: '#D9F99D',
      label: 'Titanium Olive',
    },
  },
  {
    id: 'gym-3',
    url: '/photos/gym-3.jpg',
    category: 'gym',
    palette: {
      accentRgb: '245, 142, 60',     // Burnished gym bronze
      accentSoftRgb: '253, 194, 128',
      accent2Rgb: '217, 102, 28',
      surfaceRgb: '18, 14, 11',      // Smoked bronze floor glass
      onAccent: '#0B0F0E',
      hex: '#F58E3C',
      softHex: '#FDC280',
      label: 'Burnished Bronze',
    },
  },
];

const ALL_PHOTOS = [...FOOD_PHOTOS, ...GYM_PHOTOS];

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
      default:
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function extractDynamicPaletteFromImage(imgEl, fallbackPalette) {
  try {
    const canvas = document.createElement('canvas');
    const size = 48;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallbackPalette;

    ctx.drawImage(imgEl, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    let totalR = 0, totalG = 0, totalB = 0, count = 0;
    let satR = 0, satG = 0, satB = 0, satWeight = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a < 128) continue;
      totalR += r;
      totalG += g;
      totalB += b;
      count += 1;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max - min;
      if (max > 45 && sat > 28) {
        const w = sat * sat;
        satR += r * w;
        satG += g * w;
        satB += b * w;
        satWeight += w;
      }
    }

    if (!count) return fallbackPalette;

    const avgR = Math.round(totalR / count);
    const avgG = Math.round(totalG / count);
    const avgB = Math.round(totalB / count);

    const domR = satWeight > 0 ? Math.round(satR / satWeight) : avgR;
    const domG = satWeight > 0 ? Math.round(satG / satWeight) : avgG;
    const domB = satWeight > 0 ? Math.round(satB / satWeight) : avgB;

    const [h, s] = rgbToHsl(domR, domG, domB);
    // Boost saturation & normalize lightness so UI controls pop vividly
    const accentSat = Math.max(0.55, Math.min(0.88, s < 0.25 ? 0.58 : s * 1.15));
    const [ar, ag, ab] = hslToRgb(h, accentSat, 0.56);
    const [sr, sg, sb] = hslToRgb(h, Math.min(0.92, accentSat + 0.08), 0.74);
    const [d2r, d2g, d2b] = hslToRgb(h, accentSat, 0.44);

    // Rich dark glass surface tinted with the photo's hue
    const [bgH] = rgbToHsl(avgR, avgG, avgB);
    const [surfR, surfG, surfB] = hslToRgb(bgH, Math.min(0.36, accentSat * 0.45), 0.075);

    const luminance = (0.299 * ar + 0.587 * ag + 0.114 * ab) / 255;
    const onAccent = luminance > 0.54 ? '#0B0F0E' : '#FFFFFF';

    return {
      accentRgb: `${ar}, ${ag}, ${ab}`,
      accentSoftRgb: `${sr}, ${sg}, ${sb}`,
      accent2Rgb: `${d2r}, ${d2g}, ${d2b}`,
      surfaceRgb: `${surfR}, ${surfG}, ${surfB}`,
      onAccent,
      hex: rgbToHex(ar, ag, ab),
      softHex: rgbToHex(sr, sg, sb),
      label: fallbackPalette?.label || 'Photo Adaptive',
    };
  } catch {
    return fallbackPalette;
  }
}

function applyPaletteToRoot(palette) {
  if (!palette) return;
  const root = document.documentElement;
  root.style.setProperty('--theme-accent-rgb', palette.accentRgb);
  root.style.setProperty('--theme-accent-soft-rgb', palette.accentSoftRgb);
  root.style.setProperty('--theme-accent-2-rgb', palette.accent2Rgb);
  root.style.setProperty('--theme-surface-rgb', palette.surfaceRgb);
  root.style.setProperty('--theme-on-accent', palette.onAccent);
  root.style.setProperty('--theme-accent-hex', palette.hex);
  root.style.setProperty('--theme-accent-soft-hex', palette.softHex);
}

const PhotoThemeContext = createContext(null);

function pickRandomPhoto(pool, excludeId = null) {
  const candidates = pool.filter((p) => p.id !== excludeId);
  const list = candidates.length > 0 ? candidates : pool;
  return list[Math.floor(Math.random() * list.length)];
}

export function PhotoThemeProvider({ variant = 'dashboard', children }) {
  const isGymVariant =
    variant === 'auth' || variant === 'workout-gym' || variant === 'workout-home';
  const targetCategory = isGymVariant ? 'gym' : 'food';

  const [activePhoto, setActivePhoto] = useState(() =>
    pickRandomPhoto(targetCategory === 'gym' ? GYM_PHOTOS : FOOD_PHOTOS)
  );
  const [activePalette, setActivePalette] = useState(() => activePhoto.palette);
  const lastVariantRef = useRef(variant);

  // Pick a fresh random photo from the matching pool whenever view category changes
  useEffect(() => {
    if (lastVariantRef.current !== variant) {
      lastVariantRef.current = variant;
      const pool = targetCategory === 'gym' ? GYM_PHOTOS : FOOD_PHOTOS;
      setActivePhoto((prev) => {
        const next = pickRandomPhoto(pool, prev?.id);
        setActivePalette(next.palette);
        return next;
      });
    }
  }, [variant, targetCategory]);

  // Apply CSS custom properties whenever palette updates
  useEffect(() => {
    applyPaletteToRoot(activePalette);
  }, [activePalette]);

  const shufflePhoto = useCallback(
    (forceCategory = null) => {
      const cat = forceCategory || targetCategory;
      const pool =
        cat === 'all' ? ALL_PHOTOS : cat === 'gym' ? GYM_PHOTOS : FOOD_PHOTOS;
      setActivePhoto((prev) => {
        const next = pickRandomPhoto(pool, prev?.id);
        setActivePalette(next.palette);
        return next;
      });
    },
    [targetCategory]
  );

  const handleImageLoaded = useCallback(
    (imgEl, photo) => {
      if (photo.id === activePhoto?.id) {
        const extracted = extractDynamicPaletteFromImage(imgEl, photo.palette);
        setActivePalette(extracted);
      }
    },
    [activePhoto?.id]
  );

  return (
    <PhotoThemeContext.Provider
      value={{
        activePhoto,
        activePalette,
        shufflePhoto,
        handleImageLoaded,
        allPhotos: ALL_PHOTOS,
        targetCategory,
      }}
    >
      {children}
    </PhotoThemeContext.Provider>
  );
}

export function usePhotoTheme() {
  const ctx = useContext(PhotoThemeContext);
  if (!ctx) {
    return {
      activePhoto: FOOD_PHOTOS[0],
      activePalette: FOOD_PHOTOS[0].palette,
      shufflePhoto: () => {},
      handleImageLoaded: () => {},
      allPhotos: ALL_PHOTOS,
      targetCategory: 'food',
    };
  }
  return ctx;
}
