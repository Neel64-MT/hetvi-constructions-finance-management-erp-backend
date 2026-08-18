import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'
import {
  DEFAULT_APPLICATION_SETTINGS,
  DEFAULT_COMPANY_SETTINGS,
  DEFAULT_FINANCIAL_YEAR_SETTINGS,
  DEFAULT_PREFERENCES_SETTINGS,
  SETTINGS_KEYS,
} from '../constants/settingsKeys.js'
import { PERMISSIONS, ROLE_CODES } from '../constants/permissions.js'

const permissionSelect = { id: true, code: true } as const

type SeedPermission = {
  id: string
  code: string
}

export async function runSeed(client: PrismaClient): Promise<void> {
  const permissions = [
    {
      code: PERMISSIONS.AUTH_MANAGE,
      name: 'Manage authentication',
      module: 'auth',
      description: 'Administrative auth operations',
    },
    {
      code: PERMISSIONS.SETTINGS_READ,
      name: 'Read settings',
      module: 'settings',
      description: 'View application settings',
    },
    {
      code: PERMISSIONS.SETTINGS_WRITE,
      name: 'Write settings',
      module: 'settings',
      description: 'Modify application settings',
    },
    {
      code: PERMISSIONS.MASTERS_READ,
      name: 'Read masters',
      module: 'masters',
      description: 'View master data (banks, categories, etc.)',
    },
    {
      code: PERMISSIONS.MASTERS_WRITE,
      name: 'Write masters',
      module: 'masters',
      description: 'Create and update master data',
    },
    {
      code: PERMISSIONS.FINANCE_READ,
      name: 'Read finance',
      module: 'finance',
      description: 'View income, expense, and register transactions',
    },
    {
      code: PERMISSIONS.FINANCE_WRITE,
      name: 'Write finance',
      module: 'finance',
      description: 'Create and update finance transactions',
    },
    {
      code: PERMISSIONS.BILLS_READ,
      name: 'Read bills',
      module: 'bills',
      description: 'View bills, settlements, and billing reports',
    },
    {
      code: PERMISSIONS.BILLS_WRITE,
      name: 'Write bills',
      module: 'bills',
      description: 'Create and update bills and settlements',
    },
    {
      code: PERMISSIONS.INVESTMENTS_READ,
      name: 'Read investments',
      module: 'investments',
      description: 'View investors, investments, transactions, and investment reports',
    },
    {
      code: PERMISSIONS.INVESTMENTS_WRITE,
      name: 'Write investments',
      module: 'investments',
      description: 'Create and update investors, investments, and transactions',
    },
    {
      code: PERMISSIONS.LOANS_READ,
      name: 'Read loans',
      module: 'loans',
      description: 'View loans and repayments',
    },
    {
      code: PERMISSIONS.LOANS_WRITE,
      name: 'Write loans',
      module: 'loans',
      description: 'Create and update loans and repayments',
    },
    {
      code: PERMISSIONS.DASHBOARD_READ,
      name: 'Read dashboard',
      module: 'dashboard',
      description: 'View dashboard KPI summary',
    },
    {
      code: PERMISSIONS.FILES_UPLOAD,
      name: 'Upload files',
      module: 'files',
      description: 'Upload files to storage',
    },
    {
      code: PERMISSIONS.FILES_READ,
      name: 'Read files',
      module: 'files',
      description: 'Download and view uploaded files',
    },
    {
      code: PERMISSIONS.EXPORT_EXECUTE,
      name: 'Execute exports',
      module: 'export',
      description: 'Export data to Excel, CSV, or PDF',
    },
    {
      code: PERMISSIONS.IMPORT_EXECUTE,
      name: 'Execute imports',
      module: 'import',
      description: 'Import data from Excel or CSV',
    },
    {
      code: PERMISSIONS.NOTIFICATIONS_READ,
      name: 'Read notifications',
      module: 'notifications',
      description: 'View in-app notifications',
    },
    {
      code: PERMISSIONS.NOTIFICATIONS_WRITE,
      name: 'Write notifications',
      module: 'notifications',
      description: 'Send and manage notifications',
    },
    {
      code: PERMISSIONS.AUDIT_READ,
      name: 'Read audit trail',
      module: 'audit',
      description: 'View audit logs',
    },
    {
      code: PERMISSIONS.ACTIVITY_READ,
      name: 'Read activity logs',
      module: 'activity',
      description: 'View activity logs',
    },
    {
      code: PERMISSIONS.SEARCH_READ,
      name: 'Global search',
      module: 'search',
      description: 'Search across ERP entities',
    },
    {
      code: PERMISSIONS.DIAGNOSTICS_READ,
      name: 'Read diagnostics',
      module: 'diagnostics',
      description: 'View application diagnostics',
    },
  ]

  for (const p of permissions) {
    await client.permission.upsert({
      where: { code: p.code },
      create: p,
      update: { name: p.name, module: p.module, description: p.description },
    })
  }

  const adminRole = await client.role.upsert({
    where: { code: ROLE_CODES.ADMIN },
    create: {
      code: ROLE_CODES.ADMIN,
      name: 'Administrator',
      description: 'Full system access (foundation)',
      isSystem: true,
    },
    update: { name: 'Administrator', isSystem: true },
  })

  const userRole = await client.role.upsert({
    where: { code: ROLE_CODES.USER },
    create: {
      code: ROLE_CODES.USER,
      name: 'User',
      description: 'Standard application user',
      isSystem: true,
    },
    update: { name: 'User', isSystem: true },
  })

  const allPermissions: SeedPermission[] = await client.permission.findMany({
    select: permissionSelect,
  })
  for (const permission of allPermissions) {
    await client.rolePermission.upsert({
      where: {
        roleId_permissionId: { roleId: adminRole.id, permissionId: permission.id },
      },
      create: { roleId: adminRole.id, permissionId: permission.id },
      update: {},
    })
  }

  // User role: same create/update rights as Admin on pages shown in the User nav
  // (Dashboard, Bank/Cash, Bills, Masters, Investors, Loans, Settings, Files/Export/Import).
  // Admin-only (not granted): auth:manage, audit:read, activity:read, diagnostics:read.
  const userPermCodes = [
    PERMISSIONS.SETTINGS_READ,
    PERMISSIONS.SETTINGS_WRITE,
    PERMISSIONS.MASTERS_READ,
    PERMISSIONS.MASTERS_WRITE,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.FINANCE_WRITE,
    PERMISSIONS.BILLS_READ,
    PERMISSIONS.BILLS_WRITE,
    PERMISSIONS.INVESTMENTS_READ,
    PERMISSIONS.INVESTMENTS_WRITE,
    PERMISSIONS.LOANS_READ,
    PERMISSIONS.LOANS_WRITE,
    PERMISSIONS.DASHBOARD_READ,
    PERMISSIONS.FILES_READ,
    PERMISSIONS.FILES_UPLOAD,
    PERMISSIONS.EXPORT_EXECUTE,
    PERMISSIONS.IMPORT_EXECUTE,
    PERMISSIONS.NOTIFICATIONS_READ,
    PERMISSIONS.NOTIFICATIONS_WRITE,
    PERMISSIONS.SEARCH_READ,
  ]
  const userPermIds = allPermissions.filter((p): p is SeedPermission =>
    userPermCodes.includes(p.code as (typeof userPermCodes)[number]),
  )
  for (const perm of userPermIds) {
    await client.rolePermission.upsert({
      where: {
        roleId_permissionId: { roleId: userRole.id, permissionId: perm.id },
      },
      create: { roleId: userRole.id, permissionId: perm.id },
      update: {},
    })
  }

  const settingsToSeed = [
    { key: SETTINGS_KEYS.COMPANY, value: DEFAULT_COMPANY_SETTINGS },
    { key: SETTINGS_KEYS.APPLICATION, value: DEFAULT_APPLICATION_SETTINGS },
    { key: SETTINGS_KEYS.FINANCIAL_YEAR, value: DEFAULT_FINANCIAL_YEAR_SETTINGS },
    { key: SETTINGS_KEYS.PREFERENCES, value: DEFAULT_PREFERENCES_SETTINGS },
  ]

  for (const setting of settingsToSeed) {
    await client.appSetting.upsert({
      where: { key: setting.key },
      create: { key: setting.key, value: setting.value },
      update: {},
    })
  }

  const notificationTemplates = [
    {
      key: 'welcome',
      channel: 'in_app' as const,
      subject: 'Welcome',
      bodyTemplate: 'Welcome to {{appName}}, {{name}}!',
    },
    {
      key: 'export_ready',
      channel: 'in_app' as const,
      subject: 'Export ready',
      bodyTemplate: 'Your {{format}} export "{{filename}}" is ready.',
    },
    {
      key: 'import_complete',
      channel: 'in_app' as const,
      subject: 'Import complete',
      bodyTemplate: 'Import of {{resource}} finished: {{success}} succeeded, {{failed}} failed.',
    },
  ]

  for (const tpl of notificationTemplates) {
    await client.notificationTemplate.upsert({
      where: { key: tpl.key },
      create: tpl,
      update: {
        channel: tpl.channel,
        subject: tpl.subject,
        bodyTemplate: tpl.bodyTemplate,
      },
    })
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase()
  const adminPassword = process.env.SEED_ADMIN_PASSWORD
  if (adminEmail && adminPassword) {
    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id })
    const existing = await client.user.findFirst({
      where: { email: adminEmail, deletedAt: null },
    })
    const adminUser = existing
      ? await client.user.update({
          where: { id: existing.id },
          data: { passwordHash, name: 'Administrator', isActive: true },
        })
      : await client.user.create({
          data: {
            email: adminEmail,
            name: 'Administrator',
            passwordHash,
            isActive: true,
            emailVerifiedAt: new Date(),
          },
        })

    await client.userRole.upsert({
      where: { userId_roleId: { userId: adminUser.id, roleId: adminRole.id } },
      create: { userId: adminUser.id, roleId: adminRole.id },
      update: {},
    })
  }
}
