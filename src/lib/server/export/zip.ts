// A small ZIP writer on node:zlib for the full export (docs/decisions/0012-full-export.md). It
// hands out the bytes entry by entry, so the archive is never held as a whole. No ZIP64: more
// than 65534 entries or 4 GiB is refused loudly instead of writing a damaged archive.

import { crc32, deflateRawSync } from 'node:zlib';

export const ZIP_MAX_ENTRIES = 0xfffe;
export const ZIP_MAX_BYTES = 0xfffffffe;

/** General purpose bit 11: names are UTF-8. */
const UTF8_NAMES = 0x0800;
const VERSION = 20;

export interface ZipWriter {
	/** The local header and data of one file. `store` skips compression (already compressed). */
	entry(name: string, data: Buffer, options?: { store?: boolean }): Buffer[];
	/** The central directory and end record. Nothing may be added afterwards. */
	finish(): Buffer;
}

/** MS-DOS date and time (UTC), two seconds precise, from 1980 on. */
function dosDateTime(at: Date): { time: number; date: number } {
	return {
		time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
		date:
			(Math.max(0, at.getUTCFullYear() - 1980) << 9) |
			((at.getUTCMonth() + 1) << 5) |
			at.getUTCDate()
	};
}

export function createZipWriter(at: Date): ZipWriter {
	const { time, date } = dosDateTime(at);
	const central: Buffer[] = [];
	let offset = 0;
	let finished = false;

	return {
		entry(name, data, options = {}) {
			if (finished) throw new Error('The ZIP is already finished');
			const nameBytes = Buffer.from(name, 'utf8');
			const method = options.store ? 0 : 8;
			const body = options.store ? data : deflateRawSync(data);
			const end = offset + 30 + nameBytes.length + body.length;
			if (central.length / 2 >= ZIP_MAX_ENTRIES) throw new Error('Too many files for one ZIP');
			if (nameBytes.length > 0xffff || data.length > ZIP_MAX_BYTES || end > ZIP_MAX_BYTES) {
				throw new Error(`Too large for one ZIP at ${name}`);
			}
			const crc = crc32(data) >>> 0;

			const local = Buffer.alloc(30);
			local.writeUInt32LE(0x04034b50, 0);
			local.writeUInt16LE(VERSION, 4);
			local.writeUInt16LE(UTF8_NAMES, 6);
			local.writeUInt16LE(method, 8);
			local.writeUInt16LE(time, 10);
			local.writeUInt16LE(date, 12);
			local.writeUInt32LE(crc, 14);
			local.writeUInt32LE(body.length, 18);
			local.writeUInt32LE(data.length, 22);
			local.writeUInt16LE(nameBytes.length, 26);

			const record = Buffer.alloc(46);
			record.writeUInt32LE(0x02014b50, 0);
			record.writeUInt16LE(VERSION, 4);
			// version needed, flags, method, time, date, crc, sizes and name length, as above
			local.copy(record, 6, 4, 28);
			record.writeUInt32LE(offset, 42);
			central.push(record, nameBytes);
			offset = end;
			return [local, nameBytes, body];
		},

		finish() {
			finished = true;
			const directory = Buffer.concat(central);
			const count = central.length / 2;
			const end = Buffer.alloc(22);
			end.writeUInt32LE(0x06054b50, 0);
			end.writeUInt16LE(count, 8);
			end.writeUInt16LE(count, 10);
			end.writeUInt32LE(directory.length, 12);
			end.writeUInt32LE(offset, 16);
			return Buffer.concat([directory, end]);
		}
	};
}
