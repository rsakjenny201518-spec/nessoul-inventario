import { DashboardBaseDoc } from '../types';

/**
 * Email/Password RBAC & Shared-Inventory Security Policy Blueprint for Nessoul.
 *
 * Mirrors the exact server-side Firestore Security Rules in `DRAFT_firestore.rules`:
 * - Exclusively Firebase Authentication Email/Password (`sign_in_provider == 'password'`).
 * - Rejects Google OAuth, anonymous, unauthenticated, and inactive/blocked accounts.
 * - Vendedor: STRICTLY READ-ONLY access exclusively to Dashboard General & Inventario General
 *   (`skus`, `marcas`, `categorias`, `estadisticas/dashboard`, `estadisticas/dashboard/shards`,
 *    own `users/{uid}`, and exact-key `auth_usernames/{username}`). ZERO writes on any collection,
 *   and ZERO read/write access to ingresos, salidas, despachos, devoluciones, ventasDirectas,
 *   abonos, proveedores, clientes, unidades_activas, audit_logs, configuracion, or backups.
 * - Administrador: Full control across all modules, users, migrations, and inventory (with
 *   `audit_logs` strictly immutable append-only).
 */

export const BOOTSTRAP_ADMIN_EMAIL = 'r.s.a.k.jenny201518@gmail.com';

export type RbacRole = 'Administrador' | 'Vendedor';

export interface RbacAuthPrincipal {
  uid: string;
  email: string;
  emailVerified: boolean;
  provider: 'password' | 'google.com' | 'anonymous';
}

export interface RbacUserProfileDoc {
  uid: string;
  username?: string;
  email: string;
  nombre: string;
  role: RbacRole;
  activo: boolean;
}

export type FirestoreRuleOperation = 'read' | 'create' | 'update' | 'delete';

export interface RbacRuleEvaluationInput {
  auth: RbacAuthPrincipal | null;
  userProfile: RbacUserProfileDoc | null;
  dashboardBase: Partial<DashboardBaseDoc> | null;
  collection:
    | 'skus'
    | 'ingresos'
    | 'salidas'
    | 'devoluciones'
    | 'ventasDirectas'
    | 'ventasDirectasAbonos'
    | 'despachos_masivos'
    | 'proveedores'
    | 'marcas'
    | 'categorias'
    | 'clientes'
    | 'estadisticas'
    | 'estadisticas_shards'
    | 'unidades_activas'
    | 'configuracion'
    | 'users'
    | 'auth_usernames'
    | 'audit_logs'
    | 'backups_reconciliacion';
  docId: string;
  operation: FirestoreRuleOperation;
  incomingUserPayload?: { role: RbacRole; activo: boolean; hasPasswordField?: boolean };
  changedKeys?: string[];
  hasLinkedAtomicMovementInSameCommit?: boolean;
  lockStateTransition?: { from?: string; to?: string };
  isLegacyBatchWrite?: boolean;
}

export interface RbacRuleEvaluationResult {
  allowed: boolean;
  reason: string;
  resolvedRole: RbacRole | 'UNAUTHENTICATED' | 'INACTIVE';
  maintenanceLocked: boolean;
}

const VENDEDOR_READONLY_COLLECTIONS = new Set([
  'skus',
  'marcas',
  'categorias',
  'estadisticas_shards',
]);

export const isMaintenanceLockedFromBaseDoc = (
  dashboardBase: Partial<DashboardBaseDoc> | null | undefined
): boolean => {
  if (!dashboardBase) return false;
  return (
    dashboardBase.maintenanceWriteLock === true ||
    dashboardBase.migrationStatus === 'MIGRATING'
  );
};

export const resolvePrincipalRole = (
  auth: RbacAuthPrincipal | null,
  profile: RbacUserProfileDoc | null
): RbacRole | 'UNAUTHENTICATED' | 'INACTIVE' => {
  if (!auth || !auth.uid || auth.provider !== 'password') {
    return 'UNAUTHENTICATED';
  }
  const isBootstrap =
    auth.emailVerified && auth.email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
  if (isBootstrap) {
    return 'Administrador';
  }
  if (!profile || profile.uid !== auth.uid || profile.activo !== true) {
    return 'INACTIVE';
  }
  return profile.role === 'Administrador' ? 'Administrador' : 'Vendedor';
};

export const evaluatePasswordRbacRule = (
  input: RbacRuleEvaluationInput
): RbacRuleEvaluationResult => {
  const role = resolvePrincipalRole(input.auth, input.userProfile);
  const maintenanceLocked = isMaintenanceLockedFromBaseDoc(input.dashboardBase);

  // Exact-key username lookup (single-doc get only; list/write strictly Admin)
  if (input.collection === 'auth_usernames') {
    if (input.operation === 'read') {
      const validUsername = /^[a-z0-9._-]{3,32}$/.test(input.docId);
      return {
        allowed: validUsername,
        reason: validUsername ? 'ALLOW_USERNAME_SINGLE_LOOKUP' : 'DENY_INVALID_USERNAME_KEY',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    return {
      allowed: role === 'Administrador',
      reason:
        role === 'Administrador'
          ? 'ALLOW_ADMIN_AUTH_USERNAMES_WRITE'
          : 'DENY_NON_ADMIN_AUTH_USERNAMES_WRITE',
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  if (role === 'UNAUTHENTICATED') {
    return {
      allowed: false,
      reason: 'DENY_UNAUTHENTICATED: Se requiere sesión activa de Firebase Email/Password.',
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  if (role === 'INACTIVE') {
    if (
      input.auth &&
      input.collection === 'users' &&
      input.operation === 'read' &&
      input.docId === input.auth.uid
    ) {
      return {
        allowed: true,
        reason: 'ALLOW_OWN_PENDING_PROFILE_READ',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    if (
      input.auth &&
      input.collection === 'users' &&
      input.operation === 'create' &&
      input.docId === input.auth.uid &&
      input.incomingUserPayload
    ) {
      if (input.incomingUserPayload.hasPasswordField) {
        return {
          allowed: false,
          reason: 'DENY_PASSWORD_IN_FIRESTORE: Prohibido almacenar contraseñas en Firestore.',
          resolvedRole: role,
          maintenanceLocked,
        };
      }
      const { role: reqRole, activo: reqActivo } = input.incomingUserPayload;
      if (reqRole === 'Vendedor' && reqActivo === false) {
        return {
          allowed: true,
          reason: 'ALLOW_PENDING_APPROVAL_PROFILE_CREATE',
          resolvedRole: role,
          maintenanceLocked,
        };
      }
      return {
        allowed: false,
        reason: 'DENY_SELF_PROMOTION_OR_UNAPPROVED_ACTIVATION',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    return {
      allowed: false,
      reason: 'DENY_INACTIVE_USER: La cuenta está pendiente de aprobación o bloqueada en users/{uid}.',
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  const isAdmin = role === 'Administrador';

  // 1. audit_logs: Admin read + append-only create; strictly immutable for everyone
  if (input.collection === 'audit_logs') {
    if (input.operation === 'read' || input.operation === 'create') {
      return {
        allowed: isAdmin,
        reason: isAdmin
          ? `ALLOW_ADMIN_AUDIT_${input.operation.toUpperCase()}`
          : 'DENY_VENDEDOR_AUDIT_ACCESS',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    return {
      allowed: false,
      reason: 'DENY_IMMUTABLE_AUDIT_LOG: audit_logs es inmutable (no se permite editar ni eliminar).',
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  // 2. users/{uid}: Admin full control (no passwords); Vendedor can ONLY read own doc (ZERO writes)
  if (input.collection === 'users') {
    if (input.incomingUserPayload?.hasPasswordField) {
      return {
        allowed: false,
        reason: 'DENY_PASSWORD_IN_FIRESTORE: Prohibido almacenar contraseñas en Firestore.',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    const isSelf = input.auth?.uid === input.docId;
    if (input.operation === 'read') {
      return {
        allowed: isAdmin || isSelf,
        reason: isAdmin || isSelf ? 'ALLOW_USER_PROFILE_READ' : 'DENY_OTHER_USER_READ',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    return {
      allowed: isAdmin,
      reason: isAdmin
        ? 'ALLOW_ADMIN_USER_MANAGEMENT'
        : 'DENY_VENDEDOR_READONLY_POLICY: Vendedor tiene acceso exclusivamente de lectura.',
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  // 3. Vendedor STRICT READ-ONLY policy:
  //    ONLY allowed to READ Dashboard General & Inventario General collections; ZERO writes anywhere!
  if (!isAdmin) {
    if (input.operation !== 'read') {
      return {
        allowed: false,
        reason: maintenanceLocked
          ? 'DENY_MAINTENANCE_WRITE_LOCK_SERVER: Vendedor tiene prohibida toda escritura en Firestore.'
          : `DENY_VENDEDOR_WRITE_${input.collection.toUpperCase()}: El rol Vendedor es exclusivamente de solo lectura.`,
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    if (input.collection === 'estadisticas') {
      const allowed = input.docId === 'dashboard';
      return {
        allowed,
        reason: allowed ? 'ALLOW_VENDEDOR_DASHBOARD_READ' : 'DENY_VENDEDOR_CHECKPOINT_READ',
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    if (VENDEDOR_READONLY_COLLECTIONS.has(input.collection)) {
      return {
        allowed: true,
        reason: `ALLOW_VENDEDOR_READONLY_${input.collection.toUpperCase()}`,
        resolvedRole: role,
        maintenanceLocked,
      };
    }
    return {
      allowed: false,
      reason: `DENY_VENDEDOR_RESTRICTED_COLLECTION_${input.collection.toUpperCase()}: Módulo restringido a Administrador.`,
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  // 4. Administrador retains full control (immutable collections still reject update)
  if (
    input.operation === 'update' &&
    (input.collection === 'despachos_masivos' ||
      input.collection === 'ventasDirectasAbonos' ||
      input.collection === 'backups_reconciliacion')
  ) {
    return {
      allowed: false,
      reason: `DENY_IMMUTABLE_UPDATE_${input.collection.toUpperCase()}`,
      resolvedRole: role,
      maintenanceLocked,
    };
  }

  return {
    allowed: true,
    reason: `ALLOW_ADMIN_${input.operation.toUpperCase()}_${input.collection.toUpperCase()}`,
    resolvedRole: role,
    maintenanceLocked,
  };
};

/** Backwards-compatible alias kept for any existing tests */
export const evaluateGoogleSignInRbacRule = evaluatePasswordRbacRule;
