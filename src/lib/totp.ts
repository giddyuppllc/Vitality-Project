import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Time-based one-time passwords (RFC 6238 over RFC 4226 HOTP), SHA-1, 6
 * digits, 30-second steps — what every authenticator app (Google
 * Authenticator, 1Password, Authy, …) expects by default. node:crypto only.
 */

export const TOTP_STEP_SECONDS = 30
export const TOTP_DIGITS = 6
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx === -1) throw new Error('Invalid base32')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** 160-bit random secret, base32 (the RFC 4226 recommended length). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

export function timeStep(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS)
}

export function hotp(secretB32: string, counter: number): string {
  const key = base32Decode(secretB32)
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const h = createHmac('sha1', key).update(msg).digest()
  const offset = h[h.length - 1] & 0xf
  const bin = ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3]
  return String(bin % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0')
}

export function totpCode(secretB32: string, nowMs = Date.now()): string {
  return hotp(secretB32, timeStep(nowMs))
}

/**
 * The time step the code matches within ±`window` steps (clock drift), or
 * null. Callers enforce replay protection by refusing any step at or below the
 * last one accepted.
 */
export function matchTotp(secretB32: string, code: string, nowMs = Date.now(), window = 1): number | null {
  const c = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(c)) return null
  const now = timeStep(nowMs)
  const given = Buffer.from(c)
  let found: number | null = null
  for (let d = -window; d <= window; d++) {
    const expect = Buffer.from(hotp(secretB32, now + d))
    // Check every step (no early exit) so timing does not reveal which matched.
    if (timingSafeEqual(expect, given) && found === null) found = now + d
  }
  return found
}

/** otpauth:// URI an authenticator app understands (tap-to-add on phones). */
export function otpauthUrl(opts: { secret: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${opts.issuer}:${opts.account}`)
  const qs = new URLSearchParams({
    secret: opts.secret,
    issuer: opts.issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  })
  return `otpauth://totp/${label}?${qs.toString()}`
}
