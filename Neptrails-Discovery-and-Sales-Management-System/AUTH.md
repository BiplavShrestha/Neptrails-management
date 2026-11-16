# AUTH.md

# Neptrails Discovery and Sales Management System

## Scope

Standalone internal staff authentication.

No main NepTrails authentication.

No public registration.

No OTP, social login, SSO, or magic links in the MVP.

## Credentials

Authentication uses:

- normalized email
- password

Recommended minimum password length:

12 characters.

Passwords are hashed with Argon2id.

## User Fields

User includes:

- passwordHash
- mustChangePassword
- failedLoginAttempts
- lockedUntil
- passwordChangedAt
- lastLoginAt
- isActive

## Email Normalization

Before lookup/storage:

- trim
- lowercase

Store normalized email consistently.

`User.email` is unique.

## Sessions

Use database-backed server-side sessions.

Session flow:

1. generate high-entropy random raw token
2. hash token
3. store only tokenHash in database
4. place raw token in HttpOnly cookie
5. incoming raw token is hashed and matched

Do not store raw session tokens in the database.

## Cookie

Recommended:

- HttpOnly
- SameSite=Lax
- Path=/
- Secure in production

Initial session lifetime:

8 hours.

## Login Failure Protection

After 5 failed attempts:

- set 15-minute temporary lock

Use generic failure message:

`Invalid email or password.`

Do not reveal whether email exists.

Implement counters/lock updates safely under concurrency.

General distributed API rate limiting is not part of the current architecture.
Production deployments should use an approved gateway or reverse proxy for
broader rate limits; do not add Redis solely for this purpose. Database-backed
login attempt protection remains active.

## Successful Login

- reset failedLoginAttempts
- clear lockedUntil
- set lastLoginAt
- create Session
- set cookie

## Logout

- revoke current Session
- clear cookie

## Disabled User

Disabling a User:

- blocks future login
- revokes active Sessions

## Temporary Password / First Login

Admin-created users receive a temporary password.

Set:

`mustChangePassword = true`

Until password changes, server-side authorization should restrict normal app operations.

## Password Change

Verified self-change:

- validate current password
- validate new password
- hash new password
- update passwordChangedAt
- set mustChangePassword=false
- revoke other Sessions
- current verified Session may remain

## Admin Password Reset

Authorized admin may reset another user's password using a temporary password
entered in the protected admin form.

On reset:

- hash it
- set mustChangePassword=true
- revoke all active Sessions
- audit action without storing password

## Super Admin Bootstrap

No default admin credentials.

Provide secure CLI, e.g.:

`npm run bootstrap-admin`

Prompt for:

- Name
- Email
- Password
- Confirm Password

Bootstrap:

- normalizes email
- validates password
- hashes Argon2id
- assigns SUPER_ADMIN
- creates audit event
- refuses basic bootstrap if active SUPER_ADMIN already exists

## Last Super Admin

The application must always retain at least one active SUPER_ADMIN.

Protect against:

- disabling last active Super Admin
- removing last Super Admin role
- demoting last active Super Admin

The protection must be transactional/concurrency-safe.

## Authorization

Use server helpers such as:

- requireAuthenticatedUser
- getEffectivePermissions
- requirePermission

Default deny.

Do not rely on frontend hiding.

Effective permissions are resolved from active Role assignments on every
authenticated request. Role Permission edits therefore affect the next request
without rotating the Session. Role mutations recheck the actor's current
`ROLE_MANAGE` permission inside the transaction. A Role administrator may
deliberately remove their own future `ROLE_MANAGE`; that operation can commit
if the current request is authorized, and later requests are denied.

## CSRF / Origin

Cookie-authenticated state-changing requests require CSRF/origin protection.

## Session Metadata

Session may store:

- ipAddress
- userAgent
- lastSeenAt

Do not expose sensitive session data unnecessarily.

## Audit

Audit:

- login-sensitive admin actions
- user create/disable/enable
- password reset
- role changes
- critical security actions

Never audit:

- raw password
- passwordHash
- temporary password
- raw session token
- tokenHash
