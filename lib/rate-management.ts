import 'server-only'

import { unstable_cache } from 'next/cache'
import { ensureCmsSchema, isCmsConfigured } from './cms-db'
import { getPublishedBranches } from './cms'
import { CMS_TAG, RATES_TAG } from './cms-cache'

export type RateSettings = Record<string, string>

const defaultSettings: RateSettings = {
  big_change_warning_percent: '3',
  stale_after_hours: '24',
  default_branch_id: '',
  buy_label: 'We Buy',
  sell_label: 'We Sell',
  helper_text: 'Buy is what HME pays the customer; sell is what the customer pays HME.',
  branch_helper_text: 'Rates may vary by branch location',
  disclaimer_text: 'Published rates are indicative. Confirm the final rate at the branch.',
}

function validDecimal(value: unknown, positive = true): string | null {
  const text = String(value ?? '').trim()
  const pattern = positive ? /^\d+(?:\.\d{1,6})?$/ : /^-?\d+(?:\.\d{1,6})?$/
  if (!pattern.test(text)) return null
  const number = Number(text)
  return Number.isFinite(number) && (positive ? number > 0 : true) ? text : null
}

function addDecimals(left: string, right: string) {
  return (Number(left) + Number(right)).toFixed(6).replace(/\.?0+$/, '')
}

function mapSettings(rows: Array<Record<string, unknown>>): RateSettings {
  return {
    ...defaultSettings,
    ...Object.fromEntries(rows.map((row) => [String(row.key), String(row.value)])),
  }
}

export async function listManagedRateData(branchId: string | null) {
  const db = await ensureCmsSchema()
  const branches = await getPublishedBranches()
  const [currencyResult, settingsResult] = await Promise.all([
    db.execute({ sql: `SELECT c.code, c.name, c.country_code, c.quote_unit, c.decimals,
        c.display_order AS currency_order, c.active AS currency_active,
        i.id AS item_id, i.tier_label, i.denominations, i.display_order AS item_order,
        i.active AS item_active, b.buy AS base_buy, b.sell AS base_sell,
        b.updated_at AS base_updated_at, br.buy AS branch_buy, br.sell AS branch_sell,
        br.is_override, br.enabled, br.updated_at AS branch_updated_at,
        COALESCE(a.buy_offset, '0') AS buy_offset,
        COALESCE(a.sell_offset, '0') AS sell_offset
      FROM rate_currencies c
      LEFT JOIN rate_items i ON i.currency_code = c.code
      LEFT JOIN rate_base b ON b.rate_item_id = i.id
      LEFT JOIN rate_branch br ON br.rate_item_id = i.id AND br.branch_id = ?
      LEFT JOIN rate_branch_adjustments a ON a.branch_id = ?
      ORDER BY c.display_order, c.code, i.display_order, i.id`,
      args: [branchId || '', branchId || ''],
    }),
    db.execute('SELECT key, value FROM rate_settings'),
  ])
  const byCurrency = new Map<string, Record<string, unknown>>()
  for (const row of currencyResult.rows as unknown as Array<Record<string, unknown>>) {
    const code = String(row.code)
    if (!byCurrency.has(code)) {
      byCurrency.set(code, {
        code,
        name: String(row.name),
        countryCode: String(row.country_code),
        quoteUnit: Number(row.quote_unit),
        decimals: Number(row.decimals),
        displayOrder: Number(row.currency_order),
        active: Number(row.currency_active) === 1,
        items: [],
      })
    }
    if (!row.item_id) continue
    const hasBranchRecord = row.enabled !== null && row.enabled !== undefined
    const useOverride = Number(row.is_override) === 1 &&
      validDecimal(row.branch_buy) !== null && validDecimal(row.branch_sell) !== null
    const buy = useOverride
      ? String(row.branch_buy)
      : row.base_buy != null
        ? addDecimals(String(row.base_buy), String(row.buy_offset))
        : ''
    const sell = useOverride
      ? String(row.branch_sell)
      : row.base_sell != null
        ? addDecimals(String(row.base_sell), String(row.sell_offset))
        : ''
    ;(byCurrency.get(code)?.items as Array<Record<string, unknown>>).push({
      id: String(row.item_id),
      tierLabel: String(row.tier_label ?? ''),
      denominations: String(row.denominations ?? ''),
      displayOrder: Number(row.item_order),
      active: Number(row.item_active) === 1,
      baseBuy: row.base_buy == null ? '' : String(row.base_buy),
      baseSell: row.base_sell == null ? '' : String(row.base_sell),
      buy,
      sell,
      enabled: hasBranchRecord && Number(row.enabled) === 1,
      isOverride: useOverride,
      updatedAt: useOverride ? row.branch_updated_at : row.base_updated_at,
    })
  }
  return {
    branches: branches.map(({ id, name, state, kind }) => ({ id, name, state, kind: kind || 'branch' })),
    currencies: [...byCurrency.values()],
    settings: mapSettings(settingsResult.rows as unknown as Array<Record<string, unknown>>),
  }
}

export async function getRateBranchAccess(userId?: number) {
  const db = await ensureCmsSchema()
  const result = await db.execute({
    sql: `SELECT a.user_id, a.branch_id FROM rate_branch_access a
      ${userId ? 'WHERE a.user_id = ?' : ''}
      ORDER BY a.user_id, a.branch_id`,
    args: userId ? [userId] : [],
  })
  return result.rows.map((row) => ({
    userId: Number(row.user_id),
    branchId: String(row.branch_id),
  }))
}

async function readPublicRates(branchId: string) {
  if (!isCmsConfigured()) return null
  const db = await ensureCmsSchema()
  const branches = await getPublishedBranches()
  if (!branches.some((branch) => branch.id === branchId)) return null
  const result = await db.execute({
    sql: `SELECT c.code, c.name, c.country_code, c.quote_unit, c.decimals,
        c.active AS currency_active, i.id, i.tier_label, i.denominations,
        i.active AS item_active, br.enabled, br.buy AS branch_buy, br.sell AS branch_sell,
        br.is_override, br.updated_at AS branch_updated_at, b.buy AS base_buy,
        b.sell AS base_sell, b.updated_at AS base_updated_at,
        COALESCE(a.buy_offset, '0') AS buy_offset,
        COALESCE(a.sell_offset, '0') AS sell_offset
      FROM rate_branch br
      JOIN rate_items i ON i.id = br.rate_item_id
      JOIN rate_currencies c ON c.code = i.currency_code
      LEFT JOIN rate_base b ON b.rate_item_id = i.id
      LEFT JOIN rate_branch_adjustments a ON a.branch_id = br.branch_id
      WHERE br.branch_id = ? AND br.enabled = 1 AND c.active = 1 AND i.active = 1
      ORDER BY c.display_order, i.display_order, i.id`,
    args: [branchId],
  })
  const rates = result.rows.flatMap((row) => {
    const override = Number(row.is_override) === 1
    const buy = override ? validDecimal(row.branch_buy) : row.base_buy == null ? null : validDecimal(addDecimals(String(row.base_buy), String(row.buy_offset)))
    const sell = override ? validDecimal(row.branch_sell) : row.base_sell == null ? null : validDecimal(addDecimals(String(row.base_sell), String(row.sell_offset)))
    if (!buy || !sell || Number(buy) > Number(sell)) return []
    return [{
      itemId: String(row.id),
      code: String(row.code),
      name: String(row.name),
      countryCode: String(row.country_code),
      quoteUnit: Number(row.quote_unit),
      decimals: Number(row.decimals),
      tierLabel: String(row.tier_label ?? ''),
      denominations: String(row.denominations ?? ''),
      buy,
      sell,
      updatedAt: String(override ? row.branch_updated_at : row.base_updated_at || ''),
    }]
  })
  if (!rates.length) return null
  const settingRows = await db.execute('SELECT key, value FROM rate_settings')
  const settings = mapSettings(settingRows.rows as unknown as Array<Record<string, unknown>>)
  const updatedAt = rates.map((rate) => rate.updatedAt).filter(Boolean).sort().at(-1) || null
  const staleHours = Number(settings.stale_after_hours)
  const stale = updatedAt && Number.isFinite(staleHours)
    ? Date.now() - new Date(updatedAt.replace(' ', 'T') + (updatedAt.endsWith('Z') ? '' : 'Z')).getTime() > staleHours * 60 * 60 * 1000
    : false
  return { rates, updatedAt, stale, settings }
}

export async function getPublicBranchRates(branchId: string) {
  return unstable_cache(
    () => readPublicRates(branchId),
    ['hme-branch-rates-v1', branchId],
    { revalidate: 30, tags: [CMS_TAG, RATES_TAG] },
  )()
}

export async function getPublicRateSettings() {
  if (!isCmsConfigured()) return defaultSettings
  const db = await ensureCmsSchema()
  const result = await db.execute('SELECT key, value FROM rate_settings')
  return mapSettings(result.rows as unknown as Array<Record<string, unknown>>)
}

export async function getPublicBranchOptions() {
  if (!isCmsConfigured()) return []
  const db = await ensureCmsSchema()
  const result = await db.execute({
    sql: `SELECT DISTINCT br.branch_id
      FROM rate_branch br
      JOIN rate_items i ON i.id = br.rate_item_id
      JOIN rate_currencies c ON c.code = i.currency_code
    LEFT JOIN rate_base b ON b.rate_item_id = i.id
      WHERE br.enabled = 1 AND i.active = 1 AND c.active = 1
      AND (
        (br.is_override = 1 AND br.buy IS NOT NULL AND br.sell IS NOT NULL)
        OR (COALESCE(br.is_override, 0) = 0 AND b.buy IS NOT NULL AND b.sell IS NOT NULL)
      )
      ORDER BY br.branch_id`,
  })
  const ids = new Set(result.rows.map((row) => String(row.branch_id)))
  if (!ids.size) return []
  const branches = await getPublishedBranches()
  return branches.filter((branch) => ids.has(branch.id))
}

export { validDecimal }
