// Genera e2e/fixtures/ean13-7791234567898.png, la foto de prueba del escáner. Se corre a mano, una vez:
//   node scripts/make-barcode-fixture.mjs
//
// El PNG de writeBarcode trae la zona de silencio solo a los costados y las barras tocan los bordes de arriba
// y de abajo. Como una foto tiene fondo alrededor, se arma el PNG desde el símbolo, con margen blanco en los
// cuatro lados.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { prepareZXingModule, writeBarcode } from "zxing-wasm/full";

const CODE = "7791234567898";
const OUT = `e2e/fixtures/ean13-${CODE}.png`;
const SCALE = 4; // píxeles por módulo
const MARGIN = 12; // módulos de blanco a cada lado: más que la zona de silencio del EAN-13 (11)

await prepareZXingModule({
  overrides: { wasmBinary: readFileSync("node_modules/zxing-wasm/dist/full/zxing_full.wasm") },
  fireImmediately: true,
});
const result = await writeBarcode(CODE, { format: "EAN13", scale: 1, addQuietZones: false });
if (result.error) throw new Error(result.error);
const { data, width, height } = result.symbol; // un canal: 0 es barra, 255 es fondo

const outWidth = (width + 2 * MARGIN) * SCALE;
const outHeight = (height + 2 * MARGIN) * SCALE;
// Cada fila del PNG empieza con el byte de filtro (0, sin filtro), seguido de un byte de gris por píxel.
const raw = Buffer.alloc((outWidth + 1) * outHeight);
for (let y = 0; y < outHeight; y++) {
  const row = y * (outWidth + 1);
  raw[row] = 0;
  for (let x = 0; x < outWidth; x++) {
    const mx = Math.floor(x / SCALE) - MARGIN;
    const my = Math.floor(y / SCALE) - MARGIN;
    const inside = mx >= 0 && mx < width && my >= 0 && my < height;
    raw[row + 1 + x] = inside ? data[my * width + mx] : 255;
  }
}

function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), body])));
  return Buffer.concat([length, Buffer.from(type, "ascii"), body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(outWidth, 0);
header.writeUInt32BE(outHeight, 4);
header[8] = 8; // bits por canal
header[9] = 0; // escala de grises
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync("e2e/fixtures", { recursive: true });
writeFileSync(OUT, png);
console.log(`${OUT} (${outWidth}x${outHeight})`);
