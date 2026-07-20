import type { RoleCode } from '../../constants/permissions.js'

export interface AuthUserPayload {
  id: string
  email: string
  name: string
  roles: RoleCode[]
  permissions: string[]
}

export interface AuthUserResponse {
  id: string
  name: string
  email: string
  role: string
  roles: RoleCode[]
  permissions: string[]
}

export interface ApiMeta {
  requestId: string
  timestamp: string
}

export interface FieldValidationError {
  field: string
  message: string
}

export interface ApiResponse<T = unknown> {
  success: boolean
  message: string
  data: T | null
  meta: ApiMeta
  errors: unknown
}
