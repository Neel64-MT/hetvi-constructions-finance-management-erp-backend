export enum AuditAction {
  AUTH_LOGIN = 'auth.login',
  AUTH_LOGIN_FAILED = 'auth.login_failed',
  AUTH_LOGOUT = 'auth.logout',
  AUTH_REFRESH = 'auth.refresh',
  AUTH_SIGNUP = 'auth.signup',
  AUTH_PASSWORD_RESET_REQUEST = 'auth.password_reset_request',
  AUTH_PASSWORD_RESET = 'auth.password_reset',
  MASTERS_CREATE = 'masters.create',
  MASTERS_UPDATE = 'masters.update',
  MASTERS_DELETE = 'masters.delete',
  SETTINGS_UPDATE = 'settings.update',
}
