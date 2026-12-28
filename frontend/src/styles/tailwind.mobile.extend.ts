// 星轨 Starlane · Tailwind 扩展（移动端）
// 由 handoff/tailwind.mobile.extend.js 转为 ESM；在 tailwind.config.ts 里合并进 theme.extend，不要整份替换。
const mobileConfig = {
  theme: {
    extend: {
      colors: {
        m: {
          bg: 'rgb(var(--m-bg) / <alpha-value>)',
          bg2: 'rgb(var(--m-bg2) / <alpha-value>)',
          surface: 'rgb(var(--m-surface) / <alpha-value>)',
          surface2: 'rgb(var(--m-surface2) / <alpha-value>)',
          surface3: 'rgb(var(--m-surface3) / <alpha-value>)',
          // 描边变量自带透明度，不加 <alpha-value>
          line: 'rgb(var(--m-line))',
          line2: 'rgb(var(--m-line2))',
          text: 'rgb(var(--m-text) / <alpha-value>)',
          text2: 'rgb(var(--m-text2) / <alpha-value>)',
          text3: 'rgb(var(--m-text3) / <alpha-value>)',
          brand: 'rgb(var(--m-brand) / <alpha-value>)',
          brand2: 'rgb(var(--m-brand2) / <alpha-value>)',
          gold: 'rgb(var(--m-gold) / <alpha-value>)',
          success: 'rgb(var(--m-success) / <alpha-value>)',
          danger: 'rgb(var(--m-danger) / <alpha-value>)',
          warn: 'rgb(var(--m-warn) / <alpha-value>)',
          cyan: 'rgb(var(--m-cyan) / <alpha-value>)',
          violet: 'rgb(var(--m-violet) / <alpha-value>)',
          pink: 'rgb(var(--m-pink) / <alpha-value>)',
        },
        rarity: {
          n: 'rgb(var(--m-r-n) / <alpha-value>)',
          r: 'rgb(var(--m-r-r) / <alpha-value>)',
          sr: 'rgb(var(--m-r-sr) / <alpha-value>)',
          ssr: 'rgb(var(--m-r-ssr) / <alpha-value>)',
          ur: 'rgb(var(--m-r-ur) / <alpha-value>)',
        },
      },
      borderRadius: {
        'm-sm': '10px',
        'm-md': '16px',
        'm-lg': '22px',
        'm-sheet': '26px',
      },
      fontSize: {
        // [size, { lineHeight, letterSpacing, fontWeight }]
        'm-2xs': ['10.5px', { lineHeight: '1.5', letterSpacing: '0.04em' }],
        'm-xs': ['11.5px', { lineHeight: '1.6' }],
        'm-sm': ['12.5px', { lineHeight: '1.55' }],
        'm-base': ['13.5px', { lineHeight: '1.7' }],
        'm-md': ['15px', { lineHeight: '1.5' }],
        'm-lg': ['17px', { lineHeight: '1.4' }],
        'm-xl': ['19px', { lineHeight: '1.3', letterSpacing: '-0.01em' }],
        'm-2xl': ['22px', { lineHeight: '1.3', letterSpacing: '-0.01em' }],
        'm-3xl': ['28px', { lineHeight: '1.2', letterSpacing: '-0.02em' }],
      },
      spacing: {
        'm-page': '18px', // 页面左右边距
        'm-tabbar': '84px',
        'm-safe': 'env(safe-area-inset-bottom, 0px)',
      },
      aspectRatio: {
        card: '59 / 86',
      },
      boxShadow: {
        'm-glow': '0 12px 26px -8px rgb(124 140 255 / 0.85), inset 0 1px 0 rgb(255 255 255 / 0.45)',
        'm-card': '0 8px 18px -10px rgb(0 0 0 / 0.75), inset 0 0 0 1px rgb(255 255 255 / 0.07)',
        'm-sheet': '0 -24px 60px rgb(0 0 0 / 0.5)',
        'm-primary': '0 12px 24px -10px rgb(91 108 255 / 0.9)',
      },
      backgroundImage: {
        'm-foil': 'linear-gradient(115deg, #7de2ff 0%, #a78bfa 28%, #ff9ad5 52%, #ffd27d 76%, #7de2ff 100%)',
        'm-brand': 'linear-gradient(135deg, #8a98ff, #5b6cff)',
        'm-gold': 'linear-gradient(135deg, #ffe29a, #f5c45e)',
        'm-fab': 'linear-gradient(135deg, #8a98ff, #7c8cff 40%, #a78bfa 72%, #7de2ff)',
        'm-foil-sheen':
          'linear-gradient(115deg, rgb(125 226 255 / 0) 22%, rgb(125 226 255 / 0.6) 36%, rgb(167 139 250 / 0.6) 47%, rgb(255 154 213 / 0.6) 58%, rgb(255 210 125 / 0.6) 69%, rgb(125 226 255 / 0) 82%)',
      },
      keyframes: {
        'm-foil': {
          '0%': { backgroundPosition: '140% 0' },
          '100%': { backgroundPosition: '-60% 0' },
        },
        'm-shimmer': {
          '0%': { backgroundPosition: '150% 0' },
          '100%': { backgroundPosition: '-50% 0' },
        },
        'm-pulse-ring': {
          '0%': { boxShadow: '0 0 0 0 rgb(var(--m-cyan) / 0.6)' },
          '100%': { boxShadow: '0 0 0 8px rgb(var(--m-cyan) / 0)' },
        },
      },
      animation: {
        'm-foil': 'm-foil 4.6s linear infinite',
        'm-shimmer': 'm-shimmer 1.6s linear infinite',
        'm-pulse-ring': 'm-pulse-ring 1.8s ease-out infinite',
      },
      transitionTimingFunction: {
        'm-out': 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
}


export default mobileConfig.theme.extend
