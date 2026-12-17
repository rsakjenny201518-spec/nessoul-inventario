# Security Specification — Nessoul (Shared-Inventory Email/Password RBAC)

## 1. Identity & Authentication Model
- **Exclusive Auth Provider**: Firebase Authentication **Email/Password** (`request.auth.token.firebase.sign_in_provider == 'password'`). Google Sign-In, anonymous auth, and unauthenticated sessions are rejected at the server level by Firestore Rules.
- **Zero Plaintext Passwords**: Passwords exist exclusively inside Firebase Authentication (managed and hashed by Google). Firestore `users/{uid}` strictly enforces `hasOnly(...)` and rejects any `password`, `pass`, `clave`, or `hash` field.
- **Bootstrap Admin**: `r.s.a.k.jenny201518@gmail.com` with `sign_in_provider == 'password'` AND `email_verified == true` is guaranteed `Administrador` access and cannot be demoted, suspended, or deleted.
- **Admin User Provisioning (`users/{uid}` + `auth_usernames/{username}`)**:
  - Only `Administrador` can create active worker accounts, assign roles (`Administrador` / `Vendedor`), block/unblock accounts (`activo: false` / `activo: true`), and trigger Firebase Auth password reset emails (`sendPasswordResetEmail`).
  - Workers are provisioned via an isolated secondary Firebase App instance so the Administrator's active session is never interrupted.
  - Each user can sign in with either their **email** or their **username** (`auth_usernames/{username}` supports single-document exact-key `get` only; `list` and writes are restricted strictly to `Administrador`).
- **Pending Approval Default-Deny (`users/{uid}`)**:
  - Any self-registered Email/Password user (other than the verified Bootstrap Admin) may only create their own `users/{uid}` document with `role: 'Vendedor'` and `activo: false`.
  - Users with `activo != true` (pending or blocked) are **denied all read and write access** to inventory, dashboard, clients, sales, and configuration until an Administrator activates them.
  - Non-admin users may only update `nombre` and `lastLoginAt` on their own profile; `role`, `activo`, `username`, and `email` are strictly immutable for non-admins.

## 2. Shared Inventory & RBAC Matrix
All **active authenticated workers** (`isActiveWorker()`) share the exact same live company inventory (`skus`, `ingresos`, `salidas`, `devoluciones`, `ventasDirectas`, `ventasDirectasAbonos`, `despachos_masivos`, `proveedores`, `marcas`, `categorias`, `clientes`, `unidades_activas`, `estadisticas/dashboard`, `estadisticas/dashboard/shards/*`).

| Collection / Resource | Unauthenticated / Google OAuth / Pending / Blocked | Active Vendedor (`password`) | Administrador (`password`) |
| :--- | :--- | :--- | :--- |
| `skus`, `ingresos`, `salidas`, `devoluciones`, `ventasDirectas`, `proveedores`, `marcas`, `categorias`, `clientes` | DENY | Read, Create, Controlled Update (blocked during `maintenanceWriteLock`); **NO Delete** | Full CRUD (except historical immutability rules) |
| `ventasDirectasAbonos` | DENY | Read, Atomic Create (parent `ventasDirectas` must exist via `existsAfter`); NO Update/Delete | Read, Atomic Create, Delete |
| `despachos_masivos` | DENY | Read, Create (immutable); NO Update/Delete | Read, Create, Delete |
| `unidades_activas` | DENY | Read; Atomic Create (`DISPONIBLE` linked to `ingresos` via `existsAfter`); Atomic Update (`DISPONIBLE -> SALIDA` linked to `salidas` via `existsAfter`); **NO Delete / Direct Tamper** | Full CRUD |
| `estadisticas/dashboard` | DENY | Read only | Full CRUD |
| `estadisticas/migracion_etapa2` | DENY | **DENY (Read & Write)** | Full CRUD |
| `estadisticas/dashboard/shards/*` | DENY | Read; Update numeric delta fields only (blocked during `maintenanceWriteLock`); NO Create/Delete | Full CRUD |
| `configuracion/*` | DENY | Read only | Full CRUD |
| `backups_reconciliacion/*` | DENY | **DENY (Read & Write)** | Read, Create, Delete (immutable update) |
| `audit_logs/*` | DENY | Append-only Create only (NO Read/Update/Delete) | Read + Append-only Create (**NO Update/Delete even for Admin**) |
| `users/{uid}` | Own `get` + own pending create (`Vendedor`, `activo: false`, `password` provider only) | Own `get` + safe update (`nombre`, `lastLoginAt`) | Full user lifecycle management (Bootstrap Admin protected) |
| `auth_usernames/{username}` | Exact-key `get` only (`list` DENIED) | Exact-key `get` only (`list` DENIED) | Full CRUD + `list` |

## 3. Server-Side Maintenance Write Lock (`maintenanceWriteLock`)
- Whenever `estadisticas/dashboard` exists with `maintenanceWriteLock == true` OR `migrationStatus == 'MIGRATING'`, Firestore Rules reject **every non-admin write** across all operational collections, shards, and locks — even from stale browser tabs or legacy `writeBatch` operations.

## 4. Historical Data & Anti-Double-Sale Guarantees
- 100% of the 8,178 production documents remain untouched, readable, and updatable without schema breakage, while all newly created documents enforce strict `ownerId == request.auth.uid` and full schema bounds.
- `ownerId` is immutable once stamped (non-admins cannot overwrite or hijack `ownerId` on updates).
- `salidas` updates for non-admins forbid altering `sku`, `ingresoId`, `serie`, `imei1`, `imei2`, or `cantidad` so PEPS batches and `unidades_activas` locks cannot drift.
- `ventasDirectas` terminal state `CANCELADO` blocks payment field tampering by non-admins while still permitting dispatch flag toggling.
