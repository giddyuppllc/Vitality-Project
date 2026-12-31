import { prisma } from '@/lib/prisma'

/**
 * Private (custom) programs. A program with at least one VipProgramAssignment
 * row is private: only the members it is assigned to see or use it. Every
 * other published program stays open to all, gated by its level as before.
 * Used by lib/vip/fitness/programs.ts and lib/vip/fitness/workouts.ts.
 */

/** Ids of every private program. */
export async function privateProgramIds(): Promise<string[]> {
  const rows = await prisma.vipProgramAssignment.findMany({ distinct: ['programId'], select: { programId: true } })
  return rows.map((r) => r.programId)
}

/** Ids of the private programs assigned to this member. */
export async function assignedProgramIds(userId: string): Promise<string[]> {
  const rows = await prisma.vipProgramAssignment.findMany({ where: { userId }, select: { programId: true } })
  return rows.map((r) => r.programId)
}

/** May this member see the program? (true for every public program) */
export async function canSeeProgram(programId: string, userId: string): Promise<boolean> {
  const rows = await prisma.vipProgramAssignment.findMany({ where: { programId }, select: { userId: true } })
  return rows.length === 0 || rows.some((r) => r.userId === userId)
}
