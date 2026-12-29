import { getPublicBranchOptions, getPublicBranchRates, getPublicRateSettings } from '@/lib/rate-management'

export const runtime = 'nodejs'
export const revalidate = 30

export async function GET(request: Request) {
  const url = new URL(request.url)
  const branchId = url.searchParams.get('branch')?.trim() || ''
  const [branches, settings] = await Promise.all([
    getPublicBranchOptions(),
    getPublicRateSettings(),
  ])

  if (!branchId) {
    return Response.json({
      branches,
      branchId: '',
      branchName: '',
      rates: [],
      updatedAt: null,
      stale: false,
      settings,
    }, {
      headers: {
        'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=300',
      },
    })
  }

  const selected = branches.find((branch) => branch.id === branchId)
  if (!selected) {
    return Response.json({ error: 'Unknown branch' }, {
      status: 404,
      headers: {
        'Cache-Control': 'no-store',
      },
    })
  }

  const result = await getPublicBranchRates(selected.id)
  return Response.json({
    branches,
    branchId: selected.id,
    branchName: selected.name,
    branchPhone: selected.phone,
    branchWhatsapp: selected.whatsapp,
    ...(result || {
      rates: [],
      updatedAt: null,
      stale: false,
      settings,
    }),
  }, {
    headers: {
      'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=300',
    },
  })
}
