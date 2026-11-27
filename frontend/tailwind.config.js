/** @type {import('tailwindcss').Config} */

// OKLCH 明亮色彩方案
// L = 亮度 (0~1)，C = 色度 (0~0.3)，H = 色相 (0~360)
const oklch = (l, c, h) => `oklch(${l} ${c} ${h})`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "var(--color-background)",
        foreground: "var(--color-foreground)",
        surface: "var(--color-surface)",
        primary: { DEFAULT: "var(--color-primary)", foreground: "var(--color-primary-foreground)" },
        secondary: "var(--color-secondary)",
        muted: { DEFAULT: "var(--color-muted)", foreground: "var(--color-muted-foreground)" },
        border: "var(--color-border)",
        input: "var(--color-input-border)",
        ring: "var(--color-focus-ring)",
        success: "var(--color-success)",
        warning: "var(--color-warning)",
        destructive: "var(--color-destructive)",
        // ── 灰阶 (H=260 蓝紫底调) ──────────────────────────────
        gray: {
          50: "var(--color-background)", // 兼容现有页面
          100: "var(--color-secondary)",
          200: oklch(0.91, 0.008, 260), // 输入框/分割线
          300: "var(--color-border)",
          400: oklch(0.65, 0.015, 260), // 占位符文字
          500: oklch(0.5, 0.02, 260), // 辅助文字
          600: "var(--color-muted-foreground)",
          700: oklch(0.3, 0.02, 260), // 主要文字
          800: "var(--color-foreground)",
          900: oklch(0.15, 0.02, 260), // 最深文字
        },

        // ── 主色调 Indigo ──────────────────────────────────────
        indigo: {
          400: oklch(0.62, 0.19, 270),
          500: oklch(0.55, 0.22, 270), // 主按钮
          600: "var(--color-primary)",
          700: oklch(0.45, 0.2, 270),
        },

        // ── 绿色 ──────────────────────────────────────────────
        green: {
          400: oklch(0.55, 0.14, 155), // 文字
          600: oklch(0.5, 0.16, 155), // Active 标签背景
          700: "var(--color-success)",
          800: oklch(0.9, 0.05, 155), // 浅绿标签背景
          900: oklch(0.95, 0.03, 155), // 更浅绿
        },

        // ── 紫色 ──────────────────────────────────────────────
        purple: {
          400: oklch(0.55, 0.16, 300),
          600: oklch(0.48, 0.18, 300),
          700: oklch(0.42, 0.17, 300),
          800: oklch(0.9, 0.05, 300), // 浅紫标签背景
          900: oklch(0.95, 0.03, 300),
        },

        // ── 红色 ──────────────────────────────────────────────
        red: {
          400: oklch(0.55, 0.18, 25), // 文字
          600: oklch(0.5, 0.2, 25),
          700: "var(--color-destructive)",
          900: oklch(0.94, 0.03, 25), // 浅红标签背景
        },

        // ── 黄色 ──────────────────────────────────────────────
        yellow: {
          400: oklch(0.55, 0.12, 85), // 文字
          600: oklch(0.5, 0.14, 85),
          700: "var(--color-warning)",
        },
      },
      borderRadius: {
        control: "var(--radius-control)",
        surface: "var(--radius-surface)",
      },
      height: { control: "var(--height-control)" },
      maxWidth: { page: "var(--width-page)" },
      spacing: { section: "var(--spacing-section)" },
      boxShadow: {
        surface: "var(--shadow-surface)",
        popover: "var(--shadow-popover)",
      },
    },
  },
  plugins: [],
};
