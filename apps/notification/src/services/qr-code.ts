import { crc32, deflateSync } from 'node:zlib';
import QRCode from 'qrcode';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const QR_QUIET_ZONE_MODULES = 4;
const QR_SCALE_PX = 6;

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii');
  const chunk = Buffer.allocUnsafe(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBuffer.copy(chunk, 4);
  data.copy(chunk, 8);
  const checksum = crc32(data, crc32(typeBuffer)) >>> 0;
  chunk.writeUInt32BE(checksum, 8 + data.length);
  return chunk;
}

/** Renders a QR payload string into an 8-bit grayscale PNG buffer synchronously. */
export function renderQrPng(payload: string): Buffer {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const dimension = (moduleCount + QR_QUIET_ZONE_MODULES * 2) * QR_SCALE_PX;
  const rowStride = 1 + dimension;
  const raw = Buffer.alloc(dimension * rowStride, 0xff);

  for (let y = 0; y < dimension; y += 1) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0;
    const moduleRow = Math.floor(y / QR_SCALE_PX) - QR_QUIET_ZONE_MODULES;

    if (moduleRow < 0 || moduleRow >= moduleCount) {
      continue;
    }

    for (let x = 0; x < dimension; x += 1) {
      const moduleCol = Math.floor(x / QR_SCALE_PX) - QR_QUIET_ZONE_MODULES;
      if (
        moduleCol >= 0 &&
        moduleCol < moduleCount &&
        qr.modules.get(moduleRow, moduleCol) !== 0
      ) {
        raw[rowStart + 1 + x] = 0x00;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(dimension, 0);
  ihdr.writeUInt32BE(dimension, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', deflateSync(raw)),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}
