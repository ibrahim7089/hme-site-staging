import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { assertCmsOrigin, requireCmsPermission } from '@/lib/cms-auth'
import { cmsError, cmsJson, cmsRequestId } from '@/lib/cms-http'

export const runtime = 'nodejs'

const MAX_VIDEO_BYTES = 25 * 1024 * 1024
const VIDEO_TYPES = ['video/mp4', 'video/webm']

class InvalidVideoPathError extends Error {}

export async function POST(request: Request) {
  const requestId = cmsRequestId(request)
  try {
    const body: HandleUploadBody = await request.json()
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        assertCmsOrigin(request)
        await requireCmsPermission('publishing.create')

        if (!/^cms\/videos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$/i.test(pathname)) {
          throw new InvalidVideoPathError('Invalid video upload path')
        }

        return {
          allowedContentTypes: VIDEO_TYPES,
          maximumSizeInBytes: MAX_VIDEO_BYTES,
          addRandomSuffix: false,
        }
      },
    })
    return Response.json(response)
  } catch (error) {
    if (error instanceof InvalidVideoPathError) {
      return cmsJson({ error: error.message, code: 'INVALID_VIDEO_PATH', request_id: requestId }, 400, requestId)
    }
    return cmsError(error, requestId)
  }
}
