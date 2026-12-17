/**
 * Nessoul — Real Firebase Firestore Emulator Security Rules Test Suite
 *
 * Executes DRAFT_firestore.rules directly inside the official Firebase Firestore Emulator
 * using @firebase/rules-unit-testing (Java 11+ / OpenJDK 21).
 *
 * Run with:
 *   firebase emulators:exec --only firestore "npx tsx tests/firestoreEmulator.test.ts"
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  collection,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
  increment,
} from 'firebase/firestore';
import {
  isValidRealEmail,
  resolveLoginIdentifierWithLookup,
} from '../src/utils/authIdentifier';
import {
  createFirestoreEtapa2Adapter,
  ETAPA2_CONFIRMATION_TOKEN,
  ETAPA2_REFERENCE_BACKUP,
  executeEtapa2Migration,
} from '../src/utils/etapa2Migration';

const PROJECT_ID = 'nessoul-security-emulator-test';
const RULES_PATH = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const BOOTSTRAP_ADMIN_EMAIL = 'r.s.a.k.jenny201518@gmail.com';

const NOW = '2026-12-17T18:00:00.000Z';

async function main() {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const hostPort = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  const host = hostPort[0];
  const port = Number(hostPort[1] || 8080);

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host,
      port,
      rules,
    },
  });

  let passed = 0;
  let failed = 0;
  const runTest = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed += 1;
      console.log(`  ✓ ${name}`);
    } catch (err: any) {
      failed += 1;
      console.error(`  ✗ ${name}`);
      console.error(`    -> ${err?.message || err}`);
    }
  };

  console.log(`\n=== NESSOUL — PRUEBAS REALES EN FIREBASE FIRESTORE EMULATOR (${host}:${port}) ===\n`);

  try {
    // Seed realistic historical & initial production-like state (bypassing rules)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();

      // Bootstrap Admin profile
      await setDoc(doc(db, 'users', 'uid-admin'), {
        uid: 'uid-admin',
        ownerId: 'uid-admin',
        username: 'admi',
        nombre: 'Administrador Nessoul',
        email: BOOTSTRAP_ADMIN_EMAIL,
        role: 'Administrador',
        activo: true,
        createdAt: NOW,
        lastLoginAt: NOW,
      });

      // Active Vendedor profile (Email/Password + username)
      await setDoc(doc(db, 'users', 'uid-vendedor-1'), {
        uid: 'uid-vendedor-1',
        ownerId: 'uid-vendedor-1',
        username: 'vendedor1',
        nombre: 'Vendedor Activo 1',
        email: 'vendedor1@corpness.pe',
        role: 'Vendedor',
        activo: true,
        createdBy: BOOTSTRAP_ADMIN_EMAIL,
        createdAt: NOW,
        lastLoginAt: NOW,
      });

      // Pending / Blocked Password user profile
      await setDoc(doc(db, 'users', 'uid-pending'), {
        uid: 'uid-pending',
        ownerId: 'uid-pending',
        username: 'pendiente1',
        nombre: 'Usuario Pendiente',
        email: 'pendiente@corpness.pe',
        role: 'Vendedor',
        activo: false,
        createdAt: NOW,
        lastLoginAt: NOW,
      });

      // Username resolution directory (auth_usernames)
      await setDoc(doc(db, 'auth_usernames', 'admi'), {
        username: 'admi',
        loginEmail: BOOTSTRAP_ADMIN_EMAIL,
        uid: 'uid-admin',
        updatedAt: NOW,
      });
      await setDoc(doc(db, 'auth_usernames', 'vendedor1'), {
        username: 'vendedor1',
        loginEmail: 'vendedor1@corpness.pe',
        uid: 'uid-vendedor-1',
        updatedAt: NOW,
      });

      // Historical SKU WITHOUT ownerId (matching 100% of real production records)
      await setDoc(doc(db, 'skus', 'sku-hist-1'), {
        id: 'sku-hist-1',
        sku: 'CEL-XIAOMI-01',
        producto: 'REDMI NOTE 14 PRO',
        categoria: 'CELULARES',
        marca: 'XIAOMI',
        precioVenta: 1200,
        precioPase: 1050,
        stockMinimo: 2,
        stockActual: 2,
        valorStockPeps: 1800,
        unidadesSinCosto: 0,
        tipoControl: 'IMEI_SERIE',
        createdAt: '2025-05-01',
      });

      // Historical Ingreso WITHOUT ownerId
      await setDoc(doc(db, 'ingresos', 'ing-hist-1'), {
        id: 'ing-hist-1',
        fechaIngreso: '2025-05-02',
        sku: 'CEL-XIAOMI-01',
        categoria: 'CELULARES',
        marca: 'XIAOMI',
        proveedor: 'PROVEEDOR DEMO',
        emision: 'FACTURADO',
        producto: 'REDMI NOTE 14 PRO',
        cantidad: 1,
        cantidadDisponible: 1,
        precioCompra: 900,
        serie: 'SN-HIST-001',
        imei1: '350000000000001',
        imei2: '',
        tipoControl: 'IMEI_SERIE',
        estadoUnidad: 'DISPONIBLE',
        createdAt: '2025-05-02',
      });

      // Active lock for historical ingreso (exact UnidadActivaLockDoc schema)
      await setDoc(doc(db, 'unidades_activas', 'IMEI_350000000000001'), {
        id: 'IMEI_350000000000001',
        unidadId: 'ing-hist-1',
        tipo: 'IMEI',
        codigoCanonico: '350000000000001',
        imeiSlot: 'IMEI1',
        sku: 'CEL-XIAOMI-01',
        ingresoId: 'ing-hist-1',
        estado: 'DISPONIBLE',
        updatedAt: NOW,
      });

      // Duplicate-series conflict lock (one of the 7 pairs)
      await setDoc(doc(db, 'unidades_activas', 'SERIE_DUPSKU_DUP001'), {
        id: 'SERIE_DUPSKU_DUP001',
        unidadId: 'ing-dup-a',
        tipo: 'SERIE',
        codigoCanonico: 'DUP001',
        sku: 'DUPSKU',
        ingresoId: 'ing-dup-a',
        estado: 'DISPONIBLE',
        isDuplicateSerieConflict: true,
        conflictIngresoIds: ['ing-dup-a', 'ing-dup-b'],
        updatedAt: NOW,
      });

      // Existing closed salida created by Admin (has ownerId)
      await setDoc(doc(db, 'salidas', 'sal-closed-1'), {
        id: 'sal-closed-1',
        ownerId: 'uid-admin',
        fechaSalida: '2026-12-16',
        sku: 'CEL-XIAOMI-01',
        marca: 'XIAOMI',
        plataformaVenta: 'TIENDA',
        tipoVenta: 'CONTADO',
        categoria: 'CELULARES',
        producto: 'REDMI NOTE 14 PRO',
        precioVenta: 1200,
        precioCompra: 900,
        cantidad: 1,
        serie: 'SN-OLD-999',
        imei1: '350000000000099',
        ingresoId: 'ing-old-999',
        cliente: 'Cliente Inicial',
        createdAt: NOW,
      });

      // Existing CANCELADO ventaDirecta
      await setDoc(doc(db, 'ventasDirectas', 'vd-cancelada-1'), {
        id: 'vd-cancelada-1',
        ownerId: 'uid-admin',
        fechaPedido: '2026-12-10',
        modelo: 'REDMI NOTE 14 PRO',
        documento: 'BOLETA',
        estadoPago: 'CANCELADO',
        ventaEmpresa: 'CORPORACION M&P',
        precioVenta: 1200,
        montoPagado: 1200,
        saldoPendiente: 0,
        despachado: false,
        createdAt: NOW,
      });

      // Corporate config
      await setDoc(doc(db, 'configuracion', 'empresa'), {
        id: 'empresa',
        nombreEmpresa: 'CORPORACIÓN M&P S.A.C',
        ruc: '20601234567',
        moneda: 'PEN (S/)',
      });

      // Dashboard base (exact DashboardBaseDoc schema) + shard 0 + checkpoint
      await setDoc(doc(db, 'estadisticas', 'dashboard'), {
        schemaVersion: 2,
        shardCount: 10,
        migrationStatus: 'READY',
        transactionsEnabled: true,
        maintenanceWriteLock: false,
        baseHistoricoIngresosMonto: 2030803.36,
        baseHistoricoIngresosUnidades: 3009,
        ajusteDevolucionesSinCantidadMonto: 1110,
        ajusteDevolucionesSinCantidadCount: 3,
        baseHistoricoSalidasMonto: 1886666.49,
        baseHistoricoSalidasUnidades: 2363,
        salidasHistoricasSinCostoCount: 5,
        lastReconciledAt: NOW,
        lastReconciledBy: BOOTSTRAP_ADMIN_EMAIL,
      });
      await setDoc(doc(db, 'estadisticas', 'dashboard', 'shards', '0'), {
        id: '0',
        deltaIngresosMonto: 0,
        deltaIngresosUnidades: 0,
        deltaSalidasMonto: 0,
        deltaSalidasUnidades: 0,
        updatedAt: NOW,
      });
      await setDoc(doc(db, 'estadisticas', 'migracion_etapa2'), {
        migrationId: 'mig-init',
        phase: 'COMPLETED',
        startedAt: NOW,
        updatedAt: NOW,
        startedBy: BOOTSTRAP_ADMIN_EMAIL,
        shardsCompleted: true,
        skusProcessedCount: 679,
        skusTotalCount: 679,
        locksProcessedCount: 665,
        locksTotalCount: 665,
      });

      // Audit log
      await setDoc(doc(db, 'audit_logs', 'log-init-1'), {
        id: 'log-init-1',
        ownerId: 'uid-admin',
        timestamp: NOW,
        fechaHora: NOW,
        usuario: 'Admin',
        rol: 'Administrador',
        accion: 'CREAR',
        modulo: 'Sistema',
        registroAfectado: 'INIT',
        detalles: 'Registro inicial',
      });
    });

    const anonDb = testEnv.unauthenticatedContext().firestore();
    const adminDb = testEnv
      .authenticatedContext('uid-admin', {
        email: BOOTSTRAP_ADMIN_EMAIL,
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    const googleOAuthAdminDb = testEnv
      .authenticatedContext('uid-admin', {
        email: BOOTSTRAP_ADMIN_EMAIL,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    const googleOAuthVendedorDb = testEnv
      .authenticatedContext('uid-vendedor-1', {
        email: 'vendedor1@corpness.pe',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    const spoofedAdminDb = testEnv
      .authenticatedContext('uid-spoof', {
        email: BOOTSTRAP_ADMIN_EMAIL,
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    const vendedorDb = testEnv
      .authenticatedContext('uid-vendedor-1', {
        email: 'vendedor1@corpness.pe',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    const pendingDb = testEnv
      .authenticatedContext('uid-pending', {
        email: 'pendiente@corpness.pe',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    const newUninvitedDb = testEnv
      .authenticatedContext('uid-new-uninvited', {
        email: 'desconocido@corpness.pe',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    const adminCreatedVendedorDb = testEnv
      .authenticatedContext('uid-vendedor-2', {
        email: 'carlos.ventas@corpness.pe',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // --- 1. Autenticación Email/Password Exclusiva, Suplantación y Usuarios Pendientes ---
    await runTest('1. Anónimo y Google OAuth (sign_in_provider=google.com) DENEGADOS en inventario y configuración', async () => {
      await assertFails(getDoc(doc(anonDb, 'skus', 'sku-hist-1')));
      await assertFails(getDocs(collection(anonDb, 'ingresos')));
      await assertFails(getDoc(doc(anonDb, 'estadisticas', 'dashboard')));
      await assertFails(getDoc(doc(anonDb, 'configuracion', 'empresa')));
      // Google OAuth tokens MUST be rejected server-side even for Admin or active Vendedor emails!
      await assertFails(getDoc(doc(googleOAuthAdminDb, 'skus', 'sku-hist-1')));
      await assertFails(updateDoc(doc(googleOAuthAdminDb, 'configuracion', 'empresa'), { nombreEmpresa: 'OAUTH' }));
      await assertFails(getDoc(doc(googleOAuthVendedorDb, 'skus', 'sku-hist-1')));
      await assertFails(getDocs(collection(googleOAuthVendedorDb, 'ingresos')));
    });

    await runTest('2. Suplantación Admin con email_verified=false: DENEGADO en todo', async () => {
      await assertFails(getDoc(doc(spoofedAdminDb, 'skus', 'sku-hist-1')));
      await assertFails(
        setDoc(doc(spoofedAdminDb, 'admins', 'uid-spoof'), {
          uid: 'uid-spoof',
          email: BOOTSTRAP_ADMIN_EMAIL,
          createdAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(spoofedAdminDb, 'configuracion', 'empresa'), {
          nombreEmpresa: 'HACKED',
        })
      );
    });

    await runTest('3. Usuario pendiente/bloqueado (activo=false): denegado en inventario y NO puede auto-activarse ni elevar rol', async () => {
      await assertFails(getDoc(doc(pendingDb, 'skus', 'sku-hist-1')));
      await assertFails(getDoc(doc(pendingDb, 'estadisticas', 'dashboard')));
      await assertFails(updateDoc(doc(pendingDb, 'users', 'uid-pending'), { activo: true }));
      await assertFails(updateDoc(doc(pendingDb, 'users', 'uid-pending'), { role: 'Administrador' }));
      await assertSucceeds(getDoc(doc(pendingDb, 'users', 'uid-pending')));
    });

    await runTest('4. Auto-registro sin Admin: bloquea Admin/activo=true y PROHÍBE guardar contraseñas en Firestore', async () => {
      await assertFails(
        setDoc(doc(newUninvitedDb, 'users', 'uid-new-uninvited'), {
          uid: 'uid-new-uninvited',
          ownerId: 'uid-new-uninvited',
          nombre: 'Intruso',
          email: 'desconocido@corpness.pe',
          role: 'Administrador',
          activo: true,
          createdAt: NOW,
          lastLoginAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(newUninvitedDb, 'users', 'uid-new-uninvited'), {
          uid: 'uid-new-uninvited',
          ownerId: 'uid-new-uninvited',
          nombre: 'Intruso',
          email: 'desconocido@corpness.pe',
          role: 'Vendedor',
          activo: true,
          createdAt: NOW,
          lastLoginAt: NOW,
        })
      );
      // Storing password/clave/hash in Firestore MUST FAIL even for Admin!
      await assertFails(
        setDoc(doc(adminDb, 'users', 'uid-pw-leak'), {
          uid: 'uid-pw-leak',
          ownerId: 'uid-pw-leak',
          username: 'pwleak',
          nombre: 'Leak Test',
          email: 'leak@corpness.pe',
          password: 'PlainTextPassword123',
          role: 'Vendedor',
          activo: true,
          createdAt: NOW,
          lastLoginAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(newUninvitedDb, 'users', 'uid-new-uninvited'), {
          uid: 'uid-new-uninvited',
          ownerId: 'uid-new-uninvited',
          nombre: 'Nuevo Solicitante',
          email: 'desconocido@corpness.pe',
          role: 'Vendedor',
          activo: false,
          createdAt: NOW,
          lastLoginAt: NOW,
        })
      );
    });

    await runTest('5. Admin crea Vendedor con correo real obligatorio (rechaza sin correo/interno), resuelve @usuario/usuario/correo y bloquea al instante', async () => {
      // Exact-key username lookup allowed; listing entire directory denied to anon & Vendedor
      await assertSucceeds(getDoc(doc(anonDb, 'auth_usernames', 'vendedor1')));
      await assertFails(getDocs(collection(anonDb, 'auth_usernames')));
      await assertFails(getDocs(collection(vendedorDb, 'auth_usernames')));
      await assertFails(
        setDoc(doc(vendedorDb, 'auth_usernames', 'hacked'), {
          username: 'hacked',
          loginEmail: 'vendedor1@corpness.pe',
          uid: 'uid-vendedor-1',
          updatedAt: NOW,
        })
      );

      // Server MUST REJECT creating accounts without real email, with malformed email, or with @usuarios.nessoul.app
      await assertFails(
        setDoc(doc(adminDb, 'users', 'uid-no-email'), {
          uid: 'uid-no-email',
          ownerId: 'uid-no-email',
          username: 'sinemail',
          nombre: 'Sin Correo',
          role: 'Vendedor',
          activo: true,
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(adminDb, 'users', 'uid-internal-email'), {
          uid: 'uid-internal-email',
          ownerId: 'uid-internal-email',
          username: 'interno1',
          nombre: 'Correo Interno',
          email: 'interno1@usuarios.nessoul.app',
          role: 'Vendedor',
          activo: true,
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(adminDb, 'auth_usernames', 'interno1'), {
          username: 'interno1',
          loginEmail: 'interno1@usuarios.nessoul.app',
          uid: 'uid-internal-email',
          updatedAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(adminDb, 'users', 'uid-bad-email'), {
          uid: 'uid-bad-email',
          ownerId: 'uid-bad-email',
          username: 'malemail',
          nombre: 'Correo Malo',
          email: 'no-es-un-correo',
          role: 'Vendedor',
          activo: true,
          createdAt: NOW,
        })
      );

      // Admin creates Vendedor 2 profile + auth_usernames mapping with REAL email
      await assertSucceeds(
        setDoc(doc(adminDb, 'users', 'uid-vendedor-2'), {
          uid: 'uid-vendedor-2',
          ownerId: 'uid-vendedor-2',
          username: 'carlos.ventas',
          nombre: 'Carlos Ventas',
          email: 'carlos.ventas@corpness.pe',
          role: 'Vendedor',
          activo: true,
          createdBy: BOOTSTRAP_ADMIN_EMAIL,
          createdAt: NOW,
          lastLoginAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(adminDb, 'auth_usernames', 'carlos.ventas'), {
          username: 'carlos.ventas',
          loginEmail: 'carlos.ventas@corpness.pe',
          uid: 'uid-vendedor-2',
          updatedAt: NOW,
        })
      );

      // Verify login & password-recovery identifier resolution against LIVE Emulator auth_usernames
      const lookupFromEmulator = async (cleanUsername: string): Promise<string | null> => {
        const snap = await getDoc(doc(anonDb, 'auth_usernames', cleanUsername));
        return snap.exists() ? String((snap.data() as any).loginEmail || '') : null;
      };

      const resAtAdmi = await resolveLoginIdentifierWithLookup({
        rawIdentifier: '@admi',
        lookupUsernameEmail: lookupFromEmulator,
        bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
      });
      const resAdmi = await resolveLoginIdentifierWithLookup({
        rawIdentifier: 'admi',
        lookupUsernameEmail: lookupFromEmulator,
        bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
      });
      const resAtVendedor1 = await resolveLoginIdentifierWithLookup({
        rawIdentifier: '@vendedor1',
        lookupUsernameEmail: lookupFromEmulator,
        bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
      });
      const resVendedor1 = await resolveLoginIdentifierWithLookup({
        rawIdentifier: 'vendedor1',
        lookupUsernameEmail: lookupFromEmulator,
        bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
      });
      const resAtCarlos = await resolveLoginIdentifierWithLookup({
        rawIdentifier: '@carlos.ventas',
        lookupUsernameEmail: lookupFromEmulator,
        bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
      });
      const resEmailDirect = await resolveLoginIdentifierWithLookup({
        rawIdentifier: 'correo@empresa.com',
        lookupUsernameEmail: lookupFromEmulator,
        bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
      });

      assert.equal(resAtAdmi.email, BOOTSTRAP_ADMIN_EMAIL);
      assert.equal(resAtAdmi.username, 'admi');
      assert.equal(resAdmi.email, BOOTSTRAP_ADMIN_EMAIL);
      assert.equal(resAdmi.username, 'admi');
      assert.equal(resAtVendedor1.email, 'vendedor1@corpness.pe');
      assert.equal(resAtVendedor1.username, 'vendedor1');
      assert.equal(resVendedor1.email, 'vendedor1@corpness.pe');
      assert.equal(resVendedor1.username, 'vendedor1');
      assert.equal(resAtCarlos.email, 'carlos.ventas@corpness.pe');
      assert.equal(resAtCarlos.username, 'carlos.ventas');
      assert.equal(resEmailDirect.email, 'correo@empresa.com');
      assert.equal(resEmailDirect.username, null);

      // Every resolved target email for Admin & Vendedores is a real routable email eligible for sendPasswordResetEmail
      assert.equal(isValidRealEmail(resAtAdmi.email), true);
      assert.equal(isValidRealEmail(resAtVendedor1.email), true);
      assert.equal(isValidRealEmail(resAtCarlos.email), true);
      assert.equal(isValidRealEmail('test@usuarios.nessoul.app'), false);

      // Invalid/malformed identifiers cleanly rejected
      for (const badId of ['@@admi', '@ab', 'invalido@', 'x@usuarios.nessoul.app', '@noexiste']) {
        await assert.rejects(
          resolveLoginIdentifierWithLookup({
            rawIdentifier: badId,
            lookupUsernameEmail: lookupFromEmulator,
            bootstrapAdminEmail: BOOTSTRAP_ADMIN_EMAIL,
          })
        );
      }

      // Admin records passwordResetRequestedAt when triggering password reset for Vendedor 2 (allowed for Admin, denied for Vendedor)
      await assertSucceeds(
        updateDoc(doc(adminDb, 'users', 'uid-vendedor-2'), {
          passwordResetRequestedAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(vendedorDb, 'users', 'uid-vendedor-2'), {
          passwordResetRequestedAt: NOW,
        })
      );

      // New Vendedor 2 immediately accesses shared inventory
      await assertSucceeds(getDoc(doc(adminCreatedVendedorDb, 'skus', 'sku-hist-1')));

      // Admin blocks Vendedor 2 (activo: false) -> access immediately revoked on server!
      await assertSucceeds(updateDoc(doc(adminDb, 'users', 'uid-vendedor-2'), { activo: false }));
      await assertFails(getDoc(doc(adminCreatedVendedorDb, 'skus', 'sku-hist-1')));
      await assertFails(
        setDoc(doc(adminCreatedVendedorDb, 'marcas', 'marca-blocked-user'), {
          id: 'marca-blocked-user',
          ownerId: 'uid-vendedor-2',
          nombre: 'NO_DEBE_GUARDAR',
        })
      );
    });

    // --- 2. Permisos definitivos: Vendedor (SOLO LECTURA Dashboard + Inventario) vs Administrador (Control Total) ---
    await runTest('6. Vendedor activo SOLO puede leer Dashboard General e Inventario General (skus, marcas, categorias, estadisticas/dashboard, shards, propio users/{uid})', async () => {
      await assertSucceeds(getDoc(doc(vendedorDb, 'skus', 'sku-hist-1')));
      await assertSucceeds(getDocs(collection(vendedorDb, 'skus')));
      await assertSucceeds(getDocs(collection(vendedorDb, 'marcas')));
      await assertSucceeds(getDocs(collection(vendedorDb, 'categorias')));
      await assertSucceeds(getDoc(doc(vendedorDb, 'estadisticas', 'dashboard')));
      await assertSucceeds(getDocs(collection(vendedorDb, 'estadisticas', 'dashboard', 'shards')));
      await assertSucceeds(getDoc(doc(vendedorDb, 'users', 'uid-vendedor-1')));
    });

    await runTest('7. Vendedor DENEGADO al leer cualquier módulo restringido (ingresos, salidas, despachos, devoluciones, ventasDirectas, abonos, proveedores, clientes, unidades_activas, configuracion, audit_logs, checkpoints, backups, otros users)', async () => {
      await assertFails(getDoc(doc(vendedorDb, 'ingresos', 'ing-hist-1')));
      await assertFails(getDocs(collection(vendedorDb, 'ingresos')));
      await assertFails(getDoc(doc(vendedorDb, 'salidas', 'sal-closed-1')));
      await assertFails(getDocs(collection(vendedorDb, 'salidas')));
      await assertFails(getDocs(collection(vendedorDb, 'despachos_masivos')));
      await assertFails(getDocs(collection(vendedorDb, 'devoluciones')));
      await assertFails(getDoc(doc(vendedorDb, 'ventasDirectas', 'vd-cancelada-1')));
      await assertFails(getDocs(collection(vendedorDb, 'ventasDirectas')));
      await assertFails(getDocs(collection(vendedorDb, 'ventasDirectasAbonos')));
      await assertFails(getDocs(collection(vendedorDb, 'proveedores')));
      await assertFails(getDocs(collection(vendedorDb, 'clientes')));
      await assertFails(getDoc(doc(vendedorDb, 'unidades_activas', 'IMEI_350000000000001')));
      await assertFails(getDocs(collection(vendedorDb, 'unidades_activas')));
      await assertFails(getDoc(doc(vendedorDb, 'configuracion', 'empresa')));
      await assertFails(getDocs(collection(vendedorDb, 'configuracion')));
      await assertFails(getDoc(doc(vendedorDb, 'estadisticas', 'migracion_etapa2')));
      await assertFails(getDoc(doc(vendedorDb, 'audit_logs', 'log-init-1')));
      await assertFails(getDocs(collection(vendedorDb, 'audit_logs')));
      await assertFails(getDocs(collection(vendedorDb, 'backups_reconciliacion')));
      await assertFails(getDocs(collection(vendedorDb, 'users')));
      await assertFails(getDoc(doc(vendedorDb, 'users', 'uid-admin')));
      await assertFails(getDoc(doc(vendedorDb, 'admins', 'uid-admin')));
    });

    await runTest('8. Vendedor tiene CERO escrituras permitidas en Firebase (setDoc, updateDoc, deleteDoc, writeBatch y runTransaction DENEGADOS en TODAS las colecciones)', async () => {
      // Self profile edits (even lastLoginAt or role) DENIED
      await assertFails(updateDoc(doc(vendedorDb, 'users', 'uid-vendedor-1'), { role: 'Administrador' }));
      await assertFails(updateDoc(doc(vendedorDb, 'users', 'uid-vendedor-1'), { activo: false }));
      await assertFails(updateDoc(doc(vendedorDb, 'users', 'uid-vendedor-1'), { lastLoginAt: NOW }));

      // SKUs, marcas, categorias create/update/delete DENIED
      await assertFails(updateDoc(doc(vendedorDb, 'skus', 'sku-hist-1'), { precioVenta: 999, updatedAt: NOW }));
      await assertFails(deleteDoc(doc(vendedorDb, 'skus', 'sku-hist-1')));
      await assertFails(
        setDoc(doc(vendedorDb, 'marcas', 'marca-vendedor-try'), {
          id: 'marca-vendedor-try',
          ownerId: 'uid-vendedor-1',
          nombre: 'PROHIBIDA',
        })
      );
      await assertFails(
        setDoc(doc(vendedorDb, 'categorias', 'cat-vendedor-try'), {
          id: 'cat-vendedor-try',
          ownerId: 'uid-vendedor-1',
          nombre: 'PROHIBIDA',
        })
      );

      // Ingresos, salidas, ventasDirectas, abonos, proveedores, clientes, configuracion, estadisticas, shards, locks, audit_logs DENIED
      await assertFails(
        setDoc(doc(vendedorDb, 'ingresos', 'ing-vend-try'), {
          id: 'ing-vend-try',
          ownerId: 'uid-vendedor-1',
          fechaIngreso: '2026-12-17',
          sku: 'CEL-XIAOMI-01',
          categoria: 'CELULARES',
          marca: 'XIAOMI',
          proveedor: 'PROV',
          emision: 'FACTURADO',
          producto: 'REDMI NOTE 14 PRO',
          cantidad: 1,
          precioCompra: 900,
          createdAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(vendedorDb, 'salidas', 'sal-vend-try'), {
          id: 'sal-vend-try',
          ownerId: 'uid-vendedor-1',
          fechaSalida: '2026-12-17',
          sku: 'CEL-XIAOMI-01',
          marca: 'XIAOMI',
          plataformaVenta: 'TIENDA',
          tipoVenta: 'CONTADO',
          categoria: 'CELULARES',
          producto: 'REDMI NOTE 14 PRO',
          precioVenta: 1200,
          createdAt: NOW,
        })
      );
      await assertFails(updateDoc(doc(vendedorDb, 'salidas', 'sal-closed-1'), { observaciones: 'Intento Vendedor' }));
      await assertFails(updateDoc(doc(vendedorDb, 'ventasDirectas', 'vd-cancelada-1'), { despachado: true }));
      await assertFails(updateDoc(doc(vendedorDb, 'configuracion', 'empresa'), { nombreEmpresa: 'OTRA' }));
      await assertFails(updateDoc(doc(vendedorDb, 'estadisticas', 'dashboard'), { baseHistoricoIngresosMonto: 0 }));
      await assertFails(
        updateDoc(doc(vendedorDb, 'estadisticas', 'dashboard', 'shards', '0'), {
          deltaSalidasUnidades: increment(1),
          updatedAt: NOW,
        })
      );
      await assertFails(
        updateDoc(doc(vendedorDb, 'unidades_activas', 'IMEI_350000000000001'), {
          estado: 'SALIDA',
          salidaId: 'sal-vend-try',
          updatedAt: NOW,
        })
      );
      await assertFails(
        setDoc(doc(vendedorDb, 'audit_logs', 'log-vend-try'), {
          id: 'log-vend-try',
          ownerId: 'uid-vendedor-1',
          timestamp: NOW,
          fechaHora: NOW,
          usuario: 'Vendedor 1',
          rol: 'Vendedor',
          accion: 'VENTA',
          modulo: 'Salidas',
          registroAfectado: 'sal-1',
          detalles: 'Intento',
        })
      );

      // Direct writeBatch and runTransaction bypass attempts DENIED
      const vendBatch = writeBatch(vendedorDb);
      vendBatch.set(doc(vendedorDb, 'clientes', 'cli-vend-try'), {
        id: 'cli-vend-try',
        ownerId: 'uid-vendedor-1',
        nombre: 'Cliente Prohibido',
        createdAt: NOW,
      });
      await assertFails(vendBatch.commit());

      await assertFails(
        runTransaction(vendedorDb, async (tx) => {
          tx.update(doc(vendedorDb, 'skus', 'sku-hist-1'), {
            stockActual: 99,
            updatedAt: NOW,
          });
        })
      );
    });

    await runTest('9. audit_logs inmutable incluso para Administrador (append-only); Admin principal protegido', async () => {
      await assertSucceeds(getDoc(doc(adminDb, 'audit_logs', 'log-init-1')));
      await assertFails(updateDoc(doc(adminDb, 'audit_logs', 'log-init-1'), { detalles: 'Alterado' }));
      await assertFails(deleteDoc(doc(adminDb, 'audit_logs', 'log-init-1')));
      await assertSucceeds(
        setDoc(doc(adminDb, 'audit_logs', 'log-admin-1'), {
          id: 'log-admin-1',
          ownerId: 'uid-admin',
          timestamp: NOW,
          fechaHora: NOW,
          usuario: 'Admin',
          rol: 'Administrador',
          accion: 'EDITAR',
          modulo: 'Configuración',
          registroAfectado: 'empresa',
          detalles: 'Registro append-only Admin OK',
        })
      );
      // Primary Admin cannot be demoted or deleted
      await assertFails(updateDoc(doc(adminDb, 'users', 'uid-admin'), { role: 'Vendedor', activo: false }));
      await assertFails(deleteDoc(doc(adminDb, 'users', 'uid-admin')));
    });

    // --- 3. Control Total del Administrador: Transacciones Atómicas, Lotes Masivos, Usuarios y Configuración ---
    await runTest('10. Administrador conserva control total en transacciones atómicas (Ingreso + Salida + Lock + SKU + Shard)', async () => {
      await assertSucceeds(
        runTransaction(adminDb, async (tx) => {
          tx.set(doc(adminDb, 'ingresos', 'ing-tx-admin-1'), {
            id: 'ing-tx-admin-1',
            ownerId: 'uid-admin',
            fechaIngreso: '2026-12-17',
            sku: 'CEL-XIAOMI-01',
            categoria: 'CELULARES',
            marca: 'XIAOMI',
            proveedor: 'PROV',
            emision: 'FACTURADO',
            producto: 'REDMI NOTE 14 PRO',
            cantidad: 1,
            cantidadDisponible: 1,
            precioCompra: 900,
            serie: 'SN-TX-ADMIN-1',
            imei1: '350000000000002',
            tipoControl: 'IMEI_SERIE',
            estadoUnidad: 'DISPONIBLE',
            createdAt: NOW,
          });
          tx.set(doc(adminDb, 'unidades_activas', 'IMEI_350000000000002'), {
            id: 'IMEI_350000000000002',
            unidadId: 'ing-tx-admin-1',
            tipo: 'IMEI',
            codigoCanonico: '350000000000002',
            imeiSlot: 'IMEI1',
            sku: 'CEL-XIAOMI-01',
            ingresoId: 'ing-tx-admin-1',
            estado: 'DISPONIBLE',
            updatedAt: NOW,
          });
          tx.update(doc(adminDb, 'skus', 'sku-hist-1'), {
            stockActual: 3,
            valorStockPeps: 2700,
            updatedAt: NOW,
          });
          tx.update(doc(adminDb, 'estadisticas', 'dashboard', 'shards', '0'), {
            deltaIngresosMonto: increment(900),
            deltaIngresosUnidades: increment(1),
            updatedAt: NOW,
          });
        })
      );

      await assertSucceeds(
        runTransaction(adminDb, async (tx) => {
          tx.set(doc(adminDb, 'salidas', 'sal-tx-admin-1'), {
            id: 'sal-tx-admin-1',
            ownerId: 'uid-admin',
            fechaSalida: '2026-12-17',
            sku: 'CEL-XIAOMI-01',
            marca: 'XIAOMI',
            plataformaVenta: 'TIENDA',
            tipoVenta: 'CONTADO',
            categoria: 'CELULARES',
            producto: 'REDMI NOTE 14 PRO',
            precioVenta: 1250,
            precioCompra: 900,
            cantidad: 1,
            imei1: '350000000000001',
            serie: 'SN-HIST-001',
            ingresoId: 'ing-hist-1',
            createdAt: NOW,
          });
          tx.update(doc(adminDb, 'ingresos', 'ing-hist-1'), {
            cantidadDisponible: 0,
            estadoUnidad: 'SALIDA',
            updatedAt: NOW,
          });
          tx.update(doc(adminDb, 'unidades_activas', 'IMEI_350000000000001'), {
            estado: 'SALIDA',
            salidaId: 'sal-tx-admin-1',
            updatedAt: NOW,
          });
          tx.update(doc(adminDb, 'skus', 'sku-hist-1'), {
            stockActual: 2,
            valorStockPeps: 1800,
            updatedAt: NOW,
          });
          tx.update(doc(adminDb, 'estadisticas', 'dashboard', 'shards', '0'), {
            deltaSalidasMonto: increment(900),
            deltaSalidasUnidades: increment(1),
            updatedAt: NOW,
          });
        })
      );
    });

    await runTest('11. Administrador realiza escrituras masivas (writeBatch: venta directa + abono atómico + despacho masivo) y valida integridad referencial', async () => {
      // Orphan abono (missing parent) fails even for Admin
      await assertFails(
        setDoc(doc(adminDb, 'ventasDirectasAbonos', 'abono-orphan'), {
          id: 'abono-orphan',
          ownerId: 'uid-admin',
          ventaId: 'vd-no-existe',
          fechaHora: NOW,
          monto: 100,
          metodoPago: 'YAPE',
          usuario: 'Admin',
          tipoMovimiento: 'ABONO',
          createdAt: NOW,
        })
      );

      const batch = writeBatch(adminDb);
      batch.set(doc(adminDb, 'ventasDirectas', 'vd-bulk-admin-1'), {
        id: 'vd-bulk-admin-1',
        ownerId: 'uid-admin',
        fechaPedido: '2026-12-17',
        modelo: 'REDMI NOTE 14 PRO',
        documento: 'BOLETA',
        estadoPago: 'PARCIAL',
        ventaEmpresa: 'CORPORACION M&P',
        precioVenta: 1200,
        montoPagado: 400,
        saldoPendiente: 800,
        createdAt: NOW,
      });
      batch.set(doc(adminDb, 'ventasDirectasAbonos', 'abono-bulk-admin-1'), {
        id: 'abono-bulk-admin-1',
        ownerId: 'uid-admin',
        ventaId: 'vd-bulk-admin-1',
        fechaHora: NOW,
        monto: 400,
        metodoPago: 'YAPE',
        usuario: 'Admin',
        tipoMovimiento: 'ADELANTO_INICIAL',
        createdAt: NOW,
      });
      batch.set(doc(adminDb, 'despachos_masivos', 'desp-lote-admin-1'), {
        id: 'desp-lote-admin-1',
        ownerId: 'uid-admin',
        codigoLote: 'LOTE-2026-001',
        fechaCreacion: NOW,
        usuario: 'Admin',
        totalGrupos: 1,
        totalUnidades: 1,
        totalVentaGeneral: 1250,
        grupos: [{ nombre: 'Grupo 1', cantidad: 1 }],
        createdAt: NOW,
      });
      await assertSucceeds(batch.commit());
    });

    await runTest('12. Administrador puede crear ilimitados Vendedores, activar/bloquear cuentas y editar configuración/catálogos', async () => {
      for (let i = 3; i <= 5; i++) {
        await assertSucceeds(
          setDoc(doc(adminDb, 'users', `uid-vendedor-${i}`), {
            uid: `uid-vendedor-${i}`,
            ownerId: `uid-vendedor-${i}`,
            username: `vendedor${i}`,
            nombre: `Vendedor ${i}`,
            email: `vendedor${i}@corpness.pe`,
            role: 'Vendedor',
            activo: true,
            createdBy: BOOTSTRAP_ADMIN_EMAIL,
            createdAt: NOW,
          })
        );
        await assertSucceeds(
          setDoc(doc(adminDb, 'auth_usernames', `vendedor${i}`), {
            username: `vendedor${i}`,
            loginEmail: `vendedor${i}@corpness.pe`,
            uid: `uid-vendedor-${i}`,
            updatedAt: NOW,
          })
        );
      }
      await assertSucceeds(updateDoc(doc(adminDb, 'users', 'uid-vendedor-3'), { activo: false }));
      await assertSucceeds(updateDoc(doc(adminDb, 'users', 'uid-vendedor-3'), { activo: true }));
      await assertSucceeds(updateDoc(doc(adminDb, 'configuracion', 'empresa'), { telefono: '01-999-8888' }));
      await assertSucceeds(
        setDoc(doc(adminDb, 'proveedores', 'prov-admin-1'), {
          id: 'prov-admin-1',
          ownerId: 'uid-admin',
          empresa: 'PROVEEDOR ADMIN SAC',
          createdAt: NOW,
        })
      );
      await assertSucceeds(
        setDoc(doc(adminDb, 'clientes', 'cli-admin-1'), {
          id: 'cli-admin-1',
          ownerId: 'uid-admin',
          nombre: 'CLIENTE ADMIN SAC',
          createdAt: NOW,
        })
      );
    });

    // --- 4. Validación final con UIDs reales de producción (@admi y @marco) ---
    await runTest('13. UIDs reales de producción (@admi = lrg9GFXmxxUWLnTwmGZCN59IoK43 y @marco = U6XIQjUZFYYgnRivhbDdBmEklRb2): @admi control total y @marco solo lectura en Dashboard e Inventario', async () => {
      const PROD_ADMIN_UID = 'lrg9GFXmxxUWLnTwmGZCN59IoK43';
      const PROD_VENDEDOR_UID = 'U6XIQjUZFYYgnRivhbDdBmEklRb2';

      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'users', PROD_ADMIN_UID), {
          uid: PROD_ADMIN_UID,
          ownerId: PROD_ADMIN_UID,
          username: 'admi',
          nombre: 'Sanny',
          email: BOOTSTRAP_ADMIN_EMAIL,
          role: 'Administrador',
          activo: true,
          createdAt: '2026-12-17T20:11:57.156Z',
          lastLoginAt: '17/12/2026, 3:11:57 p. m.',
        });
        await setDoc(doc(db, 'auth_usernames', 'admi'), {
          username: 'admi',
          loginEmail: BOOTSTRAP_ADMIN_EMAIL,
          uid: PROD_ADMIN_UID,
          updatedAt: '2026-12-17T20:11:57.156Z',
        });
        await setDoc(doc(db, 'users', PROD_VENDEDOR_UID), {
          uid: PROD_VENDEDOR_UID,
          ownerId: PROD_VENDEDOR_UID,
          username: 'marco',
          nombre: 'MARCO',
          email: 'jmrelectronics29@gmail.com',
          role: 'Vendedor',
          activo: true,
          createdBy: BOOTSTRAP_ADMIN_EMAIL,
          createdAt: '2026-12-17T20:14:25.022Z',
          lastLoginAt: '17/12/2026, 3:17:09 p. m.',
        });
        await setDoc(doc(db, 'auth_usernames', 'marco'), {
          username: 'marco',
          loginEmail: 'jmrelectronics29@gmail.com',
          uid: PROD_VENDEDOR_UID,
          updatedAt: '2026-12-17T20:14:25.022Z',
        });
      });

      // Resolve @admi and @marco without auth (exact-key login lookup)
      const anonLookupDb = testEnv.unauthenticatedContext().firestore();
      const admiLookup = await assertSucceeds(getDoc(doc(anonLookupDb, 'auth_usernames', 'admi')));
      assert.equal(admiLookup.data()?.uid, PROD_ADMIN_UID);
      assert.equal(admiLookup.data()?.loginEmail, BOOTSTRAP_ADMIN_EMAIL);

      const marcoLookup = await assertSucceeds(getDoc(doc(anonLookupDb, 'auth_usernames', 'marco')));
      assert.equal(marcoLookup.data()?.uid, PROD_VENDEDOR_UID);
      assert.equal(marcoLookup.data()?.loginEmail, 'jmrelectronics29@gmail.com');

      // Prod Admin with email_verified=false STILL recognized as Administrador via /users/{uid}
      const prodAdminUnverifiedDb = testEnv
        .authenticatedContext(PROD_ADMIN_UID, {
          email: BOOTSTRAP_ADMIN_EMAIL,
          email_verified: false,
          firebase: { sign_in_provider: 'password' },
        })
        .firestore();

      await assertSucceeds(getDocs(collection(prodAdminUnverifiedDb, 'users')));
      await assertSucceeds(getDocs(collection(prodAdminUnverifiedDb, 'ingresos')));
      await assertSucceeds(getDocs(collection(prodAdminUnverifiedDb, 'salidas')));
      await assertSucceeds(getDocs(collection(prodAdminUnverifiedDb, 'audit_logs')));
      await assertSucceeds(
        updateDoc(doc(prodAdminUnverifiedDb, 'users', PROD_ADMIN_UID), {
          lastLoginAt: '17/12/2026, 4:00:00 p. m.',
        })
      );

      // Prod Vendedor @marco: reads ONLY Dashboard & Inventario General; 0 writes & 0 restricted reads
      const prodMarcoDb = testEnv
        .authenticatedContext(PROD_VENDEDOR_UID, {
          email: 'jmrelectronics29@gmail.com',
          email_verified: false,
          firebase: { sign_in_provider: 'password' },
        })
        .firestore();

      await assertSucceeds(getDoc(doc(prodMarcoDb, 'skus', 'sku-hist-1')));
      await assertSucceeds(getDoc(doc(prodMarcoDb, 'estadisticas', 'dashboard')));
      await assertSucceeds(getDoc(doc(prodMarcoDb, 'users', PROD_VENDEDOR_UID)));
      // Denied reads
      await assertFails(getDocs(collection(prodMarcoDb, 'ingresos')));
      await assertFails(getDocs(collection(prodMarcoDb, 'salidas')));
      await assertFails(getDocs(collection(prodMarcoDb, 'ventasDirectas')));
      await assertFails(getDocs(collection(prodMarcoDb, 'clientes')));
      await assertFails(getDocs(collection(prodMarcoDb, 'proveedores')));
      await assertFails(getDocs(collection(prodMarcoDb, 'audit_logs')));
      await assertFails(getDoc(doc(prodMarcoDb, 'configuracion', 'empresa')));
      // Denied writes
      await assertFails(updateDoc(doc(prodMarcoDb, 'users', PROD_VENDEDOR_UID), { lastLoginAt: NOW }));
      await assertFails(updateDoc(doc(prodMarcoDb, 'users', PROD_VENDEDOR_UID), { role: 'Administrador' }));
      await assertFails(updateDoc(doc(prodMarcoDb, 'skus', 'sku-hist-1'), { precioVenta: 1 }));
      await assertFails(deleteDoc(doc(prodMarcoDb, 'skus', 'sku-hist-1')));
    });

    await runTest('14. Ejecución completa de executeEtapa2Migration (Fases 1-8) bajo DRAFT_firestore.rules desde cero con UID real de Admin', async () => {
      const PROD_ADMIN_UID = 'lrg9GFXmxxUWLnTwmGZCN59IoK43';

      // Clear estadisticas/dashboard & checkpoint to simulate clean pre-migration production state
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await deleteDoc(doc(db, 'estadisticas', 'dashboard'));
        await deleteDoc(doc(db, 'estadisticas', 'migracion_etapa2'));
      });

      const prodAdminDb = testEnv
        .authenticatedContext(PROD_ADMIN_UID, {
          email: BOOTSTRAP_ADMIN_EMAIL,
          email_verified: false,
          firebase: { sign_in_provider: 'password' },
        })
        .firestore();

      const adapter = createFirestoreEtapa2Adapter(prodAdminDb as any, {
        actorUid: PROD_ADMIN_UID,
        actorEmail: BOOTSTRAP_ADMIN_EMAIL,
      });

      const result = await assertSucceeds(
        executeEtapa2Migration(adapter, {
          actorName: 'Sanny (@admi)',
          allowFirestoreWrites: true,
          confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
          backupSha256Ref: ETAPA2_REFERENCE_BACKUP.sha256,
          backupFileNameRef: ETAPA2_REFERENCE_BACKUP.fileName,
          resumeFromCheckpoint: false,
        })
      );

      assert.equal(result.success, true);
      assert.equal(result.status, 'READY');
      const dashSnap = await assertSucceeds(getDoc(doc(prodAdminDb, 'estadisticas', 'dashboard')));
      assert.equal(dashSnap.exists(), true);
      assert.equal(dashSnap.data()?.migrationStatus, 'READY');
      assert.equal(dashSnap.data()?.transactionsEnabled, true);
      assert.equal(dashSnap.data()?.maintenanceWriteLock, false);
      assert.equal(dashSnap.data()?.backupSha256Ref, ETAPA2_REFERENCE_BACKUP.sha256);
    });

    console.log(`\n================ RESUMEN EMULADOR REAL FIRESTORE ================`);
    console.log(`Total: ${passed}/${passed + failed} pruebas aprobadas.`);
    assert.equal(failed, 0, `${failed} pruebas fallaron en el emulador real.`);
  } finally {
    await testEnv.cleanup();
  }
}

main().catch((err) => {
  console.error('❌ Error fatal en pruebas de emulador:', err);
  process.exit(1);
});
