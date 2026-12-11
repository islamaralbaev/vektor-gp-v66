// Renders the app icon and splash (original Vektor GP mark: a red chevron "V" with speed lines) to assets/*.png
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(require.resolve('@fontsource/saira/files/' + f)).toString('base64');
const css = `@font-face{font-family:S;font-style:italic;font-weight:900;src:url(${font('saira-latin-900-italic.woff2')})}
body{margin:0;background:transparent}`;
const mark = (s) => `<svg width="${s}" height="${s}" viewBox="-3 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <g transform="skewX(-12) translate(10 0)">
    <path d="M18 22 H34 L50 62 L66 22 H82 L58 80 H42 Z" fill="#ff3b2f"/>
    <path d="M42 80 L50 62 L58 80 Z" fill="#b8231a"/>
  </g>
  <rect x="4" y="34" width="16" height="4" fill="#e9edf2" opacity="0.9"/>
  <rect x="0" y="44" width="20" height="4" fill="#e9edf2" opacity="0.65"/>
  <rect x="6" y="54" width="14" height="4" fill="#e9edf2" opacity="0.4"/>
</svg>`;
const pages = {
  'icon-only.png': [1024, 1024, `<div style="width:1024px;height:1024px;background:#0b0d12;display:grid;place-items:center">${mark(760)}</div>`],
  'icon-foreground.png': [1024, 1024, `<div style="width:1024px;height:1024px;display:grid;place-items:center">${mark(560)}</div>`],
  'icon-background.png': [1024, 1024, `<div style="width:1024px;height:1024px;background:radial-gradient(circle at 50% 40%,#1a1f2a,#0b0d12 70%)"></div>`],
  'splash.png': [2732, 2732, `<div style="width:2732px;height:2732px;background:#0b0d12;display:grid;place-items:center"><div style="display:flex;align-items:center;gap:40px">${mark(520)}<div style="font-family:S;font-style:italic;font-weight:900;font-size:260px;color:#e9edf2;letter-spacing:-6px;line-height:.86">VEKTOR<br><span style="color:#ff3b2f">GP</span></div></div></div>`],
};
pages['splash-dark.png'] = pages['splash.png'];
(async () => {
  const b = await chromium.launch();
  for (const [name, [w, h, html]] of Object.entries(pages)) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(`<style>${css}</style>${html}`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join('assets', name), omitBackground: true });
    await p.close();
  }
  await b.close();
})();
