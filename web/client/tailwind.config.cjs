const path = require('path');
/** Ranglar CSS o'zgaruvchilarida (src/index.css) — yorug'/qorong'i rejim bitta joyda almashadi. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
module.exports = {
  content: [path.join(__dirname, 'index.html'), path.join(__dirname, 'src/**/*.{js,jsx}')],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Golos Text"', 'system-ui', 'sans-serif'],
        display: ['"Golos Text"', 'system-ui', 'sans-serif'],
      },
      colors: {
        canvas: v('canvas'), panel: v('panel'), sunken: v('sunken'), line: v('line'),
        ink: v('ink'), soft: v('soft'), faint: v('faint'),
        rail: v('rail'), 'rail-ink': v('rail-ink'), 'rail-soft': v('rail-soft'),
        brand: v('brand'), 'brand-ink': v('brand-ink'),
        good: v('good'), bad: v('bad'), warn: v('warn'),
      },
      borderRadius: { card: '8px', md: '4px', lg: '6px', xl: '8px' },
      boxShadow: { card: 'var(--shadow-card)' },
    },
  },
  plugins: [],
};
