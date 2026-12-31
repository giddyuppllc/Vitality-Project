import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

/**
 * Encryption at rest for the owner's LLM API key (AiProviderConfig.apiKeyEnc).
 *
 * AES-256-GCM. The 32-byte key is derived (SHA-256, with a purpose label) from
 * AI_KEY_SECRET when set, else NEXTAUTH_SECRET — a secret the server already
 * has, so no new secret is needed. Stored as "v1:<iv>:<tag>:<ciphertext>",
 * each part base64. The plain key only ever exists in server memory for the
 * length of one provider call; it is never returned to a browser, logged, or
 * written to the audit log.
 *
 * Changing NEXTAUTH_SECRET makes a stored key unreadable: decryptSecret()
 * returns null and the admin page shows "re-enter the key".
 */
function derivedKey(): Buffer {
  const raw = process.env.AI_KEY_SECRET || process.env.NEXTAUTH_SECRET
  if (!raw) throw new Error('AI_KEY_SECRET / NEXTAUTH_SECRET is not set')
  return createHash('sha256').update(`vp-ai-provider-key:v1:${raw}`).digest()
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', derivedKey(), iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  const tag = c.getAuthTag()
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`
}

/** The plain key, or null when the value is missing, tampered with or was encrypted under another secret. */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null
  const [v, iv, tag, ct] = stored.split(':')
  if (v !== 'v1' || !iv || !tag || !ct) return null
  try {
    const d = createDecipheriv('aes-256-gcm', derivedKey(), Buffer.from(iv, 'base64'))
    d.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** The last four characters, for "key ending …abcd" in the admin. */
export function last4(plain: string): string {
  const t = plain.trim()
  return t.length <= 4 ? '' : t.slice(-4)
}
