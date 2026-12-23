// Isolated native decoding process. Input paths are passed as arguments, never shell commands.
const sharp = require('sharp');
const fs = require('node:fs/promises');
const [input, output, expectedFormat, profileJson] = process.argv.slice(2);
sharp.cache(false);
sharp.concurrency(1);
async function processImage() {
  const profile = JSON.parse(profileJson);
  const options = { limitInputPixels: profile.maximumPixels, failOn: 'warning' };
  const budget = profile.maximumBytes;
  const metadata = await sharp(input, options).metadata();
  if (metadata.format !== expectedFormat || (metadata.pages || 1) !== 1) {
    process.exitCode = 1;
    return;
  }
  for (const quality of profile.qualities) {
    const pipeline = sharp(input, options).autoOrient();
    if (profile.resize) pipeline.resize({ ...profile.resize, fit: 'inside', withoutEnlargement: true });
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
