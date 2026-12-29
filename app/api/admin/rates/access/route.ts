import { getPublishedBranches } from '@/lib/cms'
import { assertCmsOrigin, requireCmsPermission } from '@/lib/cms-auth'
import { cmsError, cmsJson, cmsRequestId } from '@/lib/cms-http'
import { ensureCmsSchema } from '@/lib/cms-db'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const requestId = cmsRequestId(request)
  try {
    await requireCmsPermission('rates.manage')
    const db = await ensureCmsSchema()
    const [users, access, branches] = await Promise.all([
      db.execute(`SELECT id, name, email, role FROM cms_users
        WHERE status = 'ACTIVE' AND role = 'Website Editor' ORDER BY name`),
      db.execute('SELECT user_id, branch_id FROM rate_branch_access ORDER BY user_id, branch_id'),
      getPublishedBranches(),
    ])
    return cmsJson({
      users: users.rows,
      access: access.rows.map((row) => ({ userId: Number(row.user_id), branchId: String(row.branch_id) })),
      branches: branches.map(({ id, name, state }) => ({ id, name, state })),
    }, 200, requestId)
  } catch (error) {
    return cmsError(error, requestId)
  }
}

export async function POST(request: Request) {
  const requestId = cmsRequestId(request)
  try {
    assertCmsOrigin(request)
    await requireCmsPermission('rates.manage')
    const body = await request.json() as { userId?: unknown; branchIds?: unknown }
    const userId = Number(body.userId)
    const branchIds = Array.isArray(body.branchIds) ? [...new Set(body.branchIds.map(String))] : null
    const db = await ensureCmsSchema()
    const user = await db.execute({
      sql: `SELECT id FROM cms_users WHERE id = ? AND role = 'Website Editor' AND status = 'ACTIVE'`,
      args: [userId],
    })
    const knownBranches = await getPublishedBranches()
    if (!Number.isInteger(userId) || !user.rows.length || !branchIds ||
      branchIds.some((id) => !knownBranches.some((branch) => branch.id === id))) {
      return cmsJson({ error: 'Choose a valid Website Editor and branch list', code: 'VALIDATION_ERROR' }, 400, requestId)
    }

    const tx = await db.transaction('write')
    try {
      await tx.execute({ sql: 'DELETE FROM rate_branch_access WHERE user_id = ?', args: [userId] })
      for (const branchId of branchIds) {
        await tx.execute({
          sql: 'INSERT INTO rate_branch_access (user_id, branch_id) VALUES (?, ?)',
          args: [userId, branchId],
        })
      }
      await tx.commit()
    } catch (error) {
      if (!tx.closed) await tx.rollback()
      throw error
    } finally {
      tx.close()
    }
    return cmsJson({ saved: true, userId, branchIds }, 200, requestId)
  } catch (error) {
    return cmsError(error, requestId)
  }
}
