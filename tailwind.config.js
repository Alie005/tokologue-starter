/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  future: {
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
      colors: {
        ink: '#20241f',
        muted: '#747a70',
        canvas: '#f8f7f4',
        line: '#e9e8e2',
        brand: {
          DEFAULT: '#315c49',
          dark: '#244536',
          soft: '#eaf1ec',
        },
        accent: '#e7a85b',
      },
      boxShadow: {
        soft: '0 12px 36px rgba(32, 36, 31, 0.06)',
      },
      keyframes: {
        'tk-pulse': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.55' },
        },
        'tk-slide': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(300%)' },
        },
        'toast-in': {
          '0%': { opacity: '0', transform: 'translateY(-8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'tk-pulse': 'tk-pulse 1.4s ease-in-out infinite',
        'tk-slide': 'tk-slide 1.2s ease-in-out infinite',
        'toast-in': 'toast-in 150ms ease-out',
      },
    },
  },
  plugins: [],
}
