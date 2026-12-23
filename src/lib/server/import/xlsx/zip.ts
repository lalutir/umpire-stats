// A bounded reader for the ZIP container of an uploaded .xlsx, on node:zlib only. An upload is
// untrusted, so everything is checked before it is believed:
//
//   - the file starts with the ZIP signature and has a plain end-of-central-directory record
//     (no ZIP64, no multi-disk archive, no archive comment games);
//   - the number of entries and the sum of their DECLARED uncompressed sizes are bounded before a
//     single byte is inflated;
//   - names are plain relative paths, without duplicates (also not by case);
//   - encrypted entries, unknown compression methods and macro parts are refused;
//   - each entry is inflated with an output cap equal to its declared size, then its length and
//     CRC-32 are verified, so a header that lies about the size cannot make a bomb.
//
// Nothing is written to disk: entries are inflated into memory, one at a time, on request.
// The limits are in ../limits.ts; the refusal codes in ./errors.ts.

import { crc32, inflateRawSync } from 'node:zlib';
import { MAX_XLSX_ENTRIES, MAX_XLSX_UNCOMPRESSED_BYTES } from '../limits';
import { ExcelUploadError } from './errors';

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_RECORD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const END_RECORD_SIZE = 22;
const CENTRAL_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
/** The comment of the end record is at most 65535 bytes, so it is found within this distance. */
const MAX_COMMENT = 0xffff;

export interface ZipEntry {
	name: string;
	method: 0 | 8;
	crc: number;
	compressedSize: number;
	size: number;
	localOffset: number;
}

/** Entries that make a workbook a macro workbook. */
const MACRO_PART = /(^|\/)(vbaProject\.bin|vbaData\.xml)$|^xl\/macrosheets\//i;

function unsafeName(name: string): boolean {
	return (
		name.length === 0 ||
		name.length > 255 ||
		name.includes('\0') ||
		name.includes('\\') ||
		name.startsWith('/') ||
		/^[a-zA-Z]:/.test(name) ||
		name.split('/').some((part) => part === '..')
	);
}

export class ZipArchive {
	private readonly entries = new Map<string, ZipEntry>();
	private readonly buffer: Buffer;

	constructor(bytes: Uint8Array) {
		const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		this.buffer = buffer;
		if (buffer.length < END_RECORD_SIZE || buffer.readUInt32LE(0) !== LOCAL_HEADER) {
			throw new ExcelUploadError('bad_zip');
		}
		const end = findEndRecord(buffer);

		const diskNumber = buffer.readUInt16LE(end + 4);
		const centralDisk = buffer.readUInt16LE(end + 6);
		const onThisDisk = buffer.readUInt16LE(end + 8);
		const total = buffer.readUInt16LE(end + 10);
		const centralSize = buffer.readUInt32LE(end + 12);
		const centralOffset = buffer.readUInt32LE(end + 16);
		if (
			total === 0xffff ||
			centralSize === 0xffffffff ||
			centralOffset === 0xffffffff ||
			(end >= 20 && buffer.readUInt32LE(end - 20) === ZIP64_LOCATOR)
		) {
			throw new ExcelUploadError('unsupported_zip');
		}
		if (diskNumber !== 0 || centralDisk !== 0 || onThisDisk !== total) {
			throw new ExcelUploadError('unsupported_zip');
		}
		if (total > MAX_XLSX_ENTRIES) throw new ExcelUploadError('too_many_entries');
		if (total === 0 || centralOffset + centralSize > end) throw new ExcelUploadError('bad_zip');

		let at = centralOffset;
		let declaredTotal = 0;
		const lowerNames = new Set<string>();
		for (let index = 0; index < total; index += 1) {
			if (at + CENTRAL_HEADER_SIZE > centralOffset + centralSize) throw new ExcelUploadError('bad_zip');
			if (buffer.readUInt32LE(at) !== CENTRAL_HEADER) throw new ExcelUploadError('bad_zip');
			const flags = buffer.readUInt16LE(at + 8);
			const method = buffer.readUInt16LE(at + 10);
			const crc = buffer.readUInt32LE(at + 16);
			const compressedSize = buffer.readUInt32LE(at + 20);
			const size = buffer.readUInt32LE(at + 24);
			const nameLength = buffer.readUInt16LE(at + 28);
			const extraLength = buffer.readUInt16LE(at + 30);
			const commentLength = buffer.readUInt16LE(at + 32);
			const localOffset = buffer.readUInt32LE(at + 42);
			const next = at + CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLength;
			if (next > centralOffset + centralSize) throw new ExcelUploadError('bad_zip');
			const name = buffer.toString('utf8', at + CENTRAL_HEADER_SIZE, at + CENTRAL_HEADER_SIZE + nameLength);
			at = next;

			if (unsafeName(name)) throw new ExcelUploadError('bad_entry');
			if (lowerNames.has(name.toLowerCase())) throw new ExcelUploadError('bad_entry');
			lowerNames.add(name.toLowerCase());
			if (MACRO_PART.test(name)) throw new ExcelUploadError('macros');
			// Bit 0: encrypted; bit 6: strong encryption; bit 13: masked local headers.
			if ((flags & 0x2041) !== 0) throw new ExcelUploadError('unsupported_zip');
			if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
				throw new ExcelUploadError('unsupported_zip');
			}
			if (name.endsWith('/')) continue; // a folder entry carries nothing
			if (method !== 0 && method !== 8) throw new ExcelUploadError('unsupported_zip');

			declaredTotal += size;
			if (declaredTotal > MAX_XLSX_UNCOMPRESSED_BYTES) throw new ExcelUploadError('too_big_unpacked');
			this.entries.set(name, { name, method, crc, compressedSize, size, localOffset });
		}
	}

	names(): string[] {
		return [...this.entries.keys()];
	}

	/**
	 * The inflated bytes of one entry, or null when there is no such entry. Throws bad_entry when the
	 * entry is damaged or its headers lie about its size or checksum.
	 */
	read(name: string): Buffer | null {
		const entry = this.entries.get(name);
		if (!entry) return null;
		const { buffer } = this;
		const at = entry.localOffset;
		if (at + LOCAL_HEADER_SIZE > buffer.length || buffer.readUInt32LE(at) !== LOCAL_HEADER) {
			throw new ExcelUploadError('bad_entry');
		}
		const start = at + LOCAL_HEADER_SIZE + buffer.readUInt16LE(at + 26) + buffer.readUInt16LE(at + 28);
		const stop = start + entry.compressedSize;
		if (stop > buffer.length) throw new ExcelUploadError('bad_entry');
		const data = buffer.subarray(start, stop);

		let out: Buffer;
		if (entry.method === 0) {
			if (entry.compressedSize !== entry.size) throw new ExcelUploadError('bad_entry');
			out = Buffer.from(data);
		} else {
			try {
				// The cap is the declared size: an entry that inflates to more is lying about it.
				out = inflateRawSync(data, { maxOutputLength: Math.max(1, entry.size) });
			} catch {
				throw new ExcelUploadError('bad_entry');
			}
		}
		if (out.length !== entry.size || (crc32(out) >>> 0) !== entry.crc) {
			throw new ExcelUploadError('bad_entry');
		}
		return out;
	}
}

function findEndRecord(buffer: Buffer): number {
	const lowest = Math.max(0, buffer.length - END_RECORD_SIZE - MAX_COMMENT);
	for (let at = buffer.length - END_RECORD_SIZE; at >= lowest; at -= 1) {
		if (buffer.readUInt32LE(at) !== END_RECORD) continue;
		// The comment must reach exactly to the end of the file.
		if (at + END_RECORD_SIZE + buffer.readUInt16LE(at + 20) === buffer.length) return at;
	}
	throw new ExcelUploadError('bad_zip');
}

export function openZip(bytes: Uint8Array): ZipArchive {
	return new ZipArchive(bytes);
}
