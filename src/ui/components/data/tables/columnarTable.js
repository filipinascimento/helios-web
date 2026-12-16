// Loaded only for binary tables. Keep 64-bit IDs as integers until they become text.
import { CompressionType, setCompressionCodec, tableFromIPC } from '@uwdata/flechette';
import { parquetMetadataAsync, parquetRead, parquetSchema } from 'hyparquet';
import { compressors, decompressZstd } from 'hyparquet-compressors';
import { decompress } from 'lz4js';

function cell(value) {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value, (_, v) => typeof v === 'bigint' ? String(v) : v);
  return String(value);
}

/** Decode a Parquet or Feather V2 file into the same rows used by CSV import. */
export async function decodeColumns(file, format, signal) {
  signal?.throwIfAborted();
  if (format === 'parquet') {
    const metadata = await parquetMetadataAsync(file);
    const header = parquetSchema(metadata).children.map((field) => field.element.name);
    let data;
    await parquetRead({ file, metadata, compressors, onComplete: (rows) => { data = rows; } });
    signal?.throwIfAborted();
    for (const row of data) {
      for (let index = 0; index < row.length; index += 1) row[index] = cell(row[index]);
    }
    return { header, data };
  }
  setCompressionCodec(CompressionType.LZ4_FRAME, { decode: decompress });
  setCompressionCodec(CompressionType.ZSTD, { decode: (bytes, size) => decompressZstd(bytes, new Uint8Array(size)) });
  const table = tableFromIPC(new Uint8Array(file), { useBigInt: true });
  const header = table.schema.fields.map((field) => field.name);
  const columns = header.map((_, i) => table.getChildAt(i));
  const data = Array.from({ length: table.numRows }, (_, i) => columns.map((column) => cell(column.get(i))));
  return { header, data };
}
