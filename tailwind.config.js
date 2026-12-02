/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0F0E',
        forestslate: '#111715',
        copper: {
          400: '#FB923C',
          500: '#F97316',
          600: '#EA580C',
        },
        emerald: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          300: '#6ee7b7',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
          950: '#022c22',
        },
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
      },
      borderColor: {
        'white/12': 'rgba(255, 255, 255, 0.12)',
      },
      boxShadow: {
        'soft': '0 4px 24px -4px rgba(0, 0, 0, 0.45)',
        'glass': '0 12px 40px -8px rgba(0, 0, 0, 0.65)',
        'emerald-glow': '0 0 28px -4px rgba(16, 185, 129, 0.25)',
        'copper-glow': '0 0 28px -4px rgba(249, 115, 22, 0.25)',
      }
    },
  },
  plugins: [],
};
