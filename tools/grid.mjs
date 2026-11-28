// Tile PNGs into one small JPG for a quick look: node tools/grid.mjs out.jpg a.png b.png ... [--w=480]
import sharp from 'sharp';
const args = process.argv.slice(2);
const w = Number((args.find((a) => a.startsWith('--w=')) || '--w=480').slice(4));
const [out, ...files] = args.filter((a) => !a.startsWith('--'));
const h = Math.round(w * 9 / 16), cols = 2, rows = Math.ceil(files.length / cols);
const tiles = await Promise.all(files.map((f) => sharp(f).resize(w, h).toBuffer()));
await sharp({ create: { width: w * cols, height: h * rows, channels: 3, background: '#000' } })
  .composite(tiles.map((input, i) => ({ input, left: (i % cols) * w, top: Math.floor(i / cols) * h })))
  .jpeg({ quality: 78 }).toFile(out);
console.log('grid', out);
