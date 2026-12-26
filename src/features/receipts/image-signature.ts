const SIGNATURES: readonly (readonly [offset: number, bytes: string])[] = [
  [0, "\xff\xd8\xff"], // JPEG
  [0, "\x89PNG"],
  [0, "GIF8"],
  [8, "WEBP"],
  [4, "ftyp"], // HEIC and AVIF
  [0, "BM"],
]

/** The file's first bytes, since its name and type are only claims. */
export async function looksLikeImage(file: Blob): Promise<boolean> {
  const head = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => {
      const { result } = reader
      resolve(new Uint8Array(result instanceof ArrayBuffer ? result : new ArrayBuffer(0)))
    })
    reader.addEventListener("error", () => reject(reader.error))
    reader.readAsArrayBuffer(file.slice(0, 16))
  })
  return SIGNATURES.some(([offset, bytes]) =>
    Array.from({ length: bytes.length }, (_, index) => index).every(
      (index) => head[offset + index] === bytes.charCodeAt(index),
    ),
  )
}
