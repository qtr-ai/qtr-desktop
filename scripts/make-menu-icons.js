const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SAMPLES = 6;
const STROKE = 1.3;
const DEG = Math.PI / 180;

const segment = ([ax, ay], [bx, by], [px, py]) => {
  const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay)));
};
const roundRect = (x0, y0, x1, y1, r, [px, py]) => {
  const cx = Math.max(x0 + r, Math.min(x1 - r, px));
  const cy = Math.max(y0 + r, Math.min(y1 - r, py));
  const inCore = px > x0 + r && px < x1 - r || py > y0 + r && py < y1 - r;
  if (inCore && px >= x0 && px <= x1 && py >= y0 && py <= y1) return Math.min(px - x0, x1 - px, py - y0, y1 - py);
  if (inCore) return Math.max(x0 - px, px - x1, y0 - py, py - y1);
  return Math.abs(Math.hypot(px - cx, py - cy) - r);
};
const onCircle = (c, r, a) => [c[0] + r * Math.cos(a * DEG), c[1] + r * Math.sin(a * DEG)];
const arc = (c, r, from, to, p) => {
  let a = Math.atan2(p[1] - c[1], p[0] - c[0]) / DEG;
  while (a < from) a += 360;
  if (a <= to) return Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r);
  return Math.min(Math.hypot(p[0] - onCircle(c, r, from)[0], p[1] - onCircle(c, r, from)[1]), Math.hypot(p[0] - onCircle(c, r, to)[0], p[1] - onCircle(c, r, to)[1]));
};
const side = ([ax, ay], [bx, by], [px, py]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
const inTriangle = (t, p) => {
  const d = [side(t[0], t[1], p), side(t[1], t[2], p), side(t[2], t[0], p)];
  return d.every(v => v >= 0) || d.every(v => v <= 0);
};

const arrowTip = onCircle([8, 8], 5, 274);
const arrowBase = onCircle([8, 8], 5, 236);
const radial = [Math.cos(236 * DEG), Math.sin(236 * DEG)];
const arrow = [arrowTip, [arrowBase[0] + radial[0] * 2.4, arrowBase[1] + radial[1] * 2.4], [arrowBase[0] - radial[0] * 2.4, arrowBase[1] - radial[1] * 2.4]];

const SHAPES = {
  event: p => Math.min(roundRect(2.25, 3, 13.75, 13.75, 2, p), segment([2.25, 6.5], [13.75, 6.5], p), segment([5.5, 1.75], [5.5, 4.25], p), segment([10.5, 1.75], [10.5, 4.25], p)) <= STROKE / 2,
  task: p => Math.abs(Math.hypot(p[0] - 8, p[1] - 8) - 5.6) <= STROKE / 2,
  routine: p => arc([8, 8], 5, -60, 238, p) <= STROKE / 2 || inTriangle(arrow, p),
};

const render = (shape, size) => {
  const scale = size / 16;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          if (shape([(x + (sx + 0.5) / SAMPLES) / scale, (y + (sy + 0.5) / SAMPLES) / scale])) hits++;
        }
      }
      row[1 + x * 4 + 3] = Math.round((255 * hits) / (SAMPLES * SAMPLES));
    }
    rows.push(row);
  }
  return Buffer.concat(rows);
};

const chunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
};

const png = (shape, size) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(render(shape, size))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const out = path.join(__dirname, "..", "build");
for (const [kind, shape] of Object.entries(SHAPES)) {
  fs.writeFileSync(path.join(out, `${kind}Template.png`), png(shape, 16));
  fs.writeFileSync(path.join(out, `${kind}Template@2x.png`), png(shape, 32));
}
