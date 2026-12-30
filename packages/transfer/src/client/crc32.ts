/** CRC-32 (ZIP's, polynomial 0xEDB88320), computed as bytes stream through. */

const TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/**
 * @param crc - the CRC of the bytes before, 0 at the start.
 * @param bytes - the next bytes.
 * @returns the CRC of all the bytes so far.
 */
export function crc32(crc: number, bytes: Uint8Array): number {
  let c = ~crc >>> 0
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 0xFF]! ^ (c >>> 8)
  return ~c >>> 0
}
