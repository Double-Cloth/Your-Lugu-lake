/** @type {import("tailwindcss").Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-ui)"],
        display: ["var(--font-display)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        xs: ["12px", "1.5"],
        sm: ["14px", "1.6"],
        base: ["16px", "1.6"],
        lg: ["18px", "1.7"],
        xl: ["20px", "1.7"],
        "2xl": ["24px", "1.8"],
        "3xl": ["28px", "1.8"],
      },
      borderRadius: { lg: "12px" },
      opacity: { 15: "0.15" },
    },
  },
};
