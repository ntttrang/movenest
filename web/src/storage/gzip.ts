/**
 * Gzip a UTF-8 string in the browser (CompressionStream) or Node (zlib).
 */
export async function gzipString(raw: string): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }
  const { gzipSync } = await import('node:zlib')
  return gzipSync(Buffer.from(raw, 'utf8'))
}

export async function gunzipToString(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream !== 'undefined') {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'))
    return await new Response(stream).text()
  }
  const { gunzipSync } = await import('node:zlib')
  return gunzipSync(Buffer.from(bytes)).toString('utf8')
}
