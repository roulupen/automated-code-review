/**
 * Icon Generator Script
 * 
 * This script generates PNG icons from the SVG source.
 * Run with Node.js: node generate-icons.js
 * 
 * Prerequisites:
 * npm install sharp
 * 
 * Or manually create icons using any image editor:
 * - icon16.png (16x16)
 * - icon32.png (32x32)
 * - icon48.png (48x48)
 * - icon128.png (128x128)
 */

const fs = require('fs');
const path = require('path');

// Check if sharp is available
let sharp;
try {
  sharp = require('sharp');
} catch (e) {
  console.log('Sharp not installed. Creating placeholder icons...');
  createPlaceholderIcons();
  process.exit(0);
}

const sizes = [16, 32, 48, 128];
const svgPath = path.join(__dirname, 'icon.svg');

async function generateIcons() {
  const svgBuffer = fs.readFileSync(svgPath);
  
  for (const size of sizes) {
    const outputPath = path.join(__dirname, `icon${size}.png`);
    
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(outputPath);
    
    console.log(`Generated: icon${size}.png`);
  }
  
  console.log('All icons generated successfully!');
}

function createPlaceholderIcons() {
  // Create minimal 1x1 PNG placeholder (will need to be replaced)
  const minimalPng = Buffer.from([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
    0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82
  ]);
  
  for (const size of sizes) {
    const outputPath = path.join(__dirname, `icon${size}.png`);
    fs.writeFileSync(outputPath, minimalPng);
    console.log(`Created placeholder: icon${size}.png (replace with proper ${size}x${size} icon)`);
  }
  
  console.log('\nNote: These are placeholder icons. For production, generate proper icons using:');
  console.log('  npm install sharp && node generate-icons.js');
  console.log('  Or use any image editor to export the SVG at different sizes.');
}

generateIcons().catch(err => {
  console.error('Error generating icons:', err);
  createPlaceholderIcons();
});
