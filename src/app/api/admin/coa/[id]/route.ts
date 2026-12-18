import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { logAudit } from '@/lib/audit'
import {
  CoaFileError,
  assertProductSlug,
  documentUrlSchema,
  removeCoaFile,
  saveCoaFile,
  textFields,
  uploadedFile,
} from '@/lib/coa-files'
import { revalidateCatalog } from '@/lib/catalog-cache'

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  return session && session.user.role === 'ADMIN' ? session : null
}

// Optional text: "" clears the field, absent leaves it alone.
const optText = z.string().trim().optional()
const optDate = z
  .string()
  .trim()
  .refine((d) => d === '' || !Number.isNaN(new Date(d).getTime()), 'Invalid date')
  .optional()

const patchSchema = z.object({
  productName: z.string().trim().min(1, 'Peptide name is required').optional(),
  productSlug: optText,
  variant: optText,
  lotNumber: z.string().trim().min(1, 'Lot number is required').optional(),
  testDate: optDate,
  expiryDate: optDate,
  purity: optText,
  testingLab: optText,
  notes: optText,
  documentUrl: documentUrlSchema.optional(),
})

const orNull = (v: string | undefined) => (v === undefined ? undefined : v || null)
const dateOrNull = (v: string | undefined) => (v === undefined ? undefined : v ? new Date(v) : null)

/**
 * PATCH /api/admin/coa/:id — edit a certificate (multipart/form-data).
 * Send only the fields that change. A new `file` replaces the stored document;
 * the old file is removed only after the record points at the new one.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const existing = await prisma.certificateOfAnalysis.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const formData = await req.formData()
  const parsed = patchSchema.safeParse(textFields(formData))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') },
      { status: 400 },
    )
  }
  const f = parsed.data

  let productSlug: string | null | undefined
  let saved: { documentUrl: string; fileName: string } | null = null
  try {
    if (f.productSlug !== undefined) productSlug = await assertProductSlug(f.productSlug)
    const file = uploadedFile(formData)
    if (file) saved = await saveCoaFile(file)
  } catch (err) {
    if (err instanceof CoaFileError) return NextResponse.json({ error: err.message }, { status: err.status })
    throw err
  }

  let documentUrl: string | undefined
  let fileName: string | null | undefined
  if (saved) {
    documentUrl = saved.documentUrl
    fileName = saved.fileName
  } else if (f.documentUrl !== undefined && f.documentUrl !== '' && f.documentUrl !== existing.documentUrl) {
    documentUrl = f.documentUrl
    fileName = null
  }

  const updated = await prisma.certificateOfAnalysis.update({
    where: { id },
    data: {
      productName: f.productName,
      productSlug,
      variant: orNull(f.variant),
      lotNumber: f.lotNumber,
      testDate: dateOrNull(f.testDate),
      expiryDate: dateOrNull(f.expiryDate),
      purity: orNull(f.purity),
      testingLab: orNull(f.testingLab),
      notes: orNull(f.notes),
      documentUrl,
      fileName,
    },
  })

  // The record now points at the new document; drop the old uploaded file.
  if (documentUrl && existing.documentUrl !== documentUrl) await removeCoaFile(existing.documentUrl)

  await logAudit({
    userId: session.user.id ?? undefined,
    userEmail: session.user.email ?? undefined,
    action: 'coa.update',
    entityType: 'CertificateOfAnalysis',
    entityId: id,
    metadata: JSON.stringify({
      productName: updated.productName,
      lotNumber: updated.lotNumber,
      replacedDocument: Boolean(documentUrl),
    }),
  }).catch(() => {})

  revalidateCatalog() // store pages read cached catalogue data
  return NextResponse.json({ record: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const existing = await prisma.certificateOfAnalysis.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  await prisma.certificateOfAnalysis.delete({ where: { id } })
  await removeCoaFile(existing.documentUrl)

  await logAudit({
    userId: session.user.id ?? undefined,
    userEmail: session.user.email ?? undefined,
    action: 'coa.delete',
    entityType: 'CertificateOfAnalysis',
    entityId: id,
    metadata: JSON.stringify({ productName: existing.productName, lotNumber: existing.lotNumber }),
  }).catch(() => {})

  revalidateCatalog() // store pages read cached catalogue data
  return NextResponse.json({ ok: true })
}
