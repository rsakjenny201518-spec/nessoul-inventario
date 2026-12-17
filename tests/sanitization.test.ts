import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, deleteApp } from 'firebase/app';
import { collection, doc, getCountFromServer, getDoc, getFirestore, terminate } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { DashboardBaseDoc, DevolucionItem, IngresoItem, SalidaItem, SKUItem } from '../src/types';
import {
  computePepsReconciliationFromDataset,
  FULL_BACKUP_COLLECTIONS,
  verifyBackupJsonIntegrity,
} from '../src/utils/inventoryReconciliation';
import {
  buildUnidadActivaLockDocsForUnit,
  buildUnitLockKeys,
  UNIDADES_ACTIVAS_COLLECTION,
  validateBulkBatchDuplicates,
  validateDualImeiLockStateForSale,
  validateMaintenanceWriteLockState,
} from '../src/utils/inventoryTransactions';
import {
  captureDatasetFingerprints,
  diffDatasetSnapshots,
  ETAPA2_REFERENCE_BACKUP,
} from '../src/utils/etapa2Migration';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  evaluateGoogleSignInRbacRule,
  RbacAuthPrincipal,
  RbacUserProfileDoc,
} from '../src/utils/rbacPolicy';

const BACKUP_ARTIFACT_PATH = path.resolve(
  process.cwd(),
  '.aistudio/artifacts/brain/3f6c1cd4-3a33-4515-9d52-20db9bdf7b3c/nessoul-backup-14col-2026-12-17T18-05-47.json'
);

interface CaseResult {
  id: string;
  name: string;
  passed: boolean;
  details: string;
}

async function runSanitizationTests() {
  const results: CaseResult[] = [];
  const runCase = async (id: string, name: string, fn: () => Promise<string> | string) => {
    try {
      const details = await fn();
      results.push({ id, name, passed: true, details });
      console.log(`[PASS] ${id} - ${name}: ${details}`);
    } catch (err: any) {
      results.push({ id, name, passed: false, details: err?.message || String(err) });
      console.error(`[FAIL] ${id} - ${name}:`, err);
    }
  };

  const rawJson = fs.readFileSync(BACKUP_ARTIFACT_PATH, 'utf8');
  const parsed = JSON.parse(rawJson);
  const skus: SKUItem[] = parsed.collections.skus;
  const ingresos: IngresoItem[] = parsed.collections.ingresos;
  const salidas: SalidaItem[] = parsed.collections.salidas;
  const devoluciones: DevolucionItem[] = parsed.collections.devoluciones;

  const bundle = computePepsReconciliationFromDataset({
    skus,
    ingresos,
    salidas,
    devoluciones,
  });

  // S1: Los 7 pares de series repetidas (detección exacta, preservación sin modificar historia, bloqueo seguro)
  await runCase(
    'S1',
    'Los 7 pares de series repetidas (sin alterar datos históricos y con bloqueo de conflicto)',
    () => {
      const conflicts = bundle.report.exceptions.duplicateSerieConflicts;
      assert.equal(conflicts.length, 7, `Esperados 7 pares duplicados, encontrados ${conflicts.length}`);

      const expectedKeys = [
        'serie_R000021_MYP001100NES',
        'serie_R000021_MYP001062NES',
        'serie_R000021_MYP001061NES',
        'serie_R000215_MYP00140NES',
        'serie_R000069_GT0214HP0117559',
        'serie_R000681_202FDWB007001',
        'serie_R000010_2692213979320',
      ];

      const actualKeys = new Set(conflicts.map((c) => c.lockKey));
      for (const ek of expectedKeys) {
        assert.ok(actualKeys.has(ek), `Falta el par duplicado esperado ${ek}`);
        const lockDoc = bundle.activeLockDocs.find((l) => l.id === ek);
        assert.ok(lockDoc, `Debe existir el lockDoc de conflicto para ${ek}`);
        assert.equal(lockDoc.isDuplicateSerieConflict, true);
        assert.equal(lockDoc.conflictIngresoIds?.length, 2);

        // Attempting to sell an unresolved duplicate-serie conflict must be rejected with clear diagnostic!
        const saleCheck = validateDualImeiLockStateForSale({
          lotIngresoId: lockDoc.ingresoId,
          lockSnapshots: [{ key: lockDoc.id, exists: true, data: lockDoc }],
          requireActiveLockWhenInitialized: true,
        });
        assert.equal(saleCheck.ok, false);
        assert.ok(saleCheck.error?.includes('CONFLICTO_SERIE_DUPLICADA'));
      }

      // Confirm PEPS valuation and physical unit count remain 100% unaltered (0 historical records deleted)
      assert.equal(bundle.report.kpis.totalUnidadesDisponibles, 654);
      assert.equal(bundle.report.kpis.valorInventarioPeps, 148705.88);
      assert.equal(bundle.report.kpis.unidadesSinCostoCount, 7);

      return `7 pares detectados con conflictIngresoIds preservados y venta bloqueada hasta revisión Admin (PEPS=S/ 148,705.88 intacto)`;
    }
  );

  // S2: Las 116 unidades tipoControl === 'NINGUNO' (ahora protegidas por SERIE independientemente de tipoControl)
  await runCase(
    'S2',
    'Las 116 unidades tipoControl NINGUNO protegidas por bloqueo SERIE (conciliación exacta = 654)',
    () => {
      assert.equal(bundle.report.kpis.ningunoUnitsWithSerieLockCount, 116);
      assert.equal(bundle.report.kpis.activeImeiPhysicalUnitsCount, 31);
      assert.equal(bundle.report.kpis.activeImeiLockDocsCount, 54);
      assert.equal(bundle.report.kpis.activeSerieLockDocsCount, 611); // 496 prev + 115 NINGUNO (114 unique + 1 dup pair)
      assert.equal(bundle.activeLockDocs.length, 665); // 54 IMEI + 611 SERIE

      // Spot-check a real NINGUNO unit (R000010) generates a SERIE lock key even with tipoControl='NINGUNO'
      const keysNinguno = buildUnitLockKeys({
        sku: 'R000010',
        serie: '26922/14451000',
        tipoControl: 'NINGUNO',
      });
      assert.equal(keysNinguno.length, 1);
      assert.equal(keysNinguno[0].tipo, 'SERIE');
      assert.equal(keysNinguno[0].key, 'serie_R000010_2692214451000');

      // Exact partition of all 654 physical units:
      // 31 IMEI + 604 unique SERIE + 14 duplicate SERIE (7 pairs) + 2 synth-dev + 3 without valid id = 654
      const uniqueSerieLocks = bundle.activeLockDocs.filter(
        (l) => l.tipo === 'SERIE' && !l.isDuplicateSerieConflict
      ).length;
      const conflictSerieUnits = bundle.report.exceptions.duplicateSerieConflicts.reduce(
        (acc, c) => acc + c.count,
        0
      );
      const synthUnits = bundle.report.exceptions.syntheticDevolucionUnits.length;
      const unitsWithoutValidId = bundle.availableUnits.filter((u) => {
        if (u.ingresoId.startsWith('synth-dev-')) return false;
        return (
          buildUnitLockKeys({
            sku: u.sku,
            serie: u.serie,
            imei1: u.imei1,
            imei2: u.imei2,
            tipoControl: u.tipoControl,
          }).length === 0
        );
      }).length;

      assert.equal(uniqueSerieLocks, 604);
      assert.equal(conflictSerieUnits, 14);
      assert.equal(synthUnits, 2);
      assert.equal(unitsWithoutValidId, 3);
      assert.equal(31 + uniqueSerieLocks + conflictSerieUnits + synthUnits + unitsWithoutValidId, 654);

      return `116 NINGUNO cubiertas -> 665 locks totales (54 IMEI + 611 SERIE); suma exacta: 31 + 604 + 14 + 2 + 3 = 654`;
    }
  );

  // S3: Los dos registros synth-dev-* (identificados aparte, sin ingresos ficticios ni alterar devoluciones)
  await runCase(
    'S3',
    'Los dos registros synth-dev analizados aparte (0 ingresos ficticios creados)',
    () => {
      const synthList = bundle.report.exceptions.syntheticDevolucionUnits;
      assert.equal(synthList.length, 2);
      assert.equal(bundle.report.kpis.syntheticDevolucionUnitsCount, 2);

      const dev1 = synthList.find((x) => x.devolucionId === 'dev-1790194444499');
      const dev2 = synthList.find((x) => x.devolucionId === 'dev-1790194825095');
      assert.ok(dev1 && dev1.sku === 'R000008' && dev1.serie === 'TF-G06T12407002429' && dev1.precioCompra === 36.45);
      assert.ok(dev2 && dev2.sku === 'R000040' && dev2.serie === '0CXH14MKC00059' && dev2.precioCompra === 761.86);

      // Confirm NO fictitious ingreso or lock was invented for either synth-dev
      assert.equal(ingresos.some((i) => i.id === 'ing-dev-1790194444499'), false);
      assert.equal(ingresos.some((i) => i.id === 'ing-dev-1790194825095'), false);
      assert.equal(
        bundle.activeLockDocs.some((l) => l.ingresoId.startsWith('synth-dev-')),
        false
      );

      return `2 synth-dev detectados (R000008 S/ 36.45 y R000040 S/ 761.86), 0 ingresos ficticios y 0 locks inventados`;
    }
  );

  // S4: Doble venta por IMEI1 e IMEI2
  await runCase(
    'S4',
    'Bloqueo de doble venta concurrente por IMEI1 e IMEI2 (1 sola unidad física)',
    () => {
      const locks = buildUnidadActivaLockDocsForUnit({
        ingresoId: 'ing-phone-dual-1',
        unidadId: 'unit-ing-phone-dual-1',
        sku: 'R000509',
        imei1: '351823704527746',
        imei2: '352943294527747',
        tipoControl: 'IMEI_SERIE',
        estado: 'DISPONIBLE',
        updatedAt: '2026-12-17T00:00:00Z',
        updatedBy: 'TEST',
      });
      assert.equal(locks.length, 2);
      assert.equal(locks[0].unidadId, locks[1].unidadId);
      assert.deepEqual(locks[0].peerLockKeys, [locks[1].id]);
      assert.deepEqual(locks[1].peerLockKeys, [locks[0].id]);

      // Seller 1 succeeds when both locks are DISPONIBLE
      const seller1 = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-phone-dual-1',
        lockSnapshots: locks.map((l) => ({ key: l.id, exists: true, data: l })),
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(seller1.ok, true);

      // Atomic sale marks both IMEI1 & IMEI2 as SALIDA -> Seller 2 using IMEI2 is blocked!
      const soldLocks = locks.map((l) => ({ ...l, estado: 'SALIDA' as const, salidaId: 'sal-seller-1' }));
      const seller2ByImei2 = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-phone-dual-1',
        lockSnapshots: [{ key: soldLocks[1].id, exists: true, data: soldLocks[1] }],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(seller2ByImei2.ok, false);
      assert.ok(seller2ByImei2.error?.includes('BLOQUEO DE SERIE/IMEI'));

      // Asymmetric check (IMEI1=SALIDA, IMEI2=DISPONIBLE) also rejected!
      const asym = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-phone-dual-1',
        lockSnapshots: [
          { key: soldLocks[0].id, exists: true, data: soldLocks[0] },
          { key: locks[1].id, exists: true, data: locks[1] },
        ],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(asym.ok, false);

      return `IMEI1 y IMEI2 vinculados a 1 unidad física; doble venta por IMEI2 y estado asimétrico rechazados`;
    }
  );

  // S5: Doble venta por SERIE (incluyendo unidad tipoControl='NINGUNO')
  await runCase(
    'S5',
    'Bloqueo de doble venta concurrente por SERIE (incluyendo tipoControl NINGUNO)',
    () => {
      const locks = buildUnidadActivaLockDocsForUnit({
        ingresoId: 'ing-ninguno-001',
        unidadId: 'unit-ing-ninguno-001',
        sku: 'R000010',
        serie: '26922/14451000',
        tipoControl: 'NINGUNO',
        estado: 'DISPONIBLE',
        updatedAt: '2026-12-17T00:00:00Z',
        updatedBy: 'TEST',
      });
      assert.equal(locks.length, 1);
      assert.equal(locks[0].tipo, 'SERIE');

      const seller1 = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-ninguno-001',
        lockSnapshots: [{ key: locks[0].id, exists: true, data: locks[0] }],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(seller1.ok, true);

      const soldLock = { ...locks[0], estado: 'SALIDA' as const, salidaId: 'sal-serie-A' };
      const seller2 = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-ninguno-001',
        lockSnapshots: [{ key: soldLock.id, exists: true, data: soldLock }],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(seller2.ok, false);
      assert.ok(seller2.error?.includes('BLOQUEO DE SERIE/IMEI'));

      // Wrong lot trying to claim someone else's active SERIE lock is also rejected
      const wrongLot = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-otro-lote',
        lockSnapshots: [{ key: locks[0].id, exists: true, data: locks[0] }],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(wrongLot.ok, false);

      return `Doble venta por SERIE (incluso en NINGUNO) y cruce entre lotes distintos bloqueados`;
    }
  );

  // S6: Operaciones masivas (ingresos masivos y salidas masivas — validación duplicados + atomicidad)
  await runCase(
    'S6',
    'Operaciones masivas: prevención de duplicados IMEI/Serie (incl. NINGUNO) y bloqueo en mantenimiento',
    () => {
      // 1. Clean bulk batch passes
      const cleanBulk = validateBulkBatchDuplicates([
        { sku: 'R000010', serie: '26922/14451000', tipoControl: 'NINGUNO', ingresoId: 'ing-1' },
        { sku: 'R000010', serie: '26922/14450404', tipoControl: 'NINGUNO', ingresoId: 'ing-2' },
        { sku: 'R000509', imei1: '351823704527746', imei2: '352943294527747', tipoControl: 'IMEI_SERIE', ingresoId: 'ing-3' },
      ]);
      assert.equal(cleanBulk.ok, true);

      // 2. Duplicate SERIE in a NINGUNO bulk intake (same pattern as Dec 16 duplicate batch!) is caught
      const dupSerieBulk = validateBulkBatchDuplicates([
        { sku: 'R000010', serie: '26922-13979320', tipoControl: 'NINGUNO' },
        { sku: 'R000010', serie: '26922/13979320', tipoControl: 'NINGUNO' },
      ]);
      assert.equal(dupSerieBulk.ok, false);
      assert.equal(dupSerieBulk.duplicateLockKeys.length, 1);
      assert.equal(dupSerieBulk.duplicateLockKeys[0].tipo, 'SERIE');

      // 3. Cross-slot IMEI2 collision inside a bulk dispatch is caught
      const dupImeiBulk = validateBulkBatchDuplicates([
        { sku: 'R000509', imei1: '351823704527746', imei2: '352943294527747', ingresoId: 'ing-dual-1' },
        { sku: 'R000509', imei1: '352943294527747', ingresoId: 'ing-dual-2' },
      ]);
      assert.equal(dupImeiBulk.ok, false);
      assert.equal(dupImeiBulk.duplicateLockKeys.length, 1);
      assert.equal(dupImeiBulk.duplicateLockKeys[0].tipo, 'IMEI');

      // 4. Duplicate ingresoId in bulk dispatch is caught
      const dupIngresoBulk = validateBulkBatchDuplicates([
        { sku: 'R000024', ingresoId: 'ing-same-unit' },
        { sku: 'R000024', ingresoId: 'ing-same-unit' },
      ]);
      assert.equal(dupIngresoBulk.ok, false);
      assert.equal(dupIngresoBulk.duplicateIngresoIds.length, 1);

      return `Duplicados intra-lote de SERIE (incl. NINGUNO), IMEI1/IMEI2 cruzado e ingresoId detectados antes de escribir`;
    }
  );

  // S7: Pestañas antiguas y sesiones offline
  await runCase(
    'S7',
    'Pestañas antiguas y sesiones offline: bloqueo server-side en reglas + detección delta T0/T1',
    () => {
      const vendedorAuth: RbacAuthPrincipal = {
        uid: 'uid-vendedor-1',
        email: 'vendedor1@corpness.pe',
        emailVerified: true,
        provider: 'password',
      };
      const vendedorProfile: RbacUserProfileDoc = {
        uid: 'uid-vendedor-1',
        email: 'vendedor1@corpness.pe',
        nombre: 'Vendedor 1',
        role: 'Vendedor',
        activo: true,
      };
      const lockedDashboard: Partial<DashboardBaseDoc> = {
        migrationStatus: 'MIGRATING',
        maintenanceWriteLock: true,
      };

      // Stale tab / offline reconnecting legacy batch.commit() rejected by planned server-side rules
      for (const col of ['ingresos', 'salidas', 'skus', 'devoluciones'] as const) {
        const res = evaluateGoogleSignInRbacRule({
          auth: vendedorAuth,
          userProfile: vendedorProfile,
          dashboardBase: lockedDashboard,
          collection: col,
          docId: 'legacy-offline-doc',
          operation: 'create',
          isLegacyBatchWrite: true,
        });
        assert.equal(res.allowed, false, `Legacy batch on ${col} must be denied during maintenanceWriteLock`);
        assert.ok(res.reason.includes('DENY_MAINTENANCE_WRITE_LOCK_SERVER'));
      }

      // Safety net: if any offline write slipped through before rules deployment, T0/T1 delta catches add + modify + delete
      const t0 = captureDatasetFingerprints({
        skus: skus.slice(0, 10),
        ingresos: ingresos.slice(0, 10),
        salidas: salidas.slice(0, 10),
        devoluciones: devoluciones.slice(0, 5),
      });
      const t1Ingresos = ingresos.slice(0, 9); // 1 deleted!
      t1Ingresos[0] = { ...t1Ingresos[0], precioCompra: Number(t1Ingresos[0].precioCompra) + 15 }; // 1 modified!
      const t1Salidas = [
        ...salidas.slice(0, 10),
        { ...salidas[0], id: 'sal-offline-stale-tab' }, // 1 added!
      ];
      const t1 = captureDatasetFingerprints({
        skus: skus.slice(0, 10),
        ingresos: t1Ingresos,
        salidas: t1Salidas,
        devoluciones: devoluciones.slice(0, 5),
      });
      const delta = diffDatasetSnapshots(t0, t1);
      assert.equal(delta.hasChanges, true);
      assert.equal(delta.collections.ingresos.deletedIds.length, 1);
      assert.equal(delta.collections.ingresos.modifiedIds.length, 1);
      assert.equal(delta.collections.salidas.addedIds.length, 1);

      return `Reglas server-side bloquean batch.commit de pestañas antiguas/offline en 4 colecciones core + red delta T0/T1 detecta (+1, ~1, -1)`;
    }
  );

  // S8: Bloqueo de escrituras durante mantenimiento (auditoría estática de TODAS las 22 funciones de inventario + validador runtime)
  await runCase(
    'S8',
    'Bloqueo maintenanceWriteLock en TODAS las funciones de escritura (individual, masiva, setDoc/updateDoc/deleteDoc/writeBatch)',
    () => {
      // 1. Runtime transaction validator checks
      assert.equal(validateMaintenanceWriteLockState({ maintenanceWriteLock: true, migrationStatus: 'VERIFYING' }).allowed, false);
      assert.equal(validateMaintenanceWriteLockState({ maintenanceWriteLock: false, migrationStatus: 'MIGRATING' }).allowed, false);
      assert.equal(validateMaintenanceWriteLockState({ maintenanceWriteLock: false, migrationStatus: 'READY' }).allowed, true);

      // 2. Static source verification: EVERY single function in InventoryContext.tsx that writes skus, ingresos, salidas, or devoluciones MUST call assertNotInMaintenanceLock()
      const ctxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/InventoryContext.tsx'), 'utf8');
      const lines = ctxSrc.split('\n');
      const requiredGuardedFns = [
        'addSku',
        'updateSku',
        'updateSkuPrices',
        'deleteSkuDefinitive',
        'addIngreso',
        'updateIngreso',
        'deleteIngreso',
        'addBulkIngresos',
        'addSalida',
        'updateSalida',
        'deleteSalida',
        'restablecerIngresoADisponible',
        'reconciliarEstadosSalidas',
        'addBulkSalidas',
        'addDevolucion',
        'updateDevolucion',
        'updateDevolucionEstado',
        'updateDevolucionCondicion',
        'deleteDevolucion',
        'ingresarDevolucionAStock',
        'updateMarca',
        'updateCategoria',
      ];

      const missingGuards: string[] = [];
      for (const fnName of requiredGuardedFns) {
        const startIdx = lines.findIndex((l) =>
          new RegExp(`^  const ${fnName}\\s*=\\s*(?:useCallback\\(\\s*)?(?:async\\s*)?\\(`).test(l)
        );
        assert.ok(startIdx >= 0, `No se encontró la función ${fnName} en InventoryContext.tsx`);
        const snippet = lines.slice(startIdx, startIdx + 12).join('\n');
        if (!snippet.includes('assertNotInMaintenanceLock()')) {
          missingGuards.push(fnName);
        }
      }
      assert.deepEqual(
        missingGuards,
        [],
        `Funciones de inventario sin assertNotInMaintenanceLock(): ${missingGuards.join(', ')}`
      );

      // 3. Verify EVERY runTransaction in inventoryTransactions.ts validates maintenanceWriteLock
      const txSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/inventoryTransactions.ts'), 'utf8');
      const runTxCount = (txSrc.match(/runTransaction\(db,/g) || []).length;
      const lockCheckCount = (txSrc.match(/validateMaintenanceWriteLockState\(/g) || []).length;
      assert.ok(runTxCount >= 12, `Esperadas >= 12 runTransaction atómicas, encontradas ${runTxCount}`);
      assert.ok(
        lockCheckCount >= runTxCount,
        `Cada runTransaction (${runTxCount}) debe ejecutar validateMaintenanceWriteLockState (${lockCheckCount})`
      );

      return `${requiredGuardedFns.length}/22 funciones de inventario con assertNotInMaintenanceLock() y ${runTxCount}/${runTxCount} transacciones atómicas verificando maintenanceWriteLock`;
    }
  );

  // S9: Permisos de Administrador y Vendedor (Email/Password exclusivo + inventario compartido)
  await runCase(
    'S9',
    'Permisos Email/Password exclusivos de Administrador y Vendedor sobre inventario compartido',
    () => {
      const adminAuth: RbacAuthPrincipal = {
        uid: 'uid-admin-bootstrap',
        email: BOOTSTRAP_ADMIN_EMAIL,
        emailVerified: true,
        provider: 'password',
      };
      const googleOAuthRejected: RbacAuthPrincipal = {
        uid: 'uid-admin-bootstrap',
        email: BOOTSTRAP_ADMIN_EMAIL,
        emailVerified: true,
        provider: 'google.com',
      };
      const vendedorA: RbacAuthPrincipal = {
        uid: 'uid-vendedor-A',
        email: 'carlos.ventas@corpness.pe',
        emailVerified: false,
        provider: 'password',
      };
      const vendedorAProfile: RbacUserProfileDoc = {
        uid: 'uid-vendedor-A',
        email: 'carlos.ventas@corpness.pe',
        nombre: 'Carlos Ventas',
        role: 'Vendedor',
        activo: true,
      };
      const inactiveUser: RbacAuthPrincipal = {
        uid: 'uid-ex-empleado',
        email: 'ex@corpness.pe',
        emailVerified: true,
        provider: 'password',
      };
      const inactiveProfile: RbacUserProfileDoc = {
        uid: 'uid-ex-empleado',
        email: 'ex@corpness.pe',
        nombre: 'Ex Empleado',
        role: 'Vendedor',
        activo: false,
      };
      const readyDashboard: Partial<DashboardBaseDoc> = {
        migrationStatus: 'READY',
        maintenanceWriteLock: false,
      };

      // 0. Google OAuth provider explicitly rejected
      assert.equal(
        evaluateGoogleSignInRbacRule({
          auth: googleOAuthRejected,
          userProfile: null,
          dashboardBase: readyDashboard,
          collection: 'skus',
          docId: 'sku-1',
          operation: 'read',
        }).allowed,
        false
      );

      // 1. Unauthenticated & inactive users denied everywhere
      assert.equal(
        evaluateGoogleSignInRbacRule({
          auth: null,
          userProfile: null,
          dashboardBase: readyDashboard,
          collection: 'skus',
          docId: 'sku-1',
          operation: 'read',
        }).allowed,
        false
      );
      assert.equal(
        evaluateGoogleSignInRbacRule({
          auth: inactiveUser,
          userProfile: inactiveProfile,
          dashboardBase: readyDashboard,
          collection: 'skus',
          docId: 'sku-1',
          operation: 'read',
        }).allowed,
        false
      );

      // 2. Shared inventory: Vendedor reads ONLY Dashboard General & Inventario General collections
      for (const col of ['skus', 'marcas', 'categorias', 'estadisticas'] as const) {
        const res = evaluateGoogleSignInRbacRule({
          auth: vendedorA,
          userProfile: vendedorAProfile,
          dashboardBase: readyDashboard,
          collection: col,
          docId: col === 'estadisticas' ? 'dashboard' : 'any-doc-owned-by-admin',
          operation: 'read',
        });
        assert.equal(res.allowed, true, `Vendedor debe poder leer ${col}`);
      }

      // 3. Vendedor DENIED reading restricted modules (ingresos, salidas, devoluciones, ventasDirectas, proveedores, clientes, configuracion, audit_logs, unidades_activas)
      for (const col of ['ingresos', 'salidas', 'devoluciones', 'ventasDirectas', 'proveedores', 'clientes', 'configuracion', 'audit_logs', 'unidades_activas'] as const) {
        assert.equal(
          evaluateGoogleSignInRbacRule({
            auth: vendedorA,
            userProfile: vendedorAProfile,
            dashboardBase: readyDashboard,
            collection: col,
            docId: 'any-doc',
            operation: 'read',
          }).allowed,
          false,
          `Vendedor debe ser DENEGADO al leer ${col}`
        );
      }

      // 4. Vendedor DENIED ALL writes everywhere (skus, stats, checkpoint, config, locks, users, deletes)
      for (const col of ['skus', 'marcas', 'categorias', 'ingresos', 'salidas', 'estadisticas', 'unidades_activas', 'configuracion', 'users'] as const) {
        assert.equal(
          evaluateGoogleSignInRbacRule({
            auth: vendedorA,
            userProfile: vendedorAProfile,
            dashboardBase: readyDashboard,
            collection: col,
            docId: col === 'users' ? vendedorA.uid : 'doc-1',
            operation: 'update',
            changedKeys: ['role'],
          }).allowed,
          false,
          `Vendedor debe ser DENEGADO al escribir en ${col}`
        );
      }

      // 5. Admin ALLOWED full control, except audit_logs remains strictly immutable (append-only)
      assert.equal(
        evaluateGoogleSignInRbacRule({
          auth: adminAuth,
          userProfile: null,
          dashboardBase: { migrationStatus: 'MIGRATING', maintenanceWriteLock: true },
          collection: 'estadisticas',
          docId: 'dashboard',
          operation: 'update',
        }).allowed,
        true
      );
      assert.equal(
        evaluateGoogleSignInRbacRule({
          auth: adminAuth,
          userProfile: null,
          dashboardBase: readyDashboard,
          collection: 'configuracion',
          docId: 'empresa',
          operation: 'update',
        }).allowed,
        true
      );
      assert.equal(
        evaluateGoogleSignInRbacRule({
          auth: adminAuth,
          userProfile: null,
          dashboardBase: readyDashboard,
          collection: 'audit_logs',
          docId: 'log-1',
          operation: 'delete',
        }).allowed,
        false
      );

      return `Matriz RBAC verificada: Vendedor estrictamente solo lectura en Dashboard e Inventario (0 escrituras y 0 accesos restringidos), Admin control total, audit_logs inmutable`;
    }
  );

  // S10: Verificación de restricciones obligatorias (0 escrituras Firebase, reglas/login/respaldo intactos)
  await runCase(
    'S10',
    'Verificación estricta: 0 escrituras de migración en Firebase, firestore.rules de producción sin publicar y respaldo intacto',
    async () => {
      const backupCheck = await verifyBackupJsonIntegrity(rawJson, ETAPA2_REFERENCE_BACKUP.fileName);
      assert.equal(backupCheck.valid, true);
      assert.equal(backupCheck.computedSha256, ETAPA2_REFERENCE_BACKUP.sha256);

      const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
      assert.ok(rulesContent.includes('allow read, write: if true;'), 'firestore.rules de producción no debe haberse publicado aún');

      const app = initializeApp(firebaseConfig, `sanitization-ro-verify-${Date.now()}`);
      const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
      try {
        const [dashSnap, cpSnap, locksSnap, ...colSnaps] = await Promise.all([
          getDoc(doc(db, 'estadisticas', 'dashboard')),
          getDoc(doc(db, 'estadisticas', 'migracion_etapa2')),
          getCountFromServer(collection(db, UNIDADES_ACTIVAS_COLLECTION)),
          ...FULL_BACKUP_COLLECTIONS.map((c) => getCountFromServer(collection(db, c))),
        ]);
        assert.equal(dashSnap.exists(), false);
        assert.equal(cpSnap.exists(), false);
        assert.equal(locksSnap.data().count, 0);
        const countsByCol: Record<string, number> = {};
        FULL_BACKUP_COLLECTIONS.forEach((c, idx) => {
          countsByCol[c] = colSnaps[idx].data().count;
        });
        const coreTotal =
          countsByCol.skus +
          countsByCol.ingresos +
          countsByCol.salidas +
          countsByCol.devoluciones +
          countsByCol.ventasDirectas +
          countsByCol.ventasDirectasAbonos +
          countsByCol.despachos_masivos +
          countsByCol.proveedores +
          countsByCol.marcas +
          countsByCol.categorias +
          countsByCol.clientes +
          countsByCol.configuracion +
          countsByCol.audit_logs;
        assert.equal(coreTotal, 7834, 'Las 13 colecciones operativas deben permanecer 100% intactas (7,834 docs)');
        assert.ok(countsByCol.backups_reconciliacion >= 342);
        const totalLive = coreTotal + countsByCol.backups_reconciliacion;
        return `0 escrituras de migración (0 locks, 13 col. operativas=7,834 intactas, total=${totalLive}), firestore.rules producción intacto, SHA-256 respaldo válido`;
      } finally {
        await terminate(db);
        await deleteApp(app);
      }
    }
  );

  console.log('\n================ RESUMEN PRUEBAS SANEAMIENTO Y PREPARACIÓN ================');
  const passed = results.filter((r) => r.passed).length;
  console.log(`Total: ${passed}/${results.length} pruebas aprobadas.`);
  if (passed !== results.length) {
    process.exitCode = 1;
  }
}

runSanitizationTests().catch((err) => {
  console.error('Error fatal en pruebas de saneamiento:', err);
  process.exit(1);
});
