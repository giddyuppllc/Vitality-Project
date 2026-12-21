import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'crypto'
import { z } from 'zod'
import { cookies } from 'next/headers'
import { notifyEmail } from '@/lib/notify'
import { welcomeEmail, emailVerification } from '@/lib/email-templates'
import { TRAINER_ATTRIBUTION_COOKIE, attributeUserToTrainer } from '@/lib/trainer'
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit'
import { REFERRAL_COOKIE, recordCustomerReferral } from '@/lib/customer-referral'

// Username: 3–24 chars, alphanumeric + underscore + dash + dot, must
// start with a letter or digit. Case-insensitive uniqueness enforced
// downstream by lowercasing before write.
const USERNAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,23}$/

const schema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name').max(100, 'Name is too long'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  // Optional — accounts that don't pick one stay email-only
  username: z
    .string()
    .regex(USERNAME_REGEX, 'Username must be 3-24 chars (letters, numbers, _ . -); start with a letter or digit')
    .optional()
    .or(z.literal('').transform(() => undefined)),
})

export async function POST(req: NextRequest) {
  // Throttle account creation per IP — deters credential-stuffing / mass
  // signup abuse.
  const limited = checkRateLimit(req, 'register', { limit: 10, windowMs: 60_000 })
  if (!limited.allowed) return tooManyRequests(limited.retryAfter)

  try {
    const body = await req.json()
    const { name, email, password, username } = schema.parse(body)
    const usernameLower = username?.toLowerCase()

    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } })
    if (existing) {
      return NextResponse.json({ error: 'Email already in use' }, { status: 400 })
    }

    if (usernameLower) {
      const usernameClash = await prisma.user.findUnique({ where: { username: usernameLower } })
      if (usernameClash) {
        return NextResponse.json({ error: 'Username already taken' }, { status: 400 })
      }
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const verifyToken = randomBytes(32).toString('hex')

    const user = await prisma.user.create({
      data: {
        name,
        email: email.toLowerCase(),
        username: usernameLower,
        passwordHash,
        verifyToken,
      },
    })

    // Trainer attribution (if visitor arrived via /join/<code>) — non-blocking
    try {
      const cookieStore = await cookies()
      const trainerCode = cookieStore.get(TRAINER_ATTRIBUTION_COOKIE)?.value
      if (trainerCode) {
        await attributeUserToTrainer(user.id, trainerCode)
        // Clear the cookie so it doesn't auto-attribute future signups on
        // this device (e.g. spouse signing up next)
        cookieStore.delete(TRAINER_ATTRIBUTION_COOKIE)
      }
    } catch (err) {
      console.error('Trainer attribution on signup failed:', err)
      // Never block account creation on attribution
    }

    // Refer a friend: the /invite/<code> cookie, if any (never blocks signup).
    try {
      const cookieStore = await cookies()
      const friendCode = cookieStore.get(REFERRAL_COOKIE)?.value
      if (friendCode) {
        await recordCustomerReferral(user.id, friendCode)
        cookieStore.delete(REFERRAL_COOKIE)
      }
    } catch (err) {
      console.error('Referral attribution on signup failed:', err)
    }

    // Fire-and-forget — never block the signup flow on email delivery
    void (async () => {
      try {
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://vitalityproject.global'
        const verifyUrl = `${baseUrl}/api/account/verify-email?token=${verifyToken}`

        await notifyEmail({
          key: 'account.welcome',
          dedupeKey: user.id,
          to: user.email,
          userId: user.id,
          content: () => welcomeEmail({ name }),
        })
        await notifyEmail({
          key: 'account.verify_email',
          dedupeKey: `${user.id}:${verifyToken}`,
          to: user.email,
          userId: user.id,
          content: () => emailVerification({ name, verifyUrl }),
        })
      } catch (err) {
        console.error('Registration email send failed:', err)
      }
    })()

    return NextResponse.json({ id: user.id, email: user.email }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0].message }, { status: 400 })
    }
    return NextResponse.json({ error: 'Registration failed' }, { status: 500 })
  }
}
