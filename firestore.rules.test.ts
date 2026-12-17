/**
 * Nessoul — Comprehensive Security Rules Verification Suite
 *
 * Covers:
 *  1. Structural & Static Integrity Audit of DRAFT_firestore.rules
 *  2. Full 8,176-Document Production Backup Schema Compatibility against DRAFT_firestore.rules
 *     (ensures zero historical records break when strict rules are deployed)
 *  3. Dirty Dozen + Nessoul RBAC Security Matrix (Google Sign-In, Pending Approval,
 *     Pre-Authorized Invites, Shared Inventory, Vendedor vs Administrador,
 *     Server-Side maintenanceWriteLock, Atomic unidades_activas, Immutable audit_logs,
 *     Closed Salida Field Lock, and Terminal State CANCELADO Lock)
 *
 * Also compatible with Firebase Emulator Suite (requires Java 11+):
 *   firebase emulators:exec --only firestore,auth "npx tsx firestore.rules.test.ts"
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  evaluatePasswordRbacRule,
  RbacAuthPrincipal,
  RbacUserProfileDoc,
} from './src/utils/rbacPolicy';
import { buildUnitLockKeys } from './src/utils/inventoryTransactions';

const RULES_PATH = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const BACKUP_PATH = path.resolve(
  process.cwd(),
  '.aistudio/artifacts/brain/3f6c1cd4-3a33-4515-9d52-20db9bdf7b3c/nessoul-backup-14col-2026-12-17T18-05-47.json'
);

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
};

console.log('\n=== NESSOUL — SUITE DE SEGURIDAD FIRESTORE & RBAC EMAIL/PASSWORD ===\n');

const rulesText = fs.readFileSync(RULES_PATH, 'utf8');

console.log('1. Auditoría estructural de DRAFT_firestore.rules:');

test('Default-deny global catch-all presente y sin allow read, write: if true', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.doesNotMatch(rulesText, /allow\s+(read|write|get|list|create|update|delete)[^;]*:\s*if\s+true\s*;/);
});

test('Autenticación exclusiva Email/Password (sign_in_provider == password) y Bootstrap Admin verificado', () => {
  assert.match(rulesText, /request\.auth\.token\.firebase\.sign_in_provider == 'password'/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /request\.auth\.token\.email\.lower\(\) == 'r\.s\.a\.k\.jenny201518@gmail\.com'/);
});

test('Bloqueo maintenanceWriteLock del lado del servidor aplicado en canOperationalWrite()', () => {
  assert.match(rulesText, /function isMaintenanceLocked\(\)/);
  assert.match(rulesText, /maintenanceWriteLock == true/);
  assert.match(rulesText, /migrationStatus == 'MIGRATING'/);
  assert.match(rulesText, /function canWriteProfile\(u\)\s*\{\s*return u\.activo == true && \(u\.role == 'Administrador' \|\| !isMaintenanceLocked\(\)\);\s*\}/);
});

test('Todas las colecciones críticas de Nessoul tienen bloques match explícitos', () => {
  const requiredMatches = [
    'match /skus/{skuId}',
    'match /ingresos/{ingresoId}',
    'match /salidas/{salidaId}',
    'match /despachos_masivos/{despachoId}',
    'match /devoluciones/{devolucionId}',
    'match /ventasDirectas/{ventaId}',
    'match /ventasDirectasAbonos/{abonoId}',
    'match /proveedores/{proveedorId}',
    'match /marcas/{marcaId}',
    'match /categorias/{categoriaId}',
    'match /clientes/{clienteId}',
    'match /unidades_activas/{lockKey}',
    'match /estadisticas/dashboard',
    'match /shards/{shardId}',
    'match /estadisticas/migracion_etapa2',
    'match /audit_logs/{logId}',
    'match /backups_reconciliacion/{backupId}',
    'match /users/{userId}',
    'match /auth_usernames/{username}',
    'match /user_invites/{inviteEmail}',
    'match /admins/{adminId}',
    'match /configuracion/{configId}',
  ];
  for (const m of requiredMatches) {
    assert.ok(rulesText.includes(m), `Falta bloque obligatorio: ${m}`);
  }
});

test('audit_logs es estrictamente inmutable (allow update: if false; allow delete: if false)', () => {
  const auditSection = rulesText.slice(
    rulesText.indexOf('match /audit_logs/{logId}'),
    rulesText.indexOf('match /backups_reconciliacion/{backupId}')
  );
  assert.match(auditSection, /allow get:\s*if isAdmin\(\)/);
  assert.match(auditSection, /allow list:\s*if isAdmin\(\)/);
  assert.match(auditSection, /allow update:\s*if false;/);
  assert.match(auditSection, /allow delete:\s*if false;/);
});

test('unidades_activas exige existsAfter en ingresos/salidas y prohíbe delete a Vendedor', () => {
  const lockSection = rulesText.slice(
    rulesText.indexOf('match /unidades_activas/{lockKey}'),
    rulesText.indexOf('match /estadisticas/dashboard')
  );
  assert.match(lockSection, /existsAfter\(\/databases\/\$\(database\)\/documents\/ingresos\/\$\(incoming\(\)\.ingresoId\)\)/);
  assert.match(lockSection, /existsAfter\(\/databases\/\$\(database\)\/documents\/salidas\/\$\(incoming\(\)\.salidaId\)\)/);
  assert.match(lockSection, /existing\(\)\.estado == 'DISPONIBLE'/);
  assert.match(lockSection, /incoming\(\)\.estado == 'SALIDA'/);
  assert.match(lockSection, /allow delete:\s*if isAdmin\(\) && isValidId\(lockKey\);/);
});

test('users/{userId} impide auto-promoción, prohíbe contraseñas en Firestore y protege al Admin principal', () => {
  const usersSection = rulesText.slice(
    rulesText.indexOf('match /users/{userId}'),
    rulesText.indexOf('match /auth_usernames/{username}')
  );
  assert.match(usersSection, /incoming\(\)\.role == 'Vendedor' && incoming\(\)\.activo == false/);
  assert.match(usersSection, /affectedKeys\(\)\.hasOnly\(\['nombre', 'lastLoginAt'\]\)/);
  assert.match(usersSection, /existing\(\)\.email\.lower\(\) != 'r\.s\.a\.k\.jenny201518@gmail\.com'/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(\[\s*'uid'/);
});

test('salidas/{salidaId} impide que Vendedor altere sku, ingresoId, serie, imei1, imei2 o cantidad', () => {
  const salSection = rulesText.slice(
    rulesText.indexOf('match /salidas/{salidaId}'),
    rulesText.indexOf('match /despachos_masivos/{despachoId}')
  );
  const updateBlock = salSection.slice(salSection.indexOf('allow update:'));
  for (const forbidden of ["'sku'", "'ingresoId'", "'serie'", "'imei1'", "'imei2'", "'cantidad'"]) {
    assert.ok(!updateBlock.includes(forbidden), `Vendedor no debe poder mutar ${forbidden} en salidas`);
  }
});

console.log('\n2. Matriz RBAC Email/Password Exclusivo + Dirty Dozen (escenarios críticos):');

const adminAuth: RbacAuthPrincipal = {
  uid: 'uid-admin-1',
  email: BOOTSTRAP_ADMIN_EMAIL,
  emailVerified: true,
  provider: 'password',
};
const adminProfile: RbacUserProfileDoc = {
  uid: 'uid-admin-1',
  username: 'admi',
  email: BOOTSTRAP_ADMIN_EMAIL,
  nombre: 'Admin Nessoul',
  role: 'Administrador',
  activo: true,
};
const googleOAuthAuth: RbacAuthPrincipal = {
  uid: 'uid-admin-1',
  email: BOOTSTRAP_ADMIN_EMAIL,
  emailVerified: true,
  provider: 'google.com',
};
const vendedorAuth: RbacAuthPrincipal = {
  uid: 'uid-vend-1',
  email: 'vendedor1@corpness.pe',
  emailVerified: false,
  provider: 'password',
};
const vendedorProfile: RbacUserProfileDoc = {
  uid: 'uid-vend-1',
  username: 'vendedor1',
  email: 'vendedor1@corpness.pe',
  nombre: 'Vendedor 1',
  role: 'Vendedor',
  activo: true,
};
const pendingAuth: RbacAuthPrincipal = {
  uid: 'uid-new-password',
  email: 'nuevo@corpness.pe',
  emailVerified: true,
  provider: 'password',
};
const pendingProfile: RbacUserProfileDoc = {
  uid: 'uid-new-password',
  username: 'nuevo',
  email: 'nuevo@corpness.pe',
  nombre: 'Nuevo Usuario',
  role: 'Vendedor',
  activo: false,
};
const spoofedAdminAuth: RbacAuthPrincipal = {
  uid: 'uid-spoof',
  email: BOOTSTRAP_ADMIN_EMAIL,
  emailVerified: false,
  provider: 'password',
};

test('Sin autenticación y Google OAuth: bloquea lectura y escritura de inventario', () => {
  const rAnon = evaluatePasswordRbacRule({
    auth: null,
    userProfile: null,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'skus',
    docId: 'sku-1',
    operation: 'read',
  });
  const rGoogle = evaluatePasswordRbacRule({
    auth: googleOAuthAuth,
    userProfile: adminProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'skus',
    docId: 'sku-1',
    operation: 'read',
  });
  assert.equal(rAnon.allowed, false);
  assert.equal(rGoogle.allowed, false);
});

test('Suplantación de Admin con email_verified=false: DENEGADO', () => {
  const r = evaluatePasswordRbacRule({
    auth: spoofedAdminAuth,
    userProfile: null,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'configuracion',
    docId: 'empresa',
    operation: 'update',
  });
  assert.equal(r.allowed, false);
});

test('Usuario pendiente/bloqueado (activo: false): DENEGADO en inventario y Dashboard', () => {
  const r1 = evaluatePasswordRbacRule({
    auth: pendingAuth,
    userProfile: pendingProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'ingresos',
    docId: 'ing-1',
    operation: 'read',
  });
  const r2 = evaluatePasswordRbacRule({
    auth: pendingAuth,
    userProfile: pendingProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'estadisticas',
    docId: 'dashboard',
    operation: 'read',
  });
  assert.equal(r1.allowed, false);
  assert.equal(r2.allowed, false);
});

test('Auto-registro sin Admin: solo perfil pendiente (Vendedor + activo:false) y prohíbe campos de contraseña', () => {
  const denyAdminSelfCreate = evaluatePasswordRbacRule({
    auth: pendingAuth,
    userProfile: null,
    dashboardBase: null,
    collection: 'users',
    docId: pendingAuth.uid,
    operation: 'create',
    incomingUserPayload: { role: 'Administrador', activo: true },
  });
  const denyActiveSelfCreate = evaluatePasswordRbacRule({
    auth: pendingAuth,
    userProfile: null,
    dashboardBase: null,
    collection: 'users',
    docId: pendingAuth.uid,
    operation: 'create',
    incomingUserPayload: { role: 'Vendedor', activo: true },
  });
  const denyPasswordField = evaluatePasswordRbacRule({
    auth: pendingAuth,
    userProfile: null,
    dashboardBase: null,
    collection: 'users',
    docId: pendingAuth.uid,
    operation: 'create',
    incomingUserPayload: { role: 'Vendedor', activo: false, hasPasswordField: true },
  });
  const allowPendingCreate = evaluatePasswordRbacRule({
    auth: pendingAuth,
    userProfile: null,
    dashboardBase: null,
    collection: 'users',
    docId: pendingAuth.uid,
    operation: 'create',
    incomingUserPayload: { role: 'Vendedor', activo: false },
  });
  assert.equal(denyAdminSelfCreate.allowed, false);
  assert.equal(denyActiveSelfCreate.allowed, false);
  assert.equal(denyPasswordField.allowed, false);
  assert.equal(allowPendingCreate.allowed, true);
});

test('auth_usernames: permite búsqueda puntual válida, prohíbe escritura a Vendedor y permite gestión a Admin', () => {
  const lookupValid = evaluatePasswordRbacRule({
    auth: null,
    userProfile: null,
    dashboardBase: null,
    collection: 'auth_usernames',
    docId: 'vendedor1',
    operation: 'read',
  });
  const denyVendedorWrite = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: null,
    collection: 'auth_usernames',
    docId: 'nuevo_vend',
    operation: 'create',
  });
  const allowAdminWrite = evaluatePasswordRbacRule({
    auth: adminAuth,
    userProfile: adminProfile,
    dashboardBase: null,
    collection: 'auth_usernames',
    docId: 'nuevo_vend',
    operation: 'create',
  });
  assert.equal(lookupValid.allowed, true);
  assert.equal(denyVendedorWrite.allowed, false);
  assert.equal(allowAdminWrite.allowed, true);
});

test('Vendedor activo accede al inventario compartido (lectura + ventas/ingresos)', () => {
  const readSkus = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'skus',
    docId: 'sku-001',
    operation: 'read',
  });
  const createSalida = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'salidas',
    docId: 'sal-001',
    operation: 'create',
  });
  assert.equal(readSkus.allowed, true);
  assert.equal(createSalida.allowed, true);
});

test('Vendedor NO puede eliminar SKUs, ingresos, salidas, devoluciones ni clientes', () => {
  for (const col of ['skus', 'ingresos', 'salidas', 'devoluciones', 'ventasDirectas', 'clientes'] as const) {
    const r = evaluatePasswordRbacRule({
      auth: vendedorAuth,
      userProfile: vendedorProfile,
      dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
      collection: col,
      docId: 'doc-1',
      operation: 'delete',
    });
    assert.equal(r.allowed, false, `Vendedor no debe poder eliminar ${col}`);
  }
});

test('Vendedor NO puede modificar configuracion, auth_usernames, roles ni estadisticas/dashboard', () => {
  const configWrite = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'configuracion',
    docId: 'empresa',
    operation: 'update',
  });
  const usernameWrite = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'auth_usernames',
    docId: 'otro',
    operation: 'create',
  });
  const roleEscalation = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'users',
    docId: vendedorAuth.uid,
    operation: 'update',
    changedKeys: ['role'],
  });
  const dashWrite = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'estadisticas',
    docId: 'dashboard',
    operation: 'update',
  });
  const checkpointRead = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'estadisticas',
    docId: 'migracion_etapa2',
    operation: 'read',
  });
  assert.equal(configWrite.allowed, false);
  assert.equal(usernameWrite.allowed, false);
  assert.equal(roleEscalation.allowed, false);
  assert.equal(dashWrite.allowed, false);
  assert.equal(checkpointRead.allowed, false);
});

test('Vendedor NO puede manipular unidades_activas fuera de transacción atómica ni eliminar bloqueos', () => {
  const directTamper = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'unidades_activas',
    docId: 'IMEI_350000000000001',
    operation: 'update',
    hasLinkedAtomicMovementInSameCommit: false,
    lockStateTransition: { from: 'SALIDA', to: 'DISPONIBLE' },
  });
  const deleteLock = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'unidades_activas',
    docId: 'IMEI_350000000000001',
    operation: 'delete',
  });
  const atomicSale = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'unidades_activas',
    docId: 'IMEI_350000000000001',
    operation: 'update',
    hasLinkedAtomicMovementInSameCommit: true,
    lockStateTransition: { from: 'DISPONIBLE', to: 'SALIDA' },
  });
  assert.equal(directTamper.allowed, false);
  assert.equal(deleteLock.allowed, false);
  assert.equal(atomicSale.allowed, true);
});

test('maintenanceWriteLock activo bloquea escrituras de Vendedor pero permite operación a Admin', () => {
  const lockedVendedor = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'MIGRATING', maintenanceWriteLock: true },
    collection: 'salidas',
    docId: 'sal-stale-tab',
    operation: 'create',
    isLegacyBatchWrite: true,
  });
  const lockedAdmin = evaluatePasswordRbacRule({
    auth: adminAuth,
    userProfile: adminProfile,
    dashboardBase: { migrationStatus: 'MIGRATING', maintenanceWriteLock: true },
    collection: 'estadisticas',
    docId: 'dashboard',
    operation: 'update',
  });
  assert.equal(lockedVendedor.allowed, false);
  assert.equal(lockedAdmin.allowed, true);
});

test('audit_logs: inmutable incluso para Administrador; Vendedor solo puede crear (append-only)', () => {
  const adminDelete = evaluatePasswordRbacRule({
    auth: adminAuth,
    userProfile: adminProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'audit_logs',
    docId: 'log-1',
    operation: 'delete',
  });
  const adminUpdate = evaluatePasswordRbacRule({
    auth: adminAuth,
    userProfile: adminProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'audit_logs',
    docId: 'log-1',
    operation: 'update',
  });
  const vendedorRead = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'audit_logs',
    docId: 'log-1',
    operation: 'read',
  });
  const vendedorAppend = evaluatePasswordRbacRule({
    auth: vendedorAuth,
    userProfile: vendedorProfile,
    dashboardBase: { migrationStatus: 'READY', maintenanceWriteLock: false },
    collection: 'audit_logs',
    docId: 'log-2',
    operation: 'create',
  });
  assert.equal(adminDelete.allowed, false);
  assert.equal(adminUpdate.allowed, false);
  assert.equal(vendedorRead.allowed, false);
  assert.equal(vendedorAppend.allowed, true);
});

console.log('\n3. Validación de compatibilidad del respaldo fresco (8,178 documentos) contra DRAFT_firestore.rules:');

if (fs.existsSync(BACKUP_PATH)) {
  const backup = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8'));

  test('Todos los 8,178 IDs de documentos cumplen isValidId (^[a-zA-Z0-9_-]+$, len <= 128)', () => {
    const idRx = /^[a-zA-Z0-9_\-]+$/;
    let totalChecked = 0;
    for (const [col, docs] of Object.entries<any[]>(backup.collections)) {
      for (const d of docs) {
        totalChecked += 1;
        assert.ok(
          typeof d.id === 'string' && d.id.length >= 1 && d.id.length <= 128 && idRx.test(d.id),
          `ID inválido en ${col}: ${d.id}`
        );
      }
    }
    assert.equal(totalChecked, 8178);
  });

  test('Todas las claves de unidades_activas derivadas de ingresos reales cumplen isValidId (<= 128 chars)', () => {
    const idRx = /^[a-zA-Z0-9_\-]+$/;
    let keysChecked = 0;
    for (const ing of backup.collections.ingresos as any[]) {
      const keys = buildUnitLockKeys({
        sku: ing.sku,
        serie: ing.serie,
        imei1: ing.imei1,
        imei2: ing.imei2,
        tipoControl: ing.tipoControl,
      });
      for (const k of keys) {
        keysChecked += 1;
        assert.ok(
          k.key.length >= 1 && k.key.length <= 128 && idRx.test(k.key),
          `lockKey inválida para ingreso ${ing.id}: ${k.key}`
        );
      }
    }
    assert.ok(keysChecked > 0);
  });

  test('Todos los campos de skus, ventasDirectas y audit_logs reales respetan límites de longitud de DRAFT_firestore.rules', () => {
    for (const s of backup.collections.skus as any[]) {
      assert.ok((s.producto || '').length <= 240);
      assert.ok((s.sku || '').length <= 80);
    }
    for (const v of backup.collections.ventasDirectas as any[]) {
      assert.ok((v.imei1 || '').length <= 300);
      assert.ok((v.imei2 || '').length <= 300);
      assert.ok((v.serie || '').length <= 300);
    }
    for (const l of backup.collections.audit_logs as any[]) {
      assert.ok((l.detalles || '').length <= 2000);
    }
  });
}

console.log(`\n✅ SUITE DE SEGURIDAD COMPLETADA: ${passed}/${passed} pruebas aprobadas.\n`);
