// Genera las fotos de prueba de la etiqueta (plan 7). Se corre a mano, una vez:
//   node scripts/make-label-fixtures.mjs
// - e2e/fixtures/etiqueta-prueba.jpg: una tabla nutricional argentina sintética, solo por porción (25 g). La suben el
//   E2E (el proveedor falso devuelve esta misma lectura, FAKE_LABEL) y el canario --imagen (Claude de verdad).
// - e2e/fixtures/etiqueta-grande.jpg: la misma tabla a 1600 px de ancho, el lado mayor que sale del teléfono, y entre
//   500 y 900 KB, como una foto real. La lee el canario --imagen, para probar stdin y stream-json con ese tamaño.
// - e2e/fixtures/etiqueta-exif.jpg: etiqueta-prueba.jpg con un segmento APP1 Exif (un GPS inventado) después del SOI.
//   El E2E verifica que el EXIF no sale del teléfono: el canvas lo descarta.
// - e2e/fixtures/etiqueta-prueba.json: lo que tiene que salir, ya por 100 g. Lo lee el canario, para las dos fotos.
// - e2e/fixtures/etiqueta-ilegible.jpg: 64 px grises. El proveedor falso responde que no se puede leer.
// La renderiza el WebKit de Playwright y la guarda como JPEG. Los valores son inventados y redondos.
import { mkdirSync, writeFileSync } from "node:fs";
import { webkit } from "@playwright/test";

const PORCION_G = 25;
const POR_PORCION = { kcal: 113, proteina: 1.5, carbohidratos: 15, grasa: 5 };
const factor = 100 / PORCION_G;
const ESPERADO = {
  servingG: PORCION_G,
  kcal: POR_PORCION.kcal * factor,
  proteinG: POR_PORCION.proteina * factor,
  carbsG: POR_PORCION.carbohidratos * factor,
  fatG: POR_PORCION.grasa * factor,
};

/** Ancho de #etiqueta en CSS: 560 px más 24 de padding de cada lado. */
const ANCHO_CSS = 608;
/** La grande sale a 1600 px de ancho, el lado mayor de lo que sube el teléfono (LABEL_MAX_SIDE). */
const ESCALA_GRANDE = 1600 / ANCHO_CSS;
const TAMANO_GRANDE = { min: 500_000, max: 900_000 };

/** 1.5 → "1,5", como en una etiqueta argentina. */
const coma = (value) => String(value).replace(".", ",");
const fila = (nombre, cantidad, vd) => `<tr><td>${nombre}</td><td class="n">${cantidad}</td><td class="n">${vd}</td></tr>`;

const HTML = `<!doctype html>
<meta charset="utf-8">
<style>
  body { margin: 0; background: #fff; }
  #etiqueta { width: 560px; padding: 24px; font-family: Arial, Helvetica, sans-serif; color: #111; background: #fff; }
  h1 { margin: 0; font-size: 26px; }
  p { margin: 4px 0 16px; font-size: 18px; }
  table { width: 100%; border: 2px solid #111; border-collapse: collapse; font-size: 18px; }
  th, td { padding: 5px 8px; border-top: 1px solid #111; text-align: left; }
  .n { text-align: right; }
  small { display: block; margin-top: 8px; font-size: 13px; }
</style>
<div id="etiqueta">
  <h1>BARRITA DE PRUEBA</h1>
  <p>Marca Foto · Barra de cereal con chocolate</p>
  <table>
    <tr><th colspan="3">INFORMACIÓN NUTRICIONAL</th></tr>
    <tr><td colspan="3">Porción ${PORCION_G} g (1 unidad)</td></tr>
    <tr><th>Cantidad por porción</th><th></th><th class="n">% VD (*)</th></tr>
    ${fila("Valor energético", `${POR_PORCION.kcal} kcal = 475 kJ`, "6 %")}
    ${fila("Carbohidratos", `${coma(POR_PORCION.carbohidratos)} g`, "5 %")}
    ${fila("Proteínas", `${coma(POR_PORCION.proteina)} g`, "2 %")}
    ${fila("Grasas totales", `${coma(POR_PORCION.grasa.toFixed(1))} g`, "9 %")}
    ${fila("Grasas saturadas", "2,0 g", "9 %")}
    ${fila("Grasas trans", "0 g", "-")}
    ${fila("Fibra alimentaria", "0,8 g", "3 %")}
    ${fila("Sodio", "45 mg", "2 %")}
  </table>
  <small>(*) % Valores Diarios con base a una dieta de 2.000 kcal u 8.400 kJ. Sus valores diarios pueden ser mayores o menores dependiendo de sus necesidades energéticas.</small>
</div>`;

/** Entero de 16 bits little-endian. */
const u16 = (n) => [n & 0xff, (n >> 8) & 0xff];
/** Entero de 32 bits little-endian. */
const u32 = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
/** Una entrada de IFD: tag, tipo, cantidad y valor (o el offset a él), 12 bytes. */
const entrada = (tag, tipo, cantidad, valor) => [...u16(tag), ...u16(tipo), ...u32(cantidad), ...valor];
/** Grados, minutos y segundos como tres RATIONAL. */
const gms = (g, m, s) => [g, m, s].flatMap((n) => [...u32(n), ...u32(1)]);

/**
 * Un segmento APP1 Exif mínimo con un GPS inventado (34° 36' S, 58° 22' O): TIFF little-endian, IFD0 con el puntero
 * GPSInfo y un IFD GPS con latitud y longitud. Alcanza para que sea un EXIF de verdad y para buscar "Exif\0\0".
 */
function app1Exif() {
  const ASCII = 2;
  const LONG = 4;
  const RATIONAL = 5;
  const IFD0 = 8; // después de la cabecera TIFF
  const GPS = IFD0 + 2 + 12 + 4; // IFD0 con una entrada
  const LAT = GPS + 2 + 4 * 12 + 4; // IFD GPS con cuatro entradas
  const LON = LAT + 24;
  const tiff = [
    ...[0x49, 0x49, 0x2a, 0x00], // "II", 42
    ...u32(IFD0),
    ...u16(1),
    ...entrada(0x8825, LONG, 1, u32(GPS)), // GPSInfo
    ...u32(0),
    ...u16(4),
    ...entrada(0x0001, ASCII, 2, [0x53, 0, 0, 0]), // GPSLatitudeRef "S"
    ...entrada(0x0002, RATIONAL, 3, u32(LAT)), // GPSLatitude
    ...entrada(0x0003, ASCII, 2, [0x57, 0, 0, 0]), // GPSLongitudeRef "W"
    ...entrada(0x0004, RATIONAL, 3, u32(LON)), // GPSLongitude
    ...u32(0),
    ...gms(34, 36, 0),
    ...gms(58, 22, 0),
  ];
  const cuerpo = Buffer.from([...Buffer.from("Exif\0\0", "latin1"), ...tiff]);
  const largo = cuerpo.length + 2; // el largo del segmento cuenta sus propios 2 bytes
  return Buffer.concat([Buffer.from([0xff, 0xe1, (largo >> 8) & 0xff, largo & 0xff]), cuerpo]);
}

/**
 * Un fondo de papel con ruido sutil (grises de 255 - RUIDO a 255), a la resolución del dispositivo: sin él, la tabla
 * sola comprime a menos de 300 KB y no se parece en peso a una foto. Pseudoaleatorio con semilla fija, así el script
 * da siempre la misma foto.
 */
const RUIDO = 8;
async function fondoConRuido(page, escala) {
  await page.evaluate(
    async ({ escala, ruido }) => {
      const el = document.getElementById("etiqueta");
      const { width, height } = el.getBoundingClientRect();
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(width * escala);
      canvas.height = Math.ceil(height * escala);
      const ctx = canvas.getContext("2d");
      const img = ctx.createImageData(canvas.width, canvas.height);
      let semilla = 7;
      for (let i = 0; i < img.data.length; i += 4) {
        semilla = (Math.imul(semilla, 1103515245) + 12345) >>> 0;
        const gris = 255 - ((semilla >>> 16) % (ruido + 1)); // los bits altos: los bajos de un LCG se repiten
        img.data[i] = gris;
        img.data[i + 1] = gris;
        img.data[i + 2] = gris;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const url = canvas.toDataURL("image/png");
      // Decodificada antes de ponerla: si no, la captura puede salir antes que el fondo.
      const decoded = new Image();
      decoded.src = url;
      await decoded.decode();
      el.style.backgroundImage = `url(${url})`;
      el.style.backgroundSize = `${width}px ${height}px`;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    },
    { escala, ruido: RUIDO },
  );
}

/** El JPEG con el APP1 Exif justo después del SOI (FF D8). */
function conExif(jpeg) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("no es un JPEG");
  return Buffer.concat([jpeg.subarray(0, 2), app1Exif(), jpeg.subarray(2)]);
}

mkdirSync("e2e/fixtures", { recursive: true });
const browser = await webkit.launch();
let grande;
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 720 }, deviceScaleFactor: 1 });
  await page.setContent(HTML);
  const prueba = await page.locator("#etiqueta").screenshot({ path: "e2e/fixtures/etiqueta-prueba.jpg", type: "jpeg", quality: 85 });
  writeFileSync("e2e/fixtures/etiqueta-exif.jpg", conExif(prueba));
  await page.setContent('<div id="gris" style="width:64px;height:64px;background:#888"></div>');
  await page.locator("#gris").screenshot({ path: "e2e/fixtures/etiqueta-ilegible.jpg", type: "jpeg", quality: 85 });

  const big = await browser.newPage({ viewport: { width: 640, height: 720 }, deviceScaleFactor: ESCALA_GRANDE });
  await big.setContent(HTML);
  await fondoConRuido(big, ESCALA_GRANDE);
  grande = await big.locator("#etiqueta").screenshot({ path: "e2e/fixtures/etiqueta-grande.jpg", type: "jpeg", quality: 95 });
} finally {
  await browser.close();
}
writeFileSync("e2e/fixtures/etiqueta-prueba.json", `${JSON.stringify(ESPERADO, null, 2)}\n`);
console.log(`etiqueta-grande.jpg: ${grande.length} bytes`);
if (grande.length < TAMANO_GRANDE.min || grande.length > TAMANO_GRANDE.max) {
  throw new Error(`etiqueta-grande.jpg pesa ${grande.length} bytes: tiene que estar entre ${TAMANO_GRANDE.min} y ${TAMANO_GRANDE.max}`);
}
console.log("e2e/fixtures: etiqueta-prueba.jpg, etiqueta-grande.jpg, etiqueta-exif.jpg, etiqueta-prueba.json y etiqueta-ilegible.jpg");
