# TORQ staff administration

Local prototype only. No live accounts, no committed secrets, no public originals.

## Guard for other workers

```ts
import { requireStaff } from "@/server/services/auth";

await requireStaff("partnerships");
await requireStaff("analyst");
```

`requireStaff(...roles)` is async and fail-closed. It reads the HttpOnly `torq_staff` cookie and a server session. It throws `StaffAuthError`:

| Code | Status | Meaning |
|---|---|---|
| `UNAUTHENTICATED` | 401 | Missing, expired, revoked or disabled session |
| `MFA_REQUIRED` | 401 | Password accepted, MFA not completed |
| `FORBIDDEN` | 403 | Signed in, wrong role |
| `UNAVAILABLE` | 503 | Secrets or database unusable |

`owner` satisfies any role. Multiple roles are OR. Password-only sessions cannot pass. Success always has `assurance: "mfa"`.

Roles: `editor`, `operations`, `rewards`, `partnerships`, `analyst`, `owner`.

## Local database

Staff and editorial tables live in `data/torq.sqlite` unless `TORQ_SQLITE_PATH` is set. Uploads go to `data/uploads/quarantine/`. Do not commit `data/`.

## First local sign-in

1. Start the app in local mode.
2. Open `/admin/login`. The first staff lookup creates fixture accounts.
3. Read `data/local-staff-bootstrap.txt` (mode 0600). It contains the generated password and TOTP secrets. Do not commit this file.
4. Optional: set `TORQ_LOCAL_STAFF_PASSWORD` before first boot to choose the fixture password.
5. Complete password, then the current 6-digit TOTP.

Fixture emails: `owner@local.torq`, `editor@local.torq`, `operations@local.torq`, `rewards@local.torq`, `partnerships@local.torq`, `analyst@local.torq`.

Production refuses missing `SESSION_SECRET` and `TOKEN_KEY_REF`. Local mode writes generated secrets under `data/` if those variables are unset.

## Routes

Public: `/archive`, `/archive/[slug]`, `/journal`, `/journal/[slug]`, `/about`, `/contact`, `/delivery`, `/returns`, `/privacy`, `/terms`, `/cookies`, `/promotion-terms`.

Admin: `/admin`, `/admin/login`, `/admin/content`, `/admin/assets`, `/admin/orders`, `/admin/campaigns`, `/admin/scores`. Enquiries and reports stay at `/admin/enquiries` and `/admin/reports`.

## Rights

Public archive and journal show only published rows whose rights permit web or editorial use and have not expired. Original diagrams may publish as prototype placeholders. Named cars from public references stay withheld. Revoking rights withdraws dependent prints and articles.

## Uploads

Camera or file picker → start intent → PUT bytes → complete. The server checks size and file signature, then holds the file in quarantine. Publication still needs alt text, credit, rights and review.
