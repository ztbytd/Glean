// Generates placeholder PNG icons from a canvas (run in browser dev tools or node with canvas)
// For production, use the SVG at src/assets/icons/icon.svg and convert with any tool.
//
// Quick CLI conversion (if you have ImageMagick):
//   magick src/assets/icons/icon.svg -resize 16x16 src/assets/icons/icon-16.png
//   magick src/assets/icons/icon.svg -resize 48x48 src/assets/icons/icon-48.png
//   magick src/assets/icons/icon.svg -resize 128x128 src/assets/icons/icon-128.png

import { writeFileSync } from 'fs';
import { resolve } from 'path';

// Minimal 1x1 PNG (purple pixel) as placeholder until proper icons are generated
const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const sizes = [16, 48, 128];
const outDir = resolve('src/assets/icons');

for (const size of sizes) {
  writeFileSync(`${outDir}/icon-${size}.png`, PLACEHOLDER_PNG);
  console.log(`Created icon-${size}.png (placeholder)`);
}

console.log('\nTo generate proper icons, convert icon.svg with ImageMagick or another tool.');
