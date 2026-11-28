// Generates all desktop application icons for 纸雀 (ZhiQue · Origami Frame)
// into icons/icons/png/*.png and icons/icons/win/icon.ico, as well as
// public/openscreen.png and src/assets/openscreen-mark.png.
// Zero external dependencies: uses 4x4 supersampled vector rasterization + Node's zlib PNG encoder.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PNG_DIR = path.join(ROOT, "icons", "icons", "png");
const WIN_ICO_PATH = path.join(ROOT, "icons", "icons", "win", "icon.ico");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
	const table = new Int32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c;
	}
	return table;
})();

function crc32(buffer) {
	let c = -1;
	for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
	return (c ^ -1) >>> 0;
}

function paethPredictor(a, b, c) {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	return pb <= pc ? b : c;
}

function chunk(type, body) {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(body.length, 0);
	const typed = Buffer.concat([Buffer.from(type, "ascii"), body]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(typed), 0);
	return Buffer.concat([length, typed, crc]);
}

function encodePng(width, height, pixels) {
	const stride = width * 4;
	const raw = Buffer.alloc(height * (stride + 1));
	for (let y = 0; y < height; y++) {
		const dst = y * (stride + 1);
		raw[dst] = 4;
		const src = y * stride;
		const prev = src - stride;
		for (let x = 0; x < stride; x++) {
			const left = x >= 4 ? pixels[src + x - 4] : 0;
			const up = y > 0 ? pixels[prev + x] : 0;
			const upLeft = y > 0 && x >= 4 ? pixels[prev + x - 4] : 0;
			raw[dst + 1 + x] = (pixels[src + x] - paethPredictor(left, up, upLeft)) & 0xff;
		}
	}

	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8; // bit depth = 8
	ihdr[9] = 6; // color type = 6 (RGBA)
	ihdr[10] = 0;
	ihdr[11] = 0;
	ihdr[12] = 0;

	return Buffer.concat([
		PNG_SIGNATURE,
		chunk("IHDR", ihdr),
		chunk("IDAT", deflateSync(raw, { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

// Origami Finch polygons in a [0..100, 0..100] design space (from Set A app-icon-512.svg)
const FINCH_BODY = [
	[28, 88],
	[56, 38],
	[65.642, 45.714],
	[46, 10],
	[94, 24],
	[69.333, 48.667],
	[86, 62],
	[52, 88],
];

const FINCH_TAIL = [
	[6, 52],
	[38, 44],
	[20, 76],
];

function pointInPolygon(x, y, poly) {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const xi = poly[i][0];
		const yi = poly[i][1];
		const xj = poly[j][0];
		const yj = poly[j][1];
		const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
		if (intersect) inside = !inside;
	}
	return inside;
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
	const qx = Math.abs(px - cx) - (halfW - r);
	const qy = Math.abs(py - cy) - (halfH - r);
	const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
	const inDist = Math.min(Math.max(qx, qy), 0);
	return outDist + inDist - r;
}

/**
 * Renders the Origami Frame icon into a master 512x512 RGBA buffer with 4x4 supersampling,
 * then box/lanczos downscales cleanly to any target size.
 */
function renderMaster512() {
	const size = 512;
	const pixels = new Uint8ClampedArray(size * size * 4);
	const samples = 4; // 4x4 = 16x MSAA
	const invSamples = 1 / (samples * samples);

	for (let py = 0; py < size; py++) {
		for (let px = 0; px < size; px++) {
			let accR = 0;
			let accG = 0;
			let accB = 0;
			let accA = 0;

			for (let sy = 0; sy < samples; sy++) {
				const uy = ((py + (sy + 0.5) / samples) / size) * 128;
				for (let sx = 0; sx < samples; sx++) {
					const ux = ((px + (sx + 0.5) / samples) / size) * 128;

					// Squircle plate in [4..124] with corner radius 28
					const dBox = sdRoundedBox(ux, uy, 64, 64, 58, 58, 27);
					if (dBox > 0) continue;

					// Pine Ink gradient background (#14483f -> #0b2924)
					const t = Math.min(1, Math.max(0, (ux + uy) / 256));
					let r = 20 * (1 - t) + 11 * t;
					let g = 72 * (1 - t) + 41 * t;
					let b = 63 * (1 - t) + 36 * t;

					// Subtle inner luminous pine rim (#2bb389)
					if (dBox > -2.2) {
						const rimMix = 0.36;
						r = r * (1 - rimMix) + 43 * rimMix;
						g = g * (1 - rimMix) + 179 * rimMix;
						b = b * (1 - rimMix) + 137 * rimMix;
					}

					// Transform into [0..100] finch space (offset by 14, 15)
					const fx = ux - 14;
					const fy = uy - 15;

					if (pointInPolygon(fx, fy, FINCH_BODY) || pointInPolygon(fx, fy, FINCH_TAIL)) {
						// Warm Xuan Paper / Crisp White finch (#fbf9f4)
						r = 251;
						g = 249;
						b = 244;
					} else {
						// Tally Vermilion recording dot (#e5482e) at (88, 14) radius 6.2
						const dDot = Math.hypot(fx - 88, fy - 14);
						if (dDot <= 6.2) {
							r = 229;
							g = 72;
							b = 46;
						}
					}

					accR += r;
					accG += g;
					accB += b;
					accA += 255;
				}
			}

			const idx = (py * size + px) * 4;
			const a = Math.round(accA * invSamples);
			if (a > 0) {
				const cov = accA / 255;
				pixels[idx] = Math.round(accR / cov);
				pixels[idx + 1] = Math.round(accG / cov);
				pixels[idx + 2] = Math.round(accB / cov);
				pixels[idx + 3] = a;
			}
		}
	}
	return { width: size, height: size, pixels };
}

function resizeRgba(master, targetSize) {
	if (targetSize === master.width) return master.pixels;
	const out = new Uint8ClampedArray(targetSize * targetSize * 4);
	const scale = master.width / targetSize;

	for (let y = 0; y < targetSize; y++) {
		const y0 = y * scale;
		const y1 = (y + 1) * scale;
		const iy0 = Math.floor(y0);
		const iy1 = Math.min(master.height - 1, Math.ceil(y1 - 1e-6));

		for (let x = 0; x < targetSize; x++) {
			const x0 = x * scale;
			const x1 = (x + 1) * scale;
			const ix0 = Math.floor(x0);
			const ix1 = Math.min(master.width - 1, Math.ceil(x1 - 1e-6));

			let sumR = 0;
			let sumG = 0;
			let sumB = 0;
			let sumA = 0;
			let count = 0;

			for (let sy = iy0; sy <= iy1; sy++) {
				for (let sx = ix0; sx <= ix1; sx++) {
					const sIdx = (sy * master.width + sx) * 4;
					const a = master.pixels[sIdx + 3];
					sumR += master.pixels[sIdx] * a;
					sumG += master.pixels[sIdx + 1] * a;
					sumB += master.pixels[sIdx + 2] * a;
					sumA += a;
					count++;
				}
			}

			const dIdx = (y * targetSize + x) * 4;
			if (sumA > 0) {
				out[dIdx] = Math.round(sumR / sumA);
				out[dIdx + 1] = Math.round(sumG / sumA);
				out[dIdx + 2] = Math.round(sumB / sumA);
				out[dIdx + 3] = Math.round(sumA / count);
			}
		}
	}
	return out;
}

function buildIcoBuffer(entries) {
	const count = entries.length;
	const headerSize = 6 + count * 16;
	const header = Buffer.alloc(headerSize);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(count, 4);

	let offset = headerSize;
	for (let i = 0; i < count; i++) {
		const { size, buffer } = entries[i];
		const entryOffset = 6 + i * 16;
		header.writeUInt8(size >= 256 ? 0 : size, entryOffset + 0);
		header.writeUInt8(size >= 256 ? 0 : size, entryOffset + 1);
		header.writeUInt8(0, entryOffset + 2);
		header.writeUInt8(0, entryOffset + 3);
		header.writeUInt16LE(1, entryOffset + 4);
		header.writeUInt16LE(32, entryOffset + 6);
		header.writeUInt32LE(buffer.length, entryOffset + 8);
		header.writeUInt32LE(offset, entryOffset + 12);
		offset += buffer.length;
	}

	return Buffer.concat([header, ...entries.map((e) => e.buffer)]);
}

const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

async function main() {
	await mkdir(PNG_DIR, { recursive: true });
	await mkdir(path.dirname(WIN_ICO_PATH), { recursive: true });

	const master = renderMaster512();
	const pngBySize = new Map();

	for (const size of PNG_SIZES) {
		const rgba = resizeRgba(master, size);
		const buf = encodePng(size, size, rgba);
		pngBySize.set(size, buf);
		await writeFile(path.join(PNG_DIR, `${size}x${size}.png`), buf);
	}

	const icoBuffer = buildIcoBuffer(
		ICO_SIZES.map((size) => ({ size, buffer: pngBySize.get(size) })),
	);
	await writeFile(WIN_ICO_PATH, icoBuffer);

	await writeFile(path.join(ROOT, "public", "openscreen.png"), pngBySize.get(512));
	await writeFile(path.join(ROOT, "src", "assets", "openscreen-mark.png"), pngBySize.get(128));

	console.log(
		`[zhique-icons] Generated ${PNG_SIZES.length} PNGs, Windows icon.ico (${icoBuffer.length} bytes), and updated app mark.`,
	);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
