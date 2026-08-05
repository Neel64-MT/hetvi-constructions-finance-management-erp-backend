import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import {
  ALL_SETTINGS_KEYS,
  DEFAULT_SETTINGS,
  SETTINGS_KEYS,
  type SettingsKey,
} from '../constants/settingsKeys.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { settingRepository } from '../repositories/setting.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import {
  applicationValueSchema,
  companyValueSchema,
  financialYearValueSchema,
  preferencesValueSchema,
  type PatchSettingsBody,
} from '../validators/setting.validator.js'

function mergeSection<K extends SettingsKey>(key: K, stored: Record<string, unknown> | undefined) {
  return { ...DEFAULT_SETTINGS[key], ...(stored ?? {}) }
}

const keySchemas: Record<SettingsKey, { parse: (v: unknown) => Record<string, unknown> }> = {
  [SETTINGS_KEYS.COMPANY]: {
    parse: (v) => companyValueSchema.parse({ ...DEFAULT_SETTINGS.company, ...(v as object) }),
  },
  [SETTINGS_KEYS.APPLICATION]: {
    parse: (v) => applicationValueSchema.parse({ ...DEFAULT_SETTINGS.application, ...(v as object) }),
  },
  [SETTINGS_KEYS.FINANCIAL_YEAR]: {
    parse: (v) => financialYearValueSchema.parse({ ...DEFAULT_SETTINGS.financialYear, ...(v as object) }),
  },
  [SETTINGS_KEYS.PREFERENCES]: {
    parse: (v) => preferencesValueSchema.parse({ ...DEFAULT_SETTINGS.preferences, ...(v as object) }),
  },
}

export class SettingService {
  private async loadMerged(): Promise<Record<SettingsKey, Record<string, unknown>>> {
    const rows = await settingRepository.findMany([...ALL_SETTINGS_KEYS])
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>
    return {
      [SETTINGS_KEYS.COMPANY]: mergeSection(SETTINGS_KEYS.COMPANY, byKey.company as Record<string, unknown>),
      [SETTINGS_KEYS.APPLICATION]: mergeSection(
        SETTINGS_KEYS.APPLICATION,
        byKey.application as Record<string, unknown>,
      ),
      [SETTINGS_KEYS.FINANCIAL_YEAR]: mergeSection(
        SETTINGS_KEYS.FINANCIAL_YEAR,
        byKey.financialYear as Record<string, unknown>,
      ),
      [SETTINGS_KEYS.PREFERENCES]: mergeSection(
        SETTINGS_KEYS.PREFERENCES,
        byKey.preferences as Record<string, unknown>,
      ),
    }
  }

  async getAll() {
    return this.loadMerged()
  }

  async getByKey(key: SettingsKey) {
    const all = await this.loadMerged()
    return all[key]
  }

  async patchSections(body: PatchSettingsBody, req: Request) {
    for (const key of ALL_SETTINGS_KEYS) {
      const patch = body[key]
      if (!patch) continue
      const current = await this.getByKey(key)
      if (
        key === SETTINGS_KEYS.COMPANY &&
        patch &&
        typeof patch === 'object' &&
        'openingCashBalance' in patch &&
        patch.openingCashBalance !== (current as { openingCashBalance?: number }).openingCashBalance
      ) {
        const hasCashEntries = await cashEntryRepository.hasAny()
        if (hasCashEntries) {
          throw new ConflictError(
            'Opening cash balance cannot be changed after transactions exist; use PATCH /finance/opening-balances/cash or adjustment entries',
          )
        }
      }
      const merged = { ...current, ...patch }
      const parsed = keySchemas[key].parse(merged)
      await settingRepository.upsert(key, parsed as Prisma.InputJsonValue)
      await logMasterAudit(req, AuditAction.SETTINGS_UPDATE, 'app_setting', undefined, { key })
    }
    return this.loadMerged()
  }

  async patchKey(key: SettingsKey, value: unknown, req: Request) {
    if (!ALL_SETTINGS_KEYS.includes(key)) {
      throw new NotFoundError('Setting key not found')
    }
    const current = await this.getByKey(key)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new ValidationAppError('Setting value must be a JSON object', { field: 'value' })
    }
    const merged = { ...current, ...(value as Record<string, unknown>) }
    const parsed = keySchemas[key].parse(merged)
    await settingRepository.upsert(key, parsed as Prisma.InputJsonValue)
    await logMasterAudit(req, AuditAction.SETTINGS_UPDATE, 'app_setting', undefined, { key })
    return parsed
  }
}

export const settingService = new SettingService()
