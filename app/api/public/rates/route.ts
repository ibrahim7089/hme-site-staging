import { getPublishedBranches } from '@/lib/cms'
import { getPublicBranchRates } from '@/lib/rate-management'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const branches = await getPublishedBranches()
  const branchId = url.searchParams.get('branch_id') || ''
  const selected = branches.find((branch) => branch.id === branchId)
  const rates = selected ? await getPublicBranchRates(selected.id) : null
  return Response.json({
    branches: branches.map(({ id, name, state, kind }) => ({ id, name, state, kind: kind || 'branch' })),
    branchId: selected?.id || '',
    branchName: selected?.name || '',
    ...(rates || {}),
  }, {
    headers: {
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
    },
  })
}
