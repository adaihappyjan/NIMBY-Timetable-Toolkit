// Build Windows icons from local vector artwork. Requires Playwright and Chrome.
// Run after editing web/assets/toolkit.svg. Normal release builds use the checked-in ICO files.
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];

function ico(frames) {
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  frames.forEach((frame, index) => {
    const base = 6 + index * 16;
    header[base] = header[base+1] = sizes[index] % 256;
    header.writeUInt16LE(1, base+4);
    header.writeUInt16LE(32, base+6);
    header.writeUInt32LE(frame.length, base+8);
    header.writeUInt32LE(offset, base+12);
    offset += frame.length;
  });
  return Buffer.concat([header, ...frames]);
}

(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const page = await browser.newPage();
    const source = fs.readFileSync(path.join(root,'web/assets/toolkit.svg'), 'utf8');
    const diagnostic = source.replace('</svg>',
      '<circle cx="48" cy="48" r="15" fill="#ffbd5c" stroke="#0b2637" stroke-width="2"/>' +
      '<path d="M37 48h6l3-7 5 14 3-7h5" stroke="#0b2637" fill="none" stroke-linejoin="round" stroke-width="3"/></svg>');
    for (const [name, svg] of [['web/favicon.ico', source], ['scripts/diagnostics.ico', diagnostic]]) {
      const frames = await page.evaluate(async ({svg,sizes}) => {
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await image.decode();
        return sizes.map(size => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = size;
          canvas.getContext('2d').drawImage(image, 0, 0, size, size);
          return canvas.toDataURL().split(',')[1];
        });
      }, {svg,sizes});
      fs.writeFileSync(path.join(root, name), ico(frames.map(frame => Buffer.from(frame,'base64'))));
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
