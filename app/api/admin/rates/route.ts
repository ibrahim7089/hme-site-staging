import { randomUUID } from 'node:crypto'
import { getPublishedBranches } from '@/lib/cms'
import {
  assertCmsOrigin,
  requireCmsPermission,
  type CmsUser,
} from '@/lib/cms-auth'
import { cmsError, cmsJson, cmsRequestId } from '@/lib/cms-http'
import { ensureCmsSchema } from '@/lib/cms-db'
import { invalidateBranchRates } from '@/lib/cms-cache'
import { getRateBranchAccess, listManagedRateData, validDecimal } from '@/lib/rate-management'

export const runtime = 'nodejs'

type Entry = { itemId: string; buy: string; sell: string; enabled?: boolean }
type DbRow = Record<string, unknown>
type CsvPreviewRow = {
  row: number
  branchId: string
  branchName: string
  currency: string
  tierLabel: string
  itemId: string
  oldBuy: string
  oldSell: string
  oldEnabled: boolean | null
  newBuy: string
  newSell: string
  newEnabled: boolean | null
  percentChange: number | null
  warning: boolean
  status: 'Changed' | 'Unchanged' | 'Error'
  message: string
}

type CsvPreview = {
  rows: CsvPreviewRow[]
  summary: { changed: number; unchanged: number; errors: number }
  errors: Array<{ row: number; message: string }>
  canApply: boolean
  fileName: string
}

function errorResponse(error: unknown, requestId: string) {
  if (error && typeof error === 'object' && 'status' in error && 'code' in error &&
    typeof error.status === 'number' && typeof error.code === 'string') {
    const details = 'errors' in error && Array.isArray(error.errors) ? { errors: error.errors } : {}
    return cmsJson({
      error: error instanceof Error ? error.message : 'Rate request failed',
      code: error.code,
      request_id: requestId,
      ...details,
    }, error.status, requestId)
  }
  return cmsError(error, requestId)
}

async function assertBranchAccess(user: CmsUser, branchId: string) {
  if (user.role === 'Admin') return
  const access = await getRateBranchAccess(user.id)
  if (!access.some((entry) => entry.branchId === branchId)) {
    throw Object.assign(new Error('You do not have rate access for this branch'), { status: 403, code: 'BRANCH_ACCESS_DENIED' })
  }
}

function validPair(buyValue: unknown, sellValue: unknown) {
  const buy = validDecimal(buyValue)
  const sell = validDecimal(sellValue)
  return buy && sell && Number(buy) <= Number(sell) ? { buy, sell } : null
}

async function effectiveRate(executor: { execute: (query: { sql: string; args: Array<string | number> }) => Promise<{ rows: unknown[] }> }, branchId: string, itemId: string) {
  const result = await executor.execute({
    sql: `SELECT br.buy AS branch_buy, br.sell AS branch_sell, br.is_override,
        br.enabled AS branch_enabled,
        b.buy AS base_buy, b.sell AS base_sell,
        COALESCE(a.buy_offset, '0') AS buy_offset,
        COALESCE(a.sell_offset, '0') AS sell_offset
      FROM rate_items i
      LEFT JOIN rate_branch br ON br.rate_item_id = i.id AND br.branch_id = ?
      LEFT JOIN rate_base b ON b.rate_item_id = i.id
      LEFT JOIN rate_branch_adjustments a ON a.branch_id = ?
      WHERE i.id = ?`,
    args: [branchId, branchId, itemId],
  })
  const row = result.rows[0] as DbRow | undefined
  if (!row) throw Object.assign(new Error('Rate item was not found'), { status: 404, code: 'RATE_ITEM_NOT_FOUND' })
  const enabled = Number(row.branch_enabled) === 1
  const overridePair = Number(row.is_override) === 1 ? validPair(row.branch_buy, row.branch_sell) : null
  if (overridePair) {
    return { ...overridePair, enabled }
  }
  if (row.base_buy == null || row.base_sell == null) return null
  const buy = (Number(row.base_buy) + Number(row.buy_offset)).toFixed(6).replace(/\.?0+$/, '')
  const sell = (Number(row.base_sell) + Number(row.sell_offset)).toFixed(6).replace(/\.?0+$/, '')
  const basePair = validPair(buy, sell)
  return basePair ? { ...basePair, enabled } : null
}

async function writeChange(
  executor: { execute: (query: { sql: string; args: Array<string | number | null> }) => Promise<unknown> },
  input: {
    batchId: string
    branchId: string
    itemId: string
    oldRate: { buy: string; sell: string } | null
    newRate: { buy: string; sell: string } | null
    oldEnabled?: boolean | null
    newEnabled?: boolean | null
    user: CmsUser
    source: string
    fileName?: string
  },
) {
  await executor.execute({
    sql: `INSERT INTO rate_changes
      (batch_id, branch_id, rate_item_id, old_buy, old_sell, new_buy, new_sell, old_enabled, new_enabled, changed_by_user_id, changed_by_name, source, file_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      input.batchId, input.branchId, input.itemId,
      input.oldRate?.buy ?? null, input.oldRate?.sell ?? null,
      input.newRate?.buy ?? null, input.newRate?.sell ?? null,
      input.oldEnabled == null ? null : input.oldEnabled ? 1 : 0,
      input.newEnabled == null ? null : input.newEnabled ? 1 : 0,
      input.user.id, input.user.name, input.source, input.fileName || '',
    ],
  })
}

async function applyBranchRates(
  user: CmsUser,
  branchIds: string[],
  entries: Entry[],
  source: string,
  confirmedBigChange: boolean,
  batchId = randomUUID(),
  rowOverrides?: Array<Entry & { branchId: string }>,
  fileName = '',
) {
  const db = await ensureCmsSchema()
  const rows = rowOverrides || branchIds.flatMap((branchId) => entries.map((entry) => ({ ...entry, branchId })))
  const targetBranchIds = [...new Set(rows.map((entry) => entry.branchId))]
  const branches = await getPublishedBranches()
  if (targetBranchIds.some((branchId) => !branches.some((branch) => branch.id === branchId))) {
    throw Object.assign(new Error('Choose a valid branch'), { status: 400, code: 'VALIDATION_ERROR' })
  }
  for (const branchId of targetBranchIds) await assertBranchAccess(user, branchId)
  const data = await listManagedRateData(targetBranchIds[0] || null)
  const itemMap = new Map<string, DbRow>()
  for (const currency of data.currencies as Array<DbRow>) {
    if (!currency.active) continue
    for (const item of currency.items as Array<DbRow>) {
      if (item.active) itemMap.set(String(item.id), item)
    }
  }
  if (!rows.length || rows.length > 5000) throw Object.assign(new Error('Provide between 1 and 5,000 rate rows'), { status: 400, code: 'VALIDATION_ERROR' })
  const seen = new Set<string>()
  for (const entry of rows) {
    if (!targetBranchIds.includes(entry.branchId)) throw Object.assign(new Error('Choose a valid branch'), { status: 400, code: 'VALIDATION_ERROR' })
    if (!itemMap.has(entry.itemId)) throw Object.assign(new Error('A rate item is unknown or inactive'), { status: 400, code: 'UNKNOWN_RATE_ITEM' })
    const pair = validPair(entry.buy, entry.sell)
    if (!pair) throw Object.assign(new Error('Rates must be positive decimals with up to 6 places; buy cannot be higher than sell'), { status: 400, code: 'INVALID_RATE' })
    const key = `${entry.branchId}:${entry.itemId}`
    if (seen.has(key)) throw Object.assign(new Error('A rate item appears more than once'), { status: 400, code: 'DUPLICATE_RATE_ITEM' })
    seen.add(key)
  }
  const warningPercent = Number(data.settings.big_change_warning_percent)
  const tx = await db.transaction('write')
  try {
    const branchState = await tx.execute({
      sql: `WITH requested(branch_id, rate_item_id) AS (VALUES ${rows.map(() => '(?, ?)').join(',')})
        SELECT requested.branch_id, requested.rate_item_id, COALESCE(br.enabled, 0) AS enabled
        FROM requested LEFT JOIN rate_branch br
          ON br.branch_id = requested.branch_id AND br.rate_item_id = requested.rate_item_id`,
      args: rows.flatMap((entry) => [entry.branchId, entry.itemId]),
    })
    const enabledByItem = new Map((branchState.rows as Array<DbRow>).map((row) => [
      `${String(row.branch_id)}:${String(row.rate_item_id)}`,
      Number(row.enabled) === 1,
    ]))
    for (const entry of rows) {
      const branchId = entry.branchId
      const oldRate = await effectiveRate(tx, branchId, entry.itemId)
      const oldEnabled = enabledByItem.get(`${branchId}:${entry.itemId}`) || false
      const nextRate = validPair(entry.buy, entry.sell)!
      const percentChanged = oldRate
        ? Math.max(Math.abs((Number(nextRate.buy) - Number(oldRate.buy)) / Number(oldRate.buy)) * 100,
          Math.abs((Number(nextRate.sell) - Number(oldRate.sell)) / Number(oldRate.sell)) * 100)
        : 0
      if (percentChanged > warningPercent && !confirmedBigChange) {
        throw Object.assign(new Error(`A change exceeds ${warningPercent}%. Confirm the large change before publishing.`), { status: 400, code: 'BIG_CHANGE_CONFIRMATION_REQUIRED' })
      }
      await tx.execute({
        sql: `INSERT INTO rate_branch
            (branch_id, rate_item_id, buy, sell, is_override, enabled, updated_at, updated_by)
            VALUES (?, ?, ?, ?, 1, ?, datetime('now'), ?)
            ON CONFLICT(branch_id, rate_item_id) DO UPDATE SET
              buy = excluded.buy, sell = excluded.sell, is_override = 1,
              enabled = excluded.enabled, updated_at = datetime('now'), updated_by = excluded.updated_by`,
        args: [branchId, entry.itemId, nextRate.buy, nextRate.sell, entry.enabled === false ? 0 : 1, user.id],
      })
      if (oldRate || nextRate) {
        await writeChange(tx, {
          batchId, branchId, itemId: entry.itemId, oldRate, newRate: nextRate,
          oldEnabled, newEnabled: entry.enabled !== false,
          user, source, fileName,
        })
      }
    }
    await tx.commit()
  } catch (error) {
    if (!tx.closed) await tx.rollback()
    throw error
  } finally {
    tx.close()
  }
  invalidateBranchRates()
  return { batchId, saved: rows.length, branches: targetBranchIds.length }
}

async function getCurrencyAndItems(db: Awaited<ReturnType<typeof ensureCmsSchema>>) {
  const result = await db.execute(`SELECT c.code, c.name, c.country_code, c.quote_unit, c.decimals,
      c.display_order AS currency_order, c.active AS currency_active,
      i.id AS item_id, i.tier_label, i.denominations, i.display_order AS item_order, i.active AS item_active,
      EXISTS(SELECT 1 FROM rate_changes h WHERE h.rate_item_id = i.id) AS has_history
    FROM rate_currencies c LEFT JOIN rate_items i ON i.currency_code = c.code
    ORDER BY c.display_order, c.code, i.display_order, i.id`)
  return result.rows
}

function csvEscape(value: unknown, textCell = false) {
  let text = String(value ?? '')
  if (textCell && /^[=+\-@]/.test(text)) text = `'${text}`
  return /[",\r\n;]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function chooseDelimiter(text: string) {
  const firstRecord = text.split(/\r?\n/, 1)[0] || ''
  let quoted = false
  let commas = 0
  let semicolons = 0
  let tabs = 0
  for (let index = 0; index < firstRecord.length; index += 1) {
    const character = firstRecord[index]
    if (character === '"' && quoted && firstRecord[index + 1] === '"') index += 1
    else if (character === '"') quoted = !quoted
    else if (!quoted && character === ',') commas += 1
    else if (!quoted && character === ';') semicolons += 1
    else if (!quoted && character === '\t') tabs += 1
  }
  if (semicolons > commas && semicolons >= tabs) return ';'
  if (tabs > commas) return '\t'
  return ','
}

function parseDelimited(text: string, delimiter: string) {
  const records: Array<{ fields: string[]; row: number }> = []
  let fields: string[] = []
  let value = ''
  let quoted = false
  let afterQuote = false
  let physicalLine = 1
  let recordLine = 1
  let malformedRow: number | null = null
  const appendRecord = () => {
    fields.push(value.trim())
    if (fields.some((field) => field !== '')) records.push({ fields, row: recordLine })
    fields = []
    value = ''
    afterQuote = false
    recordLine = physicalLine + 1
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        value += '"'
        index += 1
      } else if (quoted) {
        quoted = false
        afterQuote = true
      } else if (value.trim() === '' && !afterQuote) {
        value = ''
        quoted = true
      } else {
        malformedRow = recordLine
        break
      }
      continue
    }

    if (!quoted && character === delimiter) {
      fields.push(value.trim())
      value = ''
      afterQuote = false
      continue
    }
    if (character === '\r' || character === '\n') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      physicalLine += 1
      if (!quoted) appendRecord()
      else value += '\n'
      continue
    }
    if (afterQuote) {
      if (/\s/.test(character)) continue
      malformedRow = recordLine
      break
    }
    value += character
  }

  if (quoted) malformedRow = recordLine
  else if (malformedRow === null && (value !== '' || fields.length > 0)) appendRecord()
  return { records, malformedRow }
}

function csvDocument(text: string) {
  const normalized = text.replace(/^\uFEFF/, '')
  const delimiter = chooseDelimiter(normalized)
  return { delimiter, ...parseDelimited(normalized, delimiter) }
}

function csvResponse(content: string, filename: string, requestId: string) {
  return new Response(`\uFEFF${content}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-CMS-Request-Id': requestId,
    },
  })
}

function effectivePair(row: DbRow) {
  const isOverride = Number(row.is_override) === 1
  const overridePair = isOverride ? validPair(row.branch_buy, row.branch_sell) : null
  if (overridePair) return overridePair
  if (row.base_buy == null || row.base_sell == null) return null
  const buy = (Number(row.base_buy) + Number(row.buy_offset || 0)).toFixed(6).replace(/\.?0+$/, '')
  const sell = (Number(row.base_sell) + Number(row.sell_offset || 0)).toFixed(6).replace(/\.?0+$/, '')
  return validPair(buy, sell)
}

async function loadCurrentRates(branches: Array<{ id: string; name: string }>) {
  const result = new Map<string, { buy: string; sell: string; enabled: boolean }>()
  if (!branches.length) return result
  const db = await ensureCmsSchema()
  const branchValues = branches.map(() => '(?, ?)').join(',')
  const query = await db.execute({
    sql: `WITH selected_branches(branch_id, branch_name) AS (VALUES ${branchValues})
      SELECT selected_branches.branch_id, c.code, i.tier_label, i.id AS item_id,
        br.enabled, br.is_override, br.buy AS branch_buy, br.sell AS branch_sell,
        b.buy AS base_buy, b.sell AS base_sell,
        COALESCE(a.buy_offset, '0') AS buy_offset,
        COALESCE(a.sell_offset, '0') AS sell_offset
      FROM selected_branches
      CROSS JOIN rate_items i
      JOIN rate_currencies c ON c.code = i.currency_code
      LEFT JOIN rate_branch br ON br.branch_id = selected_branches.branch_id AND br.rate_item_id = i.id
      LEFT JOIN rate_base b ON b.rate_item_id = i.id
      LEFT JOIN rate_branch_adjustments a ON a.branch_id = selected_branches.branch_id
      WHERE c.active = 1 AND i.active = 1
      ORDER BY selected_branches.branch_id, c.display_order, i.display_order, i.id`,
    args: branches.flatMap((branch) => [branch.id, branch.name]),
  })
  for (const row of query.rows as Array<DbRow>) {
    const pair = effectivePair(row)
    result.set(`${String(row.branch_id)}\u0000${String(row.item_id)}`, {
      buy: pair?.buy || '',
      sell: pair?.sell || '',
      enabled: Number(row.enabled) === 1,
    })
  }
  return result
}

async function buildCsvRows(branches: Array<{ id: string; name: string }>) {
  const data = await listManagedRateData(null)
  const current = await loadCurrentRates(branches)
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]))
  const rows: string[] = []
  for (const branch of branches) {
    for (const currency of data.currencies as Array<DbRow>) {
      if (Number(currency.active) !== 1) continue
      for (const item of currency.items as Array<DbRow>) {
        if (Number(item.active) !== 1) continue
        const price = current.get(`${branch.id}\u0000${String(item.id)}`)
        if (!price?.buy || !price.sell) continue
        rows.push([
          csvEscape(branch.id, true),
          csvEscape(branchNames.get(branch.id), true),
          csvEscape(currency.code, true),
          csvEscape(item.tierLabel, true),
          csvEscape(price.buy),
          csvEscape(price.sell),
          price.enabled ? 'true' : 'false',
        ].join(','))
      }
    }
  }
  return rows
}

function ratesChanged(oldRate: { buy: string; sell: string; enabled: boolean } | undefined, row: CsvPreviewRow) {
  if (!oldRate?.buy || !oldRate.sell) return true
  return Number(oldRate.buy) !== Number(row.newBuy) ||
    Number(oldRate.sell) !== Number(row.newSell)
}

async function previewCsvImport(user: CmsUser, raw: string, fileName: string): Promise<CsvPreview> {
  const emptyPreview: CsvPreview = {
    rows: [],
    summary: { changed: 0, unchanged: 0, errors: 0 },
    errors: [],
    canApply: false,
    fileName,
  }
  if (Buffer.byteLength(raw, 'utf8') > 2 * 1024 * 1024) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: 0, message: 'CSV file exceeds the 2 MB limit' }] }
  }
  if (!fileName.toLowerCase().endsWith('.csv')) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: 0, message: 'Choose a .csv file or paste CSV/Excel cells' }] }
  }

  const parsed = csvDocument(raw)
  if (parsed.malformedRow !== null) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: parsed.malformedRow, message: 'Malformed CSV quoting' }] }
  }
  if (!parsed.records.length) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: 1, message: 'File is empty' }] }
  }
  const [headerRecord, ...dataRecords] = parsed.records
  if (!dataRecords.length) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: headerRecord.row + 1, message: 'CSV has no data rows' }] }
  }
  if (dataRecords.length > 5000) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: 0, message: 'CSV may contain at most 5,000 data rows' }] }
  }
  const requiredHeaders = ['branch_id', 'branch_name', 'currency', 'tier_label', 'buy', 'sell', 'enabled']
  const headers = headerRecord.fields.map((field) => field.trim().toLowerCase())
  if (headers.length !== requiredHeaders.length || requiredHeaders.some((field) => !headers.includes(field))) {
    return { ...emptyPreview, summary: { ...emptyPreview.summary, errors: 1 }, errors: [{ row: headerRecord.row, message: `Columns must be: ${requiredHeaders.join(', ')}` }] }
  }
  const index = Object.fromEntries(requiredHeaders.map((field) => [field, headers.indexOf(field)]))
  const branches = await getPublishedBranches()
  const branchesById = new Map(branches.map((branch) => [branch.id, branch]))
  const branchesByName = new Map<string, typeof branches>()
  for (const branch of branches) {
    const key = branch.name.trim().toLowerCase()
    branchesByName.set(key, [...(branchesByName.get(key) || []), branch])
  }
  const allowedIds = user.role === 'Admin'
    ? new Set(branches.map((branch) => branch.id))
    : new Set((await getRateBranchAccess(user.id)).map((entry) => entry.branchId))
  const data = await listManagedRateData(null)
  const currencyLookups = new Map<string, Array<{ code: string; active: boolean; items: Array<{ id: string; tierLabel: string; active: boolean }> }>>()
  for (const currency of data.currencies as Array<DbRow>) {
    const entry = {
      code: String(currency.code),
      active: Number(currency.active) === 1,
      items: (currency.items as Array<DbRow>).map((item) => ({
        id: String(item.id),
        tierLabel: String(item.tierLabel || ''),
        active: Number(item.active) === 1,
      })),
    }
    for (const key of [String(currency.code).trim().toLowerCase(), String(currency.name).trim().toLowerCase()]) {
      currencyLookups.set(key, [...(currencyLookups.get(key) || []), entry])
    }
  }
  const usableBranches = branches.filter((branch) => allowedIds.has(branch.id))
  const currentRates = await loadCurrentRates(usableBranches.map(({ id, name }) => ({ id, name })))
  const rows: CsvPreviewRow[] = []
  const errors: Array<{ row: number; message: string }> = []
  const seen = new Map<string, CsvPreviewRow>()
  const threshold = Number(data.settings.big_change_warning_percent)
  const enabledValue = (value: string) => {
    const normalized = value.trim().toLowerCase()
    if (['true', 'yes', '1', 'on'].includes(normalized)) return true
    if (['false', 'no', '0', 'off'].includes(normalized)) return false
    return null
  }

  for (const record of dataRecords) {
    const { fields } = record
    if (fields.every((field) => field === '')) continue
    const problems: string[] = []
    if (fields.length !== headers.length) {
      problems.push(`Expected ${headers.length} columns, received ${fields.length}`)
    }
    const getValue = (key: string) => fields[index[key]]?.trim() || ''
    const branchIdInput = getValue('branch_id')
    const branchNameInput = getValue('branch_name')
    let branch = branchIdInput ? branchesById.get(branchIdInput) : undefined
    if (branchIdInput && !branch) problems.push('Unknown branch ID')
    if (!branchIdInput && branchNameInput) {
      const matches = branchesByName.get(branchNameInput.toLowerCase()) || []
      if (matches.length === 1) branch = matches[0]
      else if (matches.length > 1) problems.push('Branch name is ambiguous; use branch_id')
    }
    if (!branch && !problems.some((message) => message.includes('branch'))) problems.push('Unknown branch')
    if (branch && !allowedIds.has(branch.id)) problems.push('You are not allowed to edit this branch')

    const currencyInput = getValue('currency').toLowerCase()
    const currencyMatches = currencyLookups.get(currencyInput) || []
    const uniqueCurrency = [...new Map(currencyMatches.map((currency) => [currency.code, currency])).values()]
    const currency = uniqueCurrency.length === 1 ? uniqueCurrency[0] : undefined
    if (!currency) problems.push(uniqueCurrency.length > 1 ? 'Currency name is ambiguous; use its code' : 'Unknown currency')
    else if (!currency.active) problems.push('Currency is inactive')

    const tierLabel = getValue('tier_label')
    let item: { id: string; tierLabel: string; active: boolean } | undefined
    if (currency) {
      const matchingItems = currency.items.filter((candidate) => candidate.tierLabel.toLowerCase() === tierLabel.toLowerCase())
      if (matchingItems.length === 1) item = matchingItems[0]
      else if (matchingItems.length > 1) problems.push('Note size is ambiguous')
      else problems.push('Unknown note size')
      if (item && !item.active) problems.push('Note size is inactive')
    }

    const buyInput = getValue('buy')
    const sellInput = getValue('sell')
    const buy = validDecimal(buyInput)
    const sell = validDecimal(sellInput)
    if (!buy) problems.push('Buy must be positive, use a decimal point, and have at most 6 decimals')
    if (!sell) problems.push('Sell must be positive, use a decimal point, and have at most 6 decimals')
    if (buy && sell && Number(buy) > Number(sell)) problems.push('Buy cannot be higher than sell')
    const enabled = enabledValue(getValue('enabled'))
    if (enabled === null) problems.push('Enabled must be true/false, yes/no, 1/0, or on/off')

    const currentKey = branch && item ? `${branch.id}\u0000${item.id}` : ''
    const previous = currentKey ? currentRates.get(currentKey) : undefined
    if (enabled !== null && previous && enabled !== previous.enabled) {
      problems.push('Do not change the enabled column; edit only buy and sell')
    }
    const oldBuy = previous?.buy || ''
    const oldSell = previous?.sell || ''
    const pct = previous?.buy && previous.sell && buy && sell
      ? Math.max(Math.abs((Number(buy) - Number(previous.buy)) / Number(previous.buy)) * 100,
        Math.abs((Number(sell) - Number(previous.sell)) / Number(previous.sell)) * 100)
      : null
    const csvRow: CsvPreviewRow = {
      row: record.row,
      branchId: branch?.id || branchIdInput,
      branchName: branch?.name || branchNameInput,
      currency: currency?.code || getValue('currency'),
      tierLabel,
      itemId: item?.id || '',
      oldBuy,
      oldSell,
      oldEnabled: previous?.enabled ?? null,
      newBuy: buy || buyInput,
      newSell: sell || sellInput,
      newEnabled: enabled,
      percentChange: pct,
      warning: pct !== null && pct > threshold,
      status: problems.length ? 'Error' : 'Unchanged',
      message: [...new Set(problems)].join('; '),
    }
    let duplicate = false
    if (currentKey) {
      const prior = seen.get(currentKey)
      if (prior) {
        duplicate = true
        const message = 'Duplicate branch, currency, and note size in this file'
        prior.status = 'Error'
        prior.message = prior.message ? `${prior.message}; ${message}` : message
        csvRow.status = 'Error'
        csvRow.message = csvRow.message ? `${csvRow.message}; ${message}` : message
      } else {
        seen.set(currentKey, csvRow)
      }
    }
    if (!duplicate && !problems.length && buy && sell && enabled !== null) {
      csvRow.status = ratesChanged(previous, { ...csvRow, newBuy: buy, newSell: sell, newEnabled: enabled }) ? 'Changed' : 'Unchanged'
    }
    rows.push(csvRow)
  }

  for (const row of rows) {
    if (row.status === 'Error') errors.push({ row: row.row, message: row.message })
  }
  const summary = {
    changed: rows.filter((row) => row.status === 'Changed').length,
    unchanged: rows.filter((row) => row.status === 'Unchanged').length,
    errors: errors.length,
  }
  return { rows, summary, errors, canApply: summary.errors === 0 && summary.changed > 0, fileName }
}

async function buildTemplate(branch: { id: string; name: string } | undefined) {
  const data = await listManagedRateData(null)
  const current = branch ? await loadCurrentRates([branch]) : new Map<string, { buy: string; sell: string; enabled: boolean }>()
  const examples = (data.currencies as Array<DbRow>)
    .filter((currency) => Number(currency.active) === 1)
    .flatMap((currency) => (currency.items as Array<DbRow>)
      .filter((item) => Number(item.active) === 1)
      .map((item) => ({ code: String(currency.code), tierLabel: String(item.tierLabel || ''), itemId: String(item.id) })))
    .slice(0, 2)
  const rows = ['branch_id,branch_name,currency,tier_label,buy,sell,enabled']
  for (let index = 0; index < 2; index += 1) {
    const example = examples[index]
    rows.push([
      csvEscape(branch?.id || '', true),
      csvEscape(branch?.name || '', true),
      csvEscape(example?.code || '', true),
      csvEscape(example?.tierLabel || '', true),
      '',
      '',
      branch && example && current.get(`${branch.id}\u0000${example.itemId}`)?.enabled ? 'true' : 'false',
    ].join(','))
  }
  return rows.join('\r\n')
}

export async function GET(request: Request) {
  const requestId = cmsRequestId(request)
  try {
    const user = await requireCmsPermission('rates.update')
    const url = new URL(request.url)
    const format = url.searchParams.get('format')
    if (format === 'template') {
      const branches = await getPublishedBranches()
      const branchId = url.searchParams.get('branch_id') || ''
      if (branchId && !branches.some((entry) => entry.id === branchId)) {
        throw Object.assign(new Error('Unknown branch'), { status: 404, code: 'BRANCH_NOT_FOUND' })
      }
      if (branchId) await assertBranchAccess(user, branchId)
      const access = user.role === 'Admin' ? [] : await getRateBranchAccess(user.id)
      const visibleBranches = user.role === 'Admin'
        ? branches
        : branches.filter((branch) => access.some((entry) => entry.branchId === branch.id))
      const branch = branchId
        ? branches.find((entry) => entry.id === branchId)
        : visibleBranches[0]
      return csvResponse(await buildTemplate(branch), 'branch-rates-template.csv', requestId)
    }
    if (format === 'all') {
      await requireCmsPermission('rates.manage')
      const branches = await getPublishedBranches()
      const rows = ['branch_id,branch_name,currency,tier_label,buy,sell,enabled', ...await buildCsvRows(branches)]
      return csvResponse(rows.join('\r\n'), 'all-branch-rates.csv', requestId)
    }
    if (format === 'current' || format === 'csv') {
      const branchId = url.searchParams.get('branch_id') || ''
      const branches = await getPublishedBranches()
      const branch = branches.find((entry) => entry.id === branchId)
      if (!branch) throw Object.assign(new Error('Choose a valid branch'), { status: 404, code: 'BRANCH_NOT_FOUND' })
      await assertBranchAccess(user, branchId)
      const rows = ['branch_id,branch_name,currency,tier_label,buy,sell,enabled', ...await buildCsvRows([branch])]
      return csvResponse(rows.join('\r\n'), `branch-rates-${branch.id}.csv`, requestId)
    }
    if (url.searchParams.get('history') === '1') {
      const db = await ensureCmsSchema()
      const branchId = url.searchParams.get('branch_id') || ''
      if (branchId) await assertBranchAccess(user, branchId)
      const currency = url.searchParams.get('currency') || ''
      const args: Array<string | number> = []
      const filters: string[] = []
      if (branchId) { filters.push('h.branch_id = ?'); args.push(branchId) }
      if (user.role !== 'Admin') {
        const access = await getRateBranchAccess(user.id)
        if (!access.length) return cmsJson([], 200, requestId)
        filters.push(`h.branch_id IN (${access.map(() => '?').join(',')})`)
        args.push(...access.map((entry) => entry.branchId))
      }
      if (currency) { filters.push('i.currency_code = ?'); args.push(currency) }
      const result = await db.execute({
        sql: `SELECT h.*, i.currency_code, i.tier_label
          FROM rate_changes h JOIN rate_items i ON i.id = h.rate_item_id
          ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
          ORDER BY h.id DESC LIMIT 500`,
        args,
      })
      return cmsJson(result.rows, 200, requestId)
    }
    if (url.searchParams.get('access') === '1') {
      await requireCmsPermission('rates.manage')
      return cmsJson(await getRateBranchAccess(), 200, requestId)
    }
    if (url.searchParams.get('grid') === '1') {
      await requireCmsPermission('rates.manage')
      const db = await ensureCmsSchema()
      const branches = await getPublishedBranches()
      if (!branches.length) return cmsJson({ branches: [] }, 200, requestId)
      const gridResult = await db.execute({
        sql: `WITH branch_ids(branch_id) AS (VALUES ${branches.map(() => '(?)').join(',')})
          SELECT branch_ids.branch_id, c.code, i.tier_label, i.id AS item_id, c.decimals,
            br.enabled, br.is_override, br.buy AS branch_buy, br.sell AS branch_sell,
            b.buy AS base_buy, b.sell AS base_sell,
            COALESCE(a.buy_offset, '0') AS buy_offset,
            COALESCE(a.sell_offset, '0') AS sell_offset
          FROM branch_ids
          CROSS JOIN rate_items i
          JOIN rate_currencies c ON c.code = i.currency_code
          LEFT JOIN rate_branch br ON br.rate_item_id = i.id AND br.branch_id = branch_ids.branch_id
          LEFT JOIN rate_base b ON b.rate_item_id = i.id
          LEFT JOIN rate_branch_adjustments a ON a.branch_id = branch_ids.branch_id
          WHERE i.active = 1 AND c.active = 1
          ORDER BY branch_ids.branch_id, c.display_order, i.display_order, i.id`,
        args: branches.map((branch) => branch.id),
      })
      const cells = new Map<string, Array<{ code: string; tierLabel: string; buy: string; sell: string; enabled: boolean }>>()
      for (const row of gridResult.rows as Array<DbRow>) {
        const override = Number(row.is_override) === 1
        const baseBuy = row.base_buy == null ? null : validDecimal((Number(row.base_buy) + Number(row.buy_offset)).toFixed(6))
        const baseSell = row.base_sell == null ? null : validDecimal((Number(row.base_sell) + Number(row.sell_offset)).toFixed(6))
        const pair = override
          ? validPair(row.branch_buy, row.branch_sell)
          : validPair(baseBuy, baseSell)
        const id = String(row.branch_id)
        const list = cells.get(id) || []
        list.push({
          code: String(row.code),
          tierLabel: String(row.tier_label || ''),
          buy: pair?.buy || '',
          sell: pair?.sell || '',
          enabled: Number(row.enabled) === 1,
        })
        cells.set(id, list)
      }
      return cmsJson({
        branches: branches.map((branch) => ({ id: branch.id, name: branch.name, state: branch.state, rates: cells.get(branch.id) || [] })),
      }, 200, requestId)
    }
    const branchId = url.searchParams.get('branch_id') || ''
    const branches = await getPublishedBranches()
    if (branchId && !branches.some((branch) => branch.id === branchId)) {
      throw Object.assign(new Error('Unknown branch'), { status: 404, code: 'BRANCH_NOT_FOUND' })
    }
    if (branchId) await assertBranchAccess(user, branchId)
    const db = await ensureCmsSchema()
    const userAccess = user.role === 'Admin' ? null : await getRateBranchAccess(user.id)
    const visibleBranches = user.role === 'Admin'
      ? branches
      : branches.filter((branch) => userAccess?.some((entry) => entry.branchId === branch.id))
    if (user.role !== 'Admin' && visibleBranches.length === 0) {
      return cmsJson({
        branches: [],
        currencies: [],
        settings: {},
        currencyItems: [],
        access: [],
        adjustment: { buyOffset: '0', sellOffset: '0' },
        selectedBranchId: '',
        canManage: false,
      }, 200, requestId)
    }
    const data = await listManagedRateData(branchId || null)
    const previousRates = branchId ? await db.execute({
      sql: `SELECT h.rate_item_id, h.new_buy, h.new_sell FROM rate_changes h
        JOIN (SELECT rate_item_id, MAX(id) AS latest_id FROM rate_changes
          WHERE branch_id = ? GROUP BY rate_item_id) latest ON latest.latest_id = h.id`,
      args: [branchId],
    }) : { rows: [] }
    const previousByItem = new Map(previousRates.rows.map((row) => [String((row as DbRow).rate_item_id), row as DbRow]))
    for (const currency of data.currencies as Array<DbRow>) {
      for (const item of currency.items as Array<DbRow>) {
        const previous = previousByItem.get(String(item.id))
        item.previousBuy = previous?.new_buy == null ? '' : String(previous.new_buy)
        item.previousSell = previous?.new_sell == null ? '' : String(previous.new_sell)
      }
    }
    const [currencies, access, adjustment] = await Promise.all([
      getCurrencyAndItems(db),
      user.role === 'Admin' ? getRateBranchAccess() : Promise.resolve([]),
      branchId ? db.execute({ sql: 'SELECT buy_offset AS buyOffset, sell_offset AS sellOffset FROM rate_branch_adjustments WHERE branch_id = ?', args: [branchId] }) : Promise.resolve({ rows: [] }),
    ])
    return cmsJson({
      ...data,
      branches: visibleBranches.map(({ id, name, state, kind }) => ({ id, name, state, kind: kind || 'branch' })),
      currencyItems: currencies,
      access,
      adjustment: adjustment.rows[0] || { buyOffset: '0', sellOffset: '0' },
      selectedBranchId: branchId,
      canManage: user.role === 'Admin',
    }, 200, requestId)
  } catch (error) {
    return errorResponse(error, requestId)
  }
}

export async function POST(request: Request) {
  const requestId = cmsRequestId(request)
  try {
    assertCmsOrigin(request)
    const user = await requireCmsPermission('rates.update')
    const body = await request.json() as Record<string, unknown>
    const action = String(body.action || '')
    const db = await ensureCmsSchema()

    if (action === 'save-branch-rates') {
      const branchIds = Array.isArray(body.branchIds) ? body.branchIds.map(String) : [String(body.branchId || '')]
      if (branchIds.some((id) => !id)) throw Object.assign(new Error('Choose a branch'), { status: 400, code: 'VALIDATION_ERROR' })
      const entries = Array.isArray(body.entries) ? body.entries as Entry[] : []
      return cmsJson(await applyBranchRates(user, branchIds, entries, 'branch', body.confirmedBigChange === true), 200, requestId)
    }

    if (action === 'save-currency' || action === 'save-item' || action === 'save-settings' ||
      action === 'set-branch-adjustment' || action === 'copy-branch-rates' ||
      action === 'save-base-rates' || action === 'enable-item-all-branches' ||
      action === 'rollback-batch') {
      await requireCmsPermission('rates.manage')
    }

    if (action === 'save-settings') {
      const values = body.settings && typeof body.settings === 'object' ? body.settings as Record<string, unknown> : {}
      const keys = ['big_change_warning_percent', 'stale_after_hours', 'default_branch_id', 'buy_label', 'sell_label', 'helper_text', 'branch_helper_text', 'disclaimer_text']
      for (const key of keys) {
        if (typeof values[key] !== 'string' || (key.endsWith('_percent') || key.endsWith('_hours')
          ? !/^\d+(?:\.\d{1,2})?$/.test(values[key] as string)
          : (values[key] as string).length > 700)) {
          throw Object.assign(new Error(`Invalid setting: ${key}`), { status: 400, code: 'VALIDATION_ERROR' })
        }
      }
      const tx = await db.transaction('write')
      try {
        for (const key of keys) await tx.execute({
          sql: 'INSERT INTO rate_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          args: [key, String(values[key])],
        })
        await tx.commit()
      } catch (error) {
        if (!tx.closed) await tx.rollback()
        throw error
      } finally { tx.close() }
      invalidateBranchRates()
      return cmsJson({ saved: true }, 200, requestId)
    }

    if (action === 'save-currency') {
      const code = String(body.code || '').trim().toUpperCase()
      const name = String(body.name || '').trim()
      const countryCode = String(body.countryCode || '').trim().toUpperCase()
      const quoteUnit = Number(body.quoteUnit)
      const decimals = Number(body.decimals)
      if (!/^[A-Z]{3}$/.test(code) || !name || name.length > 100 || !/^[A-Z]{2}$/.test(countryCode) ||
        ![1, 100, 1000, 1000000].includes(quoteUnit) || !Number.isInteger(decimals) || decimals < 0 || decimals > 6) {
        throw Object.assign(new Error('Currency details are invalid'), { status: 400, code: 'VALIDATION_ERROR' })
      }
      const displayOrder = Number(body.displayOrder) || 0
      await db.execute({
        sql: `INSERT INTO rate_currencies
          (code, name, country_code, quote_unit, decimals, display_order, active)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(code) DO UPDATE SET name = excluded.name, country_code = excluded.country_code,
            quote_unit = excluded.quote_unit, decimals = excluded.decimals,
            display_order = excluded.display_order, active = excluded.active`,
        args: [code, name, countryCode, quoteUnit, decimals, displayOrder, body.active === false ? 0 : 1],
      })
      const itemExists = await db.execute({ sql: 'SELECT 1 FROM rate_items WHERE currency_code = ? LIMIT 1', args: [code] })
      if (!itemExists.rows.length) {
        const itemId = randomUUID()
        const tx = await db.transaction('write')
        try {
          await tx.execute({ sql: `INSERT INTO rate_items (id, currency_code, tier_label, denominations, display_order, active)
            VALUES (?, ?, '', '', 0, 1)`, args: [itemId, code] })
          for (const branch of await getPublishedBranches()) await tx.execute({
            sql: `INSERT INTO rate_branch (branch_id, rate_item_id, enabled) VALUES (?, ?, 0) ON CONFLICT DO NOTHING`,
            args: [branch.id, itemId],
          })
          await tx.commit()
        } catch (error) {
          if (!tx.closed) await tx.rollback()
          throw error
        } finally { tx.close() }
      }
      invalidateBranchRates()
      return cmsJson({ saved: true }, 200, requestId)
    }

    if (action === 'save-item') {
      const id = String(body.id || randomUUID())
      const currencyCode = String(body.currencyCode || '').toUpperCase()
      const tierLabel = String(body.tierLabel || '').trim()
      const denominations = String(body.denominations || '').trim()
      const currency = await db.execute({ sql: 'SELECT code FROM rate_currencies WHERE code = ?', args: [currencyCode] })
      if (!currency.rows.length || tierLabel.length > 80 || denominations.length > 200) {
        throw Object.assign(new Error('Note size details are invalid'), { status: 400, code: 'VALIDATION_ERROR' })
      }
      const duplicate = await db.execute({
        sql: `SELECT id FROM rate_items
          WHERE currency_code = ? AND lower(COALESCE(tier_label, '')) = lower(?) AND id <> ? LIMIT 1`,
        args: [currencyCode, tierLabel, id],
      })
      if (duplicate.rows.length) {
        throw Object.assign(new Error('This currency already has a note size with that label'), { status: 409, code: 'DUPLICATE_RATE_ITEM' })
      }
      const history = await db.execute({ sql: 'SELECT 1 FROM rate_changes WHERE rate_item_id = ? LIMIT 1', args: [id] })
      if (history.rows.length && body.active !== false) {
        throw Object.assign(new Error('A rate item with history can only be switched off'), { status: 409, code: 'RATE_ITEM_HAS_HISTORY' })
      }
      if (!history.rows.length) {
        await db.execute({
          sql: `INSERT INTO rate_items (id, currency_code, tier_label, denominations, display_order, active)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET tier_label = excluded.tier_label,
              denominations = excluded.denominations, display_order = excluded.display_order, active = excluded.active`,
          args: [id, currencyCode, tierLabel, denominations, Number(body.displayOrder) || 0, body.active === false ? 0 : 1],
        })
        if (body.id == null) {
          for (const branch of await getPublishedBranches()) await db.execute({
            sql: `INSERT INTO rate_branch (branch_id, rate_item_id, enabled) VALUES (?, ?, 0) ON CONFLICT DO NOTHING`,
            args: [branch.id, id],
          })
        }
      } else {
        await db.execute({ sql: 'UPDATE rate_items SET active = 0 WHERE id = ?', args: [id] })
      }
      invalidateBranchRates()
      return cmsJson({ id, saved: true }, 200, requestId)
    }

    if (action === 'enable-item-all-branches') {
      const itemId = String(body.itemId || '')
      const item = await db.execute({
        sql: `SELECT i.id FROM rate_items i JOIN rate_currencies c ON c.code = i.currency_code
          WHERE i.id = ? AND i.active = 1 AND c.active = 1`,
        args: [itemId],
      })
      if (!item.rows.length) throw Object.assign(new Error('Rate item was not found'), { status: 404, code: 'RATE_ITEM_NOT_FOUND' })
      const tx = await db.transaction('write')
      const batchId = randomUUID()
      try {
        for (const branch of await getPublishedBranches()) {
          const oldRate = await effectiveRate(tx, branch.id, itemId)
          await tx.execute({
            sql: `INSERT INTO rate_branch (branch_id, rate_item_id, enabled) VALUES (?, ?, 1)
              ON CONFLICT(branch_id, rate_item_id) DO UPDATE SET
                enabled = 1, updated_at = datetime('now'), updated_by = ?`,
              args: [branch.id, itemId, user.id],
          })
          if (oldRate) await writeChange(tx, { batchId, branchId: branch.id, itemId, oldRate, newRate: oldRate, user, source: 'enable-all' })
        }
        await tx.commit()
      } catch (error) {
        if (!tx.closed) await tx.rollback()
        throw error
      } finally { tx.close() }
      invalidateBranchRates()
      return cmsJson({ batchId, saved: true }, 200, requestId)
    }

    if (action === 'set-branch-adjustment') {
      const branchId = String(body.branchId || '')
      const buyOffset = validDecimal(body.buyOffset, false)
      const sellOffset = validDecimal(body.sellOffset, false)
      if (!branchId || !buyOffset || !sellOffset) throw Object.assign(new Error('Branch adjustment is invalid'), { status: 400, code: 'VALIDATION_ERROR' })
      const adjustmentSettings = await listManagedRateData(null)
      const warningPercent = Number(adjustmentSettings.settings.big_change_warning_percent)
      const tx = await db.transaction('write')
      const batchId = randomUUID()
      try {
          const branches = await getPublishedBranches()
          if (!branches.some((branch) => branch.id === branchId)) throw Object.assign(new Error('Unknown branch'), { status: 404, code: 'BRANCH_NOT_FOUND' })
          const activeItems = await tx.execute({
            sql: `SELECT i.id FROM rate_items i
              LEFT JOIN rate_branch br ON br.rate_item_id = i.id AND br.branch_id = ?
              WHERE i.active = 1 AND (br.is_override IS NULL OR br.is_override = 0)`,
            args: [branchId],
          })
        const oldRates = new Map<string, { buy: string; sell: string } | null>()
        for (const row of activeItems.rows as Array<DbRow>) oldRates.set(String(row.id), await effectiveRate(tx, branchId, String(row.id)))
        await tx.execute({
          sql: `INSERT INTO rate_branch_adjustments (branch_id, buy_offset, sell_offset) VALUES (?, ?, ?)
            ON CONFLICT(branch_id) DO UPDATE SET buy_offset = excluded.buy_offset, sell_offset = excluded.sell_offset`,
          args: [branchId, buyOffset, sellOffset],
        })
        for (const [itemId, oldRate] of oldRates) {
          const rate = await effectiveRate(tx, branchId, itemId)
          if (oldRate && !rate) {
            throw Object.assign(new Error('This adjustment would make an existing rate invalid'), { status: 400, code: 'INVALID_RATE' })
          }
          if (oldRate && rate && Math.max(
            Math.abs((Number(rate.buy) - Number(oldRate.buy)) / Number(oldRate.buy)) * 100,
            Math.abs((Number(rate.sell) - Number(oldRate.sell)) / Number(oldRate.sell)) * 100,
          ) > warningPercent && body.confirmedBigChange !== true) {
            throw Object.assign(new Error('An adjustment exceeds the configured change warning. Confirm the large change before publishing.'), { status: 400, code: 'BIG_CHANGE_CONFIRMATION_REQUIRED' })
          }
          if (oldRate || rate) await writeChange(tx, { batchId, branchId, itemId, oldRate, newRate: rate, user, source: 'adjustment' })
        }
        await tx.commit()
      } catch (error) {
        if (!tx.closed) await tx.rollback()
        throw error
      } finally { tx.close() }
      invalidateBranchRates()
      return cmsJson({ batchId, saved: true }, 200, requestId)
    }

    if (action === 'save-base-rates') {
      const entries = Array.isArray(body.entries) ? body.entries as Entry[] : []
      if (!entries.length || entries.length > 2000) throw Object.assign(new Error('Provide a valid number of base rates'), { status: 400, code: 'VALIDATION_ERROR' })
      const branches = await getPublishedBranches()
      const data = await listManagedRateData(null)
      const warningPercent = Number(data.settings.big_change_warning_percent)
      const activeItems = new Set((data.currencies as Array<DbRow>)
        .filter((currency) => Number(currency.active) === 1)
        .flatMap((currency) => (currency.items as Array<DbRow>)
          .filter((item) => Number(item.active) === 1)
          .map((item) => String(item.id))))
      const seenBaseItems = new Set<string>()
      for (const entry of entries) {
        if (!activeItems.has(entry.itemId) || seenBaseItems.has(entry.itemId) || !validPair(entry.buy, entry.sell)) {
          throw Object.assign(new Error('Base rates must use unique, active rate items and valid positive prices'), { status: 400, code: 'INVALID_RATE' })
        }
        seenBaseItems.add(entry.itemId)
      }
      const tx = await db.transaction('write')
      const batchId = randomUUID()
      try {
        for (const entry of entries) {
          const pair = validPair(entry.buy, entry.sell)
          if (!pair) throw Object.assign(new Error('Base rates must be positive and buy cannot exceed sell'), { status: 400, code: 'INVALID_RATE' })
          const oldRates = new Map<string, { buy: string; sell: string } | null>()
          for (const branch of branches) {
            const existing = await tx.execute({ sql: 'SELECT is_override FROM rate_branch WHERE branch_id = ? AND rate_item_id = ?', args: [branch.id, entry.itemId] })
            if (Number(existing.rows[0]?.is_override || 0) === 1) continue
            oldRates.set(branch.id, await effectiveRate(tx, branch.id, entry.itemId))
          }
          for (const oldRate of oldRates.values()) {
            if (oldRate && Math.max(
              Math.abs((Number(pair.buy) - Number(oldRate.buy)) / Number(oldRate.buy)) * 100,
              Math.abs((Number(pair.sell) - Number(oldRate.sell)) / Number(oldRate.sell)) * 100,
            ) > warningPercent && body.confirmedBigChange !== true) {
              throw Object.assign(new Error(`A change exceeds ${warningPercent}%. Confirm the large change before publishing.`), { status: 400, code: 'BIG_CHANGE_CONFIRMATION_REQUIRED' })
            }
          }
          await tx.execute({
            sql: `INSERT INTO rate_base (rate_item_id, buy, sell, updated_at, updated_by) VALUES (?, ?, ?, datetime('now'), ?)
              ON CONFLICT(rate_item_id) DO UPDATE SET buy = excluded.buy, sell = excluded.sell,
                updated_at = datetime('now'), updated_by = excluded.updated_by`,
            args: [entry.itemId, pair.buy, pair.sell, user.id],
          })
          for (const [branchId, oldRate] of oldRates) {
            const nextRate = await effectiveRate(tx, branchId, entry.itemId)
            await writeChange(tx, { batchId, branchId, itemId: entry.itemId, oldRate, newRate: nextRate, user, source: 'base' })
          }
        }
        await tx.commit()
      } catch (error) {
        if (!tx.closed) await tx.rollback()
        throw error
      } finally { tx.close() }
      invalidateBranchRates()
      return cmsJson({ batchId, saved: entries.length }, 200, requestId)
    }

    if (action === 'copy-branch-rates') {
      const sourceBranchId = String(body.sourceBranchId || '')
      const targetBranchIds = Array.isArray(body.targetBranchIds) ? [...new Set(body.targetBranchIds.map(String))] : []
      const branches = await getPublishedBranches()
      if (!branches.some((branch) => branch.id === sourceBranchId) || !targetBranchIds.length ||
        targetBranchIds.some((id) => !branches.some((branch) => branch.id === id))) {
        throw Object.assign(new Error('Choose valid source and target branches'), { status: 400, code: 'VALIDATION_ERROR' })
      }
      const sourceData = await listManagedRateData(sourceBranchId)
      const warningPercent = Number(sourceData.settings.big_change_warning_percent)
      const sourceItems = (sourceData.currencies as Array<DbRow>)
        .filter((currency) => Number(currency.active) === 1)
        .flatMap((currency) => (currency.items as Array<DbRow>)
          .filter((item) => Number(item.active) === 1)
          .map((item) => ({
            itemId: String(item.id),
            buy: String(item.buy || ''),
            sell: String(item.sell || ''),
            enabled: Number(item.enabled) === 1,
          })))
      const tx = await db.transaction('write')
      const batchId = randomUUID()
      try {
        for (const target of targetBranchIds) {
          for (const entry of sourceItems) {
            const itemId = entry.itemId
            const oldRate = await effectiveRate(tx, target, itemId)
            const copyRate = validPair(entry.buy, entry.sell)
            if (copyRate) await tx.execute({
              sql: `INSERT INTO rate_branch (branch_id, rate_item_id, buy, sell, is_override, enabled, updated_at, updated_by)
                VALUES (?, ?, ?, ?, 1, ?, datetime('now'), ?)
                ON CONFLICT(branch_id, rate_item_id) DO UPDATE SET buy=excluded.buy, sell=excluded.sell,
                  is_override=1, enabled=excluded.enabled, updated_at=datetime('now'), updated_by=excluded.updated_by`,
              args: [target, itemId, copyRate.buy, copyRate.sell, entry.enabled ? 1 : 0, user.id],
            })
            else await tx.execute({
              sql: `INSERT INTO rate_branch (branch_id, rate_item_id, enabled) VALUES (?, ?, ?)
                ON CONFLICT(branch_id, rate_item_id) DO UPDATE SET enabled=excluded.enabled`,
              args: [target, itemId, entry.enabled ? 1 : 0],
            })
            const newRate = await effectiveRate(tx, target, itemId)
            if (oldRate && newRate && Math.max(
              Math.abs((Number(newRate.buy) - Number(oldRate.buy)) / Number(oldRate.buy)) * 100,
              Math.abs((Number(newRate.sell) - Number(oldRate.sell)) / Number(oldRate.sell)) * 100,
            ) > warningPercent && body.confirmedBigChange !== true) {
              throw Object.assign(new Error(`A copied rate exceeds ${warningPercent}%. Confirm the large change before publishing.`), { status: 400, code: 'BIG_CHANGE_CONFIRMATION_REQUIRED' })
            }
            if (oldRate || newRate) await writeChange(tx, { batchId, branchId: target, itemId, oldRate, newRate, user, source: 'copy' })
          }
        }
        await tx.commit()
      } catch (error) {
        if (!tx.closed) await tx.rollback()
        throw error
      } finally { tx.close() }
      invalidateBranchRates()
      return cmsJson({ batchId, saved: true }, 200, requestId)
    }

    if (action === 'save-import' || action === 'import-preview') {
      const rawCsv = String(body.csv || '')
      const requestedFileName = String(body.fileName || 'pasted-data.csv')
      const fileName = requestedFileName.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, '').slice(0, 255) || 'pasted-data.csv'
      const preview = await previewCsvImport(user, rawCsv, fileName)
      if (action === 'import-preview') return cmsJson(preview, 200, requestId)
      if (preview.summary.errors) {
        throw Object.assign(new Error(`Import contains ${preview.summary.errors} error row(s). Review the preview before applying.`), {
          status: 400,
          code: 'CSV_VALIDATION_FAILED',
          errors: preview.errors,
        })
      }
      const changedRows = preview.rows.filter((row) => row.status === 'Changed')
      if (!changedRows.length) {
        throw Object.assign(new Error('There are no changed rates to apply'), { status: 400, code: 'CSV_NO_CHANGES' })
      }
      if (changedRows.some((row) => row.warning) && body.confirmedBigChange !== true) {
        throw Object.assign(new Error('Confirm the large rate changes before applying this file'), { status: 400, code: 'BIG_CHANGE_CONFIRMATION_REQUIRED' })
      }
      const batchId = randomUUID()
      const importRows = changedRows.map((row) => ({
        branchId: row.branchId,
        itemId: row.itemId,
        buy: row.newBuy,
        sell: row.newSell,
        enabled: row.newEnabled === true,
      }))
      const result = await applyBranchRates(user, [], [], 'csv', body.confirmedBigChange === true, batchId, importRows, fileName)
      return cmsJson({ ...result, fileName, updated: result.saved, branchCount: result.branches }, 200, requestId)
    }

    if (action === 'rollback-batch') {
      const batchIdToRollback = String(body.batchId || '')
      const original = await db.execute({ sql: 'SELECT * FROM rate_changes WHERE batch_id = ? ORDER BY id DESC', args: [batchIdToRollback] })
      if (!original.rows.length) throw Object.assign(new Error('Rate change batch not found'), { status: 404, code: 'BATCH_NOT_FOUND' })
      const tx = await db.transaction('write')
      const rollbackBatchId = randomUUID()
      const warningPercent = Number((await listManagedRateData(null)).settings.big_change_warning_percent)
      try {
        for (const change of original.rows as Array<DbRow>) {
          const branchId = String(change.branch_id)
          const itemId = String(change.rate_item_id)
          const oldRate = await effectiveRate(tx, branchId, itemId)
          const previous = validPair(change.old_buy, change.old_sell)
          const previousEnabled = change.old_enabled == null
            ? Boolean(previous)
            : Number(change.old_enabled) === 1
          if (oldRate && previous && Math.max(
            Math.abs((Number(previous.buy) - Number(oldRate.buy)) / Number(oldRate.buy)) * 100,
            Math.abs((Number(previous.sell) - Number(oldRate.sell)) / Number(oldRate.sell)) * 100,
          ) > warningPercent && body.confirmedBigChange !== true) {
            throw Object.assign(new Error(`A rollback exceeds ${warningPercent}%. Confirm the large change before publishing.`), { status: 400, code: 'BIG_CHANGE_CONFIRMATION_REQUIRED' })
          }
          if (previous) await tx.execute({
            sql: `INSERT INTO rate_branch (branch_id, rate_item_id, buy, sell, is_override, enabled, updated_at, updated_by)
              VALUES (?, ?, ?, ?, 1, ?, datetime('now'), ?)
              ON CONFLICT(branch_id, rate_item_id) DO UPDATE SET buy=excluded.buy, sell=excluded.sell,
                is_override=1, enabled=excluded.enabled, updated_at=datetime('now'), updated_by=excluded.updated_by`,
            args: [branchId, itemId, previous.buy, previous.sell, previousEnabled ? 1 : 0, user.id],
          })
          else await tx.execute({
            sql: `INSERT INTO rate_branch (branch_id, rate_item_id, enabled, is_override, updated_at, updated_by)
              VALUES (?, ?, ?, 0, datetime('now'), ?)
              ON CONFLICT(branch_id, rate_item_id) DO UPDATE SET enabled=excluded.enabled, updated_at=datetime('now'), updated_by=excluded.updated_by`,
            args: [branchId, itemId, previousEnabled ? 1 : 0, user.id],
          })
          await writeChange(tx, {
            batchId: rollbackBatchId,
            branchId,
            itemId,
            oldRate,
            newRate: previous,
            oldEnabled: oldRate?.enabled ?? false,
            newEnabled: previousEnabled,
            user,
            source: 'rollback',
          })
        }
        await tx.commit()
      } catch (error) {
        if (!tx.closed) await tx.rollback()
        throw error
      } finally { tx.close() }
      invalidateBranchRates()
      return cmsJson({ batchId: rollbackBatchId, saved: original.rows.length }, 200, requestId)
    }

    throw Object.assign(new Error('Unknown rate management action'), { status: 400, code: 'INVALID_ACTION' })
  } catch (error) {
    return errorResponse(error, requestId)
  }
}
