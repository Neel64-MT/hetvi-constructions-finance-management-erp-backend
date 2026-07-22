export const ROLE_CODES = {
  ADMIN: 'admin',
  USER: 'user',
} as const

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES]

/** Higher index = higher precedence for display role */
export const ROLE_PRECEDENCE: RoleCode[] = [ROLE_CODES.USER, ROLE_CODES.ADMIN]

export const PERMISSIONS = {
  AUTH_MANAGE: 'auth:manage',
  SETTINGS_READ: 'settings:read',
  SETTINGS_WRITE: 'settings:write',
  MASTERS_READ: 'masters:read',
  MASTERS_WRITE: 'masters:write',
  FINANCE_READ: 'finance:read',
  FINANCE_WRITE: 'finance:write',
  BILLS_READ: 'bills:read',
  BILLS_WRITE: 'bills:write',
  INVESTMENTS_READ: 'investments:read',
  INVESTMENTS_WRITE: 'investments:write',
  LOANS_READ: 'loans:read',
  LOANS_WRITE: 'loans:write',
  DASHBOARD_READ: 'dashboard:read',
} as const

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]
