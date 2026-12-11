/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'accent-green': '#E8B04B', // Night ledger amber accent
        'bg-dark': '#0F1115',
        'sidebar-dark': '#181B21',
      }
    },
  },
  plugins: [],
}
