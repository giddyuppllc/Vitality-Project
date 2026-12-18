import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import { z } from 'zod'
import {
  CoaFileError,
  assertProductSlug,
  documentUrlSchema,
  saveCoaFile,
  textFields,
  uploadedFile,
} from '@/lib/coa-files'
import { revalidateCatalog } from '@/lib/catalog-cache'

// ── GET /api/admin/coa?q=... — list / search ─────────────────────────────────
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const url = new URL(req.url)
  const q = (url.searchParams.get('q') ?? '').trim()
  const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10), 200)

  const where = q
    ? {
        OR: [
          { productName: { contains: q, mode: 'insensitive' as const } },
          { productSlug: { contains: q, mode: 'insensitive' as const } },
          { lotNumber: { contains: q, mode: 'insensitive' as const } },
          { variant: { contains: q, mode: 'insensitive' as const } },
        ],
      }
    : {}

  const records = await prisma.certificateOfAnalysis.findMany({
    where,
    orderBy: [{ productName: 'asc' }, { createdAt: 'desc' }],
    take: limit,
  })

  return NextResponse.json({ records })
}

// ── POST /api/admin/coa — upload new CoA (multipart/form-data) ───────────────
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const formData = await req.formData()

  const schema = z.object({
    productName: z.string().min(1),
    productSlug: z.string().optional(),
    variant: z.string().optional(),
    lotNumber: z.string().min(1),
    testDate: z.string().optional(),
    expiryDate: z.string().optional(),
    purity: z.string().optional(),
    testingLab: z.string().optional(),
    notes: z.string().optional(),
    // external URL alternative to file upload
    documentUrl: documentUrlSchema.optional(),
  })

  const fields = textFields(formData)

  let parsed
  try {
    parsed = schema.parse(fields)
  } catch (err) {
    const msg =
      err instanceof z.ZodError
        ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        : 'Invalid form data'
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  let documentUrl = parsed.documentUrl ?? ''
  let fileName: string | null = null
  let productSlug: string | null
  try {
    productSlug = await assertProductSlug(parsed.productSlug)
    const file = uploadedFile(formData)
    if (file) ({ documentUrl, fileName } = await saveCoaFile(file))
  } catch (err) {
    if (err instanceof CoaFileError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }

  if (!documentUrl) {
    return NextResponse.json(
      { error: 'Provide either a file upload or an external documentUrl' },
      { status: 400 },
    )
  }

  const created = await prisma.certificateOfAnalysis.create({
    data: {
      productName: parsed.productName.trim(),
      productSlug,
      variant: parsed.variant?.trim() || null,
      lotNumber: parsed.lotNumber.trim(),
      documentUrl,
      fileName,
      testDate: parsed.testDate ? new Date(parsed.testDate) : null,
      expiryDate: parsed.expiryDate ? new Date(parsed.expiryDate) : null,
      purity: parsed.purity?.trim() || null,
      testingLab: parsed.testingLab?.trim() || null,
      notes: parsed.notes?.trim() || null,
      uploadedById: session.user.id ?? null,
      uploadedByName: session.user.name ?? session.user.email ?? null,
    },
  })

  await logAudit({
    userId: session.user.id ?? undefined,
    userEmail: session.user.email ?? undefined,
    action: 'coa.create',
    entityType: 'CertificateOfAnalysis',
    entityId: created.id,
    metadata: JSON.stringify({ productName: created.productName, lotNumber: created.lotNumber }),
  }).catch(() => {})

  revalidateCatalog() // store pages read cached catalogue data
  return NextResponse.json({ record: created }, { status: 201 })
}
