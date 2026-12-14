import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';

const svg = await readFile('public/tickspire.svg');
const render = size => sharp(svg, { density: 768 }).resize(size).png().toBuffer();
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const frames = await Promise.all(sizes.map(render));
// ICO directory followed by a PNG for each display scale. Zero denotes 256px.
const directory = Buffer.alloc(6 + frames.length * 16);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(frames.length, 4);
let offset = directory.length;
frames.forEach((frame, i) => {
  const entry = 6 + i * 16;
  directory[entry] = directory[entry + 1] = sizes[i] % 256;
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(frame.length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += frame.length;
});
await writeFile('public/tickspire.ico', Buffer.concat([directory, ...frames]));
await writeFile('public/tickspire.png', await render(1024));
await writeFile('desktop/.build/splash.png', frames.at(-1));
