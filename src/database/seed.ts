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

/** Sample admin when SEED_ADMIN_* env vars are unset. */
const DEFAULT_SEED_ADMIN_EMAIL = 'admin@mailinator.com'
const DEFAULT_SEED_ADMIN_PASSWORD = '#Admin@123'
const DEFAULT_SEED_ADMIN_NAME = 'Admin'

/** Extra sample users (always seeded; not overridable by env). */
const SEED_USERS: {
  email: string
  password: string
  name: string
  roleCode: typeof ROLE_CODES.ADMIN | typeof ROLE_CODES.USER
}[] = [
  {
    email: 'user@mailinator.com',
    password: '#User@123',
    name: 'User',
    roleCode: ROLE_CODES.USER,
  },
]

const SEED_DISTRICTS = [
  'Aurangabad', 'Beed', 'Jalna', 'Latur', 'Osmanabad', 'Nanded', 'Parbhani', 'Hingoli',
  'Ahmednagar', 'Nashik', 'Dhule', 'Jalgaon', 'Buldhana', 'Akola', 'Amravati', 'Solapur',
  'Pune', 'Nagpur',
] as const

const SEED_EXPENSE_CATEGORIES = ['Work', 'Salary', 'Light Bill', 'House Rent'] as const

const SEED_EXPENSE_SUB_CATEGORIES: {
  name: string
  categoryName: (typeof SEED_EXPENSE_CATEGORIES)[number]
}[] = [
  { name: 'Sub Work - Laying', categoryName: 'Work' },
  { name: 'Sub Work - Digging', categoryName: 'Work' },
  { name: 'Staff Salary', categoryName: 'Salary' },
  { name: 'Camp House Rent', categoryName: 'House Rent' },
  { name: 'Store House Rent', categoryName: 'House Rent' },
]

const SEED_VENDORS = [
  'Shivaji Constructions',
  'Bharat Electricals',
  'Maharashtra Cement Depot',
] as const

async function upsertDistrict(client: PrismaClient, name: string) {
  const existing = await client.district.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
    orderBy: { deletedAt: 'asc' },
  })
  if (existing) {
    return client.district.update({
      where: { id: existing.id },
      data: { status: 'active', deletedAt: null },
    })
  }
  return client.district.create({
    data: { name, status: 'active' },
  })
}

async function upsertCategory(client: PrismaClient, name: string) {
  const existing = await client.category.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
    orderBy: { deletedAt: 'asc' },
  })
  if (existing) {
    return client.category.update({
      where: { id: existing.id },
      data: { status: 'active', deletedAt: null },
    })
  }
  return client.category.create({
    data: { name, status: 'active' },
  })
}

async function upsertSubCategory(client: PrismaClient, name: string, categoryId: string) {
  const existing = await client.subCategory.findFirst({
    where: {
      categoryId,
      name: { equals: name, mode: 'insensitive' },
    },
    orderBy: { deletedAt: 'asc' },
  })
  if (existing) {
    return client.subCategory.update({
      where: { id: existing.id },
      data: { status: 'active', deletedAt: null },
    })
  }
  return client.subCategory.create({
    data: { name, categoryId, status: 'active' },
  })
}

async function upsertVendor(client: PrismaClient, name: string) {
  const existing = await client.vendor.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
    orderBy: { deletedAt: 'asc' },
  })
  if (existing) {
    return client.vendor.update({
      where: { id: existing.id },
      data: { status: 'active', deletedAt: null },
    })
  }
  return client.vendor.create({
    data: { name, status: 'active' },
  })
}

async function upsertSeedUser(
  client: PrismaClient,
  input: { email: string; password: string; name: string; roleId: string },
) {
  const email = input.email.trim().toLowerCase()
  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id })
  const existing = await client.user.findFirst({
    where: { email, deletedAt: null },
  })
  const user = existing
    ? await client.user.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          name: input.name,
          isActive: true,
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        },
      })
    : await client.user.create({
        data: {
          email,
          name: input.name,
          passwordHash,
          isActive: true,
          emailVerifiedAt: new Date(),
        },
      })

  await client.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId: input.roleId } },
    create: { userId: user.id, roleId: input.roleId },
    update: {},
  })

  return user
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
    {
      code: PERMISSIONS.SPREADSHEETS_READ,
      name: 'Read spreadsheets',
      module: 'spreadsheets',
      description: 'Open the Excel Sheet module and view spreadsheets shared with the user',
    },
    {
      code: PERMISSIONS.SPREADSHEETS_WRITE,
      name: 'Write spreadsheets',
      module: 'spreadsheets',
      description: 'Create, edit, import and share spreadsheets (subject to per-spreadsheet role)',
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
  // Admin-only (not granted): auth:manage, diagnostics:read.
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
    PERMISSIONS.SPREADSHEETS_READ,
    PERMISSIONS.SPREADSHEETS_WRITE,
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

  // Excel Sheet module is available to every role, including custom ones.
  const spreadsheetPermIds = allPermissions
    .filter((p) => p.code === PERMISSIONS.SPREADSHEETS_READ || p.code === PERMISSIONS.SPREADSHEETS_WRITE)
    .map((p) => p.id)
  const allRoles = await client.role.findMany({ where: { deletedAt: null }, select: { id: true } })
  await client.rolePermission.createMany({
    data: allRoles.flatMap((r) => spreadsheetPermIds.map((permissionId) => ({ roleId: r.id, permissionId }))),
    skipDuplicates: true,
  })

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

  // ---- Sample masters (backend-owned; not imported from frontend) -----------

  for (const name of SEED_DISTRICTS) {
    await upsertDistrict(client, name)
  }

  const categoryByName = new Map<string, string>()
  for (const name of SEED_EXPENSE_CATEGORIES) {
    const row = await upsertCategory(client, name)
    categoryByName.set(name, row.id)
  }

  for (const sub of SEED_EXPENSE_SUB_CATEGORIES) {
    const categoryId = categoryByName.get(sub.categoryName)
    if (!categoryId) throw new Error(`Seed category missing: ${sub.categoryName}`)
    await upsertSubCategory(client, sub.name, categoryId)
  }

  for (const name of SEED_VENDORS) {
    await upsertVendor(client, name)
  }

  // Admin: env override, else mailinator defaults
  const adminEmail = (
    process.env.SEED_ADMIN_EMAIL?.trim() || DEFAULT_SEED_ADMIN_EMAIL
  ).toLowerCase()
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || DEFAULT_SEED_ADMIN_PASSWORD
  const adminName = process.env.SEED_ADMIN_EMAIL?.trim()
    ? 'Administrator'
    : DEFAULT_SEED_ADMIN_NAME

  await upsertSeedUser(client, {
    email: adminEmail,
    password: adminPassword,
    name: adminName,
    roleId: adminRole.id,
  })

  const roleIdByCode = {
    [ROLE_CODES.ADMIN]: adminRole.id,
    [ROLE_CODES.USER]: userRole.id,
  } as const

  for (const u of SEED_USERS) {
    // Skip if env pointed admin at the same email
    if (u.email.toLowerCase() === adminEmail) continue
    await upsertSeedUser(client, {
      email: u.email,
      password: u.password,
      name: u.name,
      roleId: roleIdByCode[u.roleCode],
    })
  }
}
