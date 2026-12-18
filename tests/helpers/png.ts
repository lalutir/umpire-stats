import { inflateSync } from 'node:zlib';

/**
 * Minimal PNG decoder for tests: 8-bit, non-interlaced RGB, palette and RGBA images, which is
 * what the icon generator produces. Not a general purpose decoder.
 */
export interface DecodedPng {
	width: number;
	height: number;
	/** RGBA, 4 bytes per pixel, row by row. */
	pixels: Uint8Array;
}

const SIGNATURE = '89504e470d0a1a0a';
const CHANNELS: Record<number, number> = { 2: 3, 3: 1, 6: 4 };

function readChunks(buffer: Buffer): { type: string; data: Buffer }[] {
	const chunks: { type: string; data: Buffer }[] = [];
	let offset = 8;
	while (offset < buffer.length) {
		const length = buffer.readUInt32BE(offset);
		const type = buffer.toString('latin1', offset + 4, offset + 8);
		chunks.push({ type, data: buffer.subarray(offset + 8, offset + 8 + length) });
		offset += 12 + length; // length + type + data + CRC
	}
	return chunks;
}

function paeth(a: number, b: number, c: number): number {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	return pb <= pc ? b : c;
}

export function decodePng(buffer: Buffer): DecodedPng {
	if (buffer.subarray(0, 8).toString('hex') !== SIGNATURE) throw new Error('Not a PNG file');

	const chunks = readChunks(buffer);
	const header = chunks.find((chunk) => chunk.type === 'IHDR')?.data;
	if (!header) throw new Error('PNG has no IHDR chunk');

	const width = header.readUInt32BE(0);
	const height = header.readUInt32BE(4);
	const bitDepth = header[8];
	const colorType = header[9];
	const interlace = header[12];
	const channels = CHANNELS[colorType];
	if (bitDepth !== 8 || interlace !== 0 || !channels) {
		throw new Error(`Unsupported PNG (depth ${bitDepth}, colour type ${colorType})`);
	}

	const palette = chunks.find((chunk) => chunk.type === 'PLTE')?.data;
	if (colorType === 3 && !palette) throw new Error('Palette PNG has no PLTE chunk');
	const transparency = chunks.find((chunk) => chunk.type === 'tRNS')?.data;

	const compressed = Buffer.concat(
		chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data)
	);
	const raw = inflateSync(compressed);
	const stride = width * channels;
	const samples = Buffer.alloc(height * stride);

	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		for (let x = 0; x < stride; x++) {
			const left = x >= channels ? samples[y * stride + x - channels] : 0;
			const up = y > 0 ? samples[(y - 1) * stride + x] : 0;
			const upLeft = x >= channels && y > 0 ? samples[(y - 1) * stride + x - channels] : 0;
			let predictor: number;
			switch (filter) {
				case 0:
					predictor = 0;
					break;
				case 1:
					predictor = left;
					break;
				case 2:
					predictor = up;
					break;
				case 3:
					predictor = (left + up) >> 1;
					break;
				case 4:
					predictor = paeth(left, up, upLeft);
					break;
				default:
					throw new Error(`Unknown PNG filter ${filter}`);
			}
			samples[y * stride + x] = (line[x] + predictor) & 0xff;
		}
	}

	const pixels = new Uint8Array(width * height * 4);
	for (let i = 0; i < width * height; i++) {
		const out = i * 4;
		if (colorType === 3 && palette) {
			const index = samples[i];
			pixels[out] = palette[index * 3];
			pixels[out + 1] = palette[index * 3 + 1];
			pixels[out + 2] = palette[index * 3 + 2];
			pixels[out + 3] = transparency && index < transparency.length ? transparency[index] : 255;
		} else {
			pixels[out] = samples[i * channels];
			pixels[out + 1] = samples[i * channels + 1];
			pixels[out + 2] = samples[i * channels + 2];
			pixels[out + 3] = channels === 4 ? samples[i * channels + 3] : 255;
		}
	}

	return { width, height, pixels };
}

export function pixelAt(png: DecodedPng, x: number, y: number): [number, number, number, number] {
	const offset = (y * png.width + x) * 4;
	return [
		png.pixels[offset],
		png.pixels[offset + 1],
		png.pixels[offset + 2],
		png.pixels[offset + 3]
	];
}
