/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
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
    },
  },
  plugins: [],
}
