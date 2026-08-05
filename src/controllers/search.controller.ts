import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { globalSearchService } from '../services/common/search/globalSearch.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { GlobalSearchQuery } from '../validators/commonFeatures.validator.js'

export const globalSearch = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as GlobalSearchQuery
  const data = await globalSearchService.search(req, {
    q: query.q,
    types: query.types,
    limit: query.limit,
  })
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listSearchTypes = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(
    res,
    { types: globalSearchService.listTypes() },
    'OK',
    HTTP_STATUS.OK,
    String(getRequestId(req)),
  )
})
