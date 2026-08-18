-- Phase 11 follow-up: grant User role write access on pages shown in the User nav.
-- Does NOT grant admin-only permissions (auth:manage, audit:read, activity:read, diagnostics:read).

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r.id, p.id, NOW()
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r.code = 'user'
  AND r.deleted_at IS NULL
  AND p.code IN (
    'settings:write',
    'masters:write',
    'finance:write',
    'bills:write',
    'investments:write',
    'import:execute',
    'notifications:write'
  )
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
