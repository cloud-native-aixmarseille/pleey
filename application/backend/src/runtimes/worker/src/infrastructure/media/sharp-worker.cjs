// Isolated native decoding process. Input paths are passed as arguments, never shell commands.
const sharp = require('sharp');
const fs = require('node:fs/promises');
const { MediaProcessingPurpose } = require('@pleey/domain/media');
const { THEME_ASSET_POLICY } = require('@pleey/domain/theme');
const [input, output, expectedFormat, purpose] = process.argv.slice(2);
sharp.cache(false);
sharp.concurrency(1);
async function processImage() {
  if (!Object.values(MediaProcessingPurpose).includes(purpose)) throw new Error('INVALID_PURPOSE');
  const theme = purpose === MediaProcessingPurpose.THEME_ASSET;
  const options = { limitInputPixels: theme ? THEME_ASSET_POLICY.maxInputPixels : 25000000, failOn: 'warning' };
  const budget = theme ? THEME_ASSET_POLICY.maxFileSizeBytes : 524288;
  const metadata = await sharp(input, options).metadata();
  if (metadata.format !== expectedFormat || (metadata.pages || 1) !== 1) {
    process.exitCode = 1;
    return;
  }
  for (const quality of theme ? [85] : [80, 75, 70, 65]) {
    const pipeline = sharp(input, options).autoOrient();
    if (!theme) pipeline.resize({ width: 1600, height: 900, fit: 'inside', withoutEnlargement: true });
    const { data, info } = await pipeline.webp({ quality, effort: 4 }).toBuffer({ resolveWithObject: true });
    if (data.length > budget) continue;
    const verified = await sharp(data, options).metadata();
    if (verified.format !== 'webp' || verified.width !== info.width || verified.height !== info.height) {
      process.exitCode = 1;
      return;
    }
    await fs.writeFile(output, data, { mode: 0o600 });
    process.stdout.write(JSON.stringify({ width: info.width, height: info.height }));
    return;
  }
  process.exitCode = 1;
}
processImage().catch(() => {
  process.exitCode = 1;
});
