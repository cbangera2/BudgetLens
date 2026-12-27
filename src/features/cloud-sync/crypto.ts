// End-to-end encryption for device sync. Everything is derived from the sync
// code, which never leaves the person's devices: the server is told only a
// vault id and an access token, neither of which can recover the key.

const CODE_BYTES = 20
// Crockford base32: no I, L, O or U to misread.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const VALID_CODE = new RegExp(`^[${ALPHABET}]{${(CODE_BYTES * 8) / 5}}$`)

export interface VaultKeys {
  vaultId: string
  token: string
  key: CryptoKey
}

export function formatCode(code: string): string {
  return code.match(/.{1,4}/g)?.join("-") ?? code
}

export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_BYTES))
  let bits = 0
  let value = 0
  let code = ""
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0x1fff
    bits += 8
    while (bits >= 5) {
      bits -= 5
      code += ALPHABET[(value >>> bits) & 31]
    }
  }
  return code
}

/** The code as stored, or null when what was typed cannot be one. */
export function parseCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1")
  return VALID_CODE.test(code) ? code : null
}

const encoder = new TextEncoder()

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("")

export async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)))
}

export async function deriveKeys(code: string): Promise<VaultKeys> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(code), "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ])
  const params = (info: string) => ({
    name: "HKDF",
    hash: "SHA-256",
    salt: encoder.encode("budgetlens-sync-v1"),
    info: encoder.encode(info),
  })
  const [vaultId, token, key] = await Promise.all([
    crypto.subtle.deriveBits(params("vault"), base, 128),
    crypto.subtle.deriveBits(params("token"), base, 256),
    crypto.subtle.deriveKey(params("key"), base, { name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]),
  ])
  return { vaultId: hex(vaultId), token: hex(token), key }
}

async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  transform: GenericTransformStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(bytes).body!.pipeThrough(transform)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const IV_BYTES = 12

/** Compress, then encrypt. Bound to its vault, so a copy cannot be moved to another. */
export async function seal(text: string, keys: VaultKeys): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const packed = await pipe(encoder.encode(text), new CompressionStream("gzip"))
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(keys.vaultId) },
    keys.key,
    packed,
  )
  const out = new Uint8Array(IV_BYTES + sealed.byteLength)
  out.set(iv)
  out.set(new Uint8Array(sealed), IV_BYTES)
  return out
}

export async function open(data: Uint8Array<ArrayBuffer>, keys: VaultKeys): Promise<string> {
  const packed = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: data.slice(0, IV_BYTES),
      additionalData: encoder.encode(keys.vaultId),
    },
    keys.key,
    data.slice(IV_BYTES),
  )
  const bytes = await pipe(new Uint8Array(packed), new DecompressionStream("gzip"))
  return new TextDecoder().decode(bytes)
}
