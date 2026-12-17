import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getFirestore,
  terminate,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  DashboardBaseDoc,
  DashboardShardDoc,
  DevolucionItem,
  Etapa2CheckpointDoc,
  IngresoItem,
  SalidaItem,
  SKUItem,
  UnidadActivaLockDoc,
} from '../src/types';
import {
  computeLiveSkuInventorySummary,
  DASHBOARD_SHARD_COUNT,
  roundMoney,
} from '../src/utils/distributedCounters';
import {
  computePepsReconciliationFromDataset,
  FULL_BACKUP_COLLECTIONS,
  verifyBackupJsonIntegrity,
} from '../src/utils/inventoryReconciliation';
import {
  buildUnidadActivaLockDocsForUnit,
  buildUnitLockKeys,
  UNIDADES_ACTIVAS_COLLECTION,
  validateDualImeiLockStateForSale,
  validateMaintenanceWriteLockState,
} from '../src/utils/inventoryTransactions';
import {
  buildEtapa2DryRunPlanFromDataset,
  captureDatasetFingerprints,
  diffDatasetSnapshots,
  ETAPA2_BATCH_SIZE,
  ETAPA2_CONFIRMATION_TOKEN,
  ETAPA2_REFERENCE_BACKUP,
  Etapa2BatchOp,
  Etapa2CoreDataset,
  Etapa2StorageAdapter,
  executeEtapa2Migration,
  executePostReadyForwardRecovery,
  executePreReadyRollback,
} from '../src/utils/etapa2Migration';

const BACKUP_ARTIFACT_PATH = path.resolve(
  process.cwd(),
  '.aistudio/artifacts/brain/3f6c1cd4-3a33-4515-9d52-20db9bdf7b3c/nessoul-backup-14col-2026-12-17T18-05-47.json'
);

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  details: string;
}

const cloneDeep = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/**
 * In-memory Firestore-compatible adapter for deterministic Etapa 2 integration testing.
 * Strictly isolated in RAM — performs ZERO network calls and ZERO writes to Firebase.
 */
class InMemoryEtapa2Store {
  skus: Map<string, SKUItem> = new Map();
  ingresos: Map<string, IngresoItem> = new Map();
  salidas: Map<string, SalidaItem> = new Map();
  devoluciones: Map<string, DevolucionItem> = new Map();
  baseDoc: DashboardBaseDoc | null = null;
  checkpoint: Etapa2CheckpointDoc | null = null;
  shards: Map<string, DashboardShardDoc & { id: string }> = new Map();
  locks: Map<string, UnidadActivaLockDoc> = new Map();
  auditLogs: Array<{ actor: string; accion: string; registroAfectado: string; detalles: string }> = [];
  batchSizes: number[] = [];
  historicalWriteAttempts = 0;
  failAtBatchNumber: number | null = null;
  private batchCounter = 0;

  constructor(dataset: Etapa2CoreDataset) {
    cloneDeep(dataset.skus).forEach((s) => this.skus.set(s.id, s));
    cloneDeep(dataset.ingresos).forEach((i) => this.ingresos.set(i.id, i));
    cloneDeep(dataset.salidas).forEach((s) => this.salidas.set(s.id, s));
    cloneDeep(dataset.devoluciones).forEach((d) => this.devoluciones.set(d.id, d));
  }

  asAdapter(): Etapa2StorageAdapter {
    return {
      readCoreDataset: async () => ({
        skus: cloneDeep(Array.from(this.skus.values())),
        ingresos: cloneDeep(Array.from(this.ingresos.values())),
        salidas: cloneDeep(Array.from(this.salidas.values())),
        devoluciones: cloneDeep(Array.from(this.devoluciones.values())),
      }),
      getBaseDoc: async () => (this.baseDoc ? cloneDeep(this.baseDoc) : null),
      getShards: async () => cloneDeep(Array.from(this.shards.values())),
      getCheckpoint: async () => (this.checkpoint ? cloneDeep(this.checkpoint) : null),
      listActiveLocks: async () => cloneDeep(Array.from(this.locks.values())),
      commitBatch: async (ops: Etapa2BatchOp[]) => {
        this.batchCounter++;
        if (this.failAtBatchNumber !== null && this.batchCounter === this.failAtBatchNumber) {
          this.failAtBatchNumber = null;
          throw new Error(`SIMULATED_CRASH_AT_BATCH_${this.batchCounter}`);
        }
        assert.ok(
          ops.length <= ETAPA2_BATCH_SIZE,
          `Batch size ${ops.length} exceeded max ${ETAPA2_BATCH_SIZE}`
        );
        this.batchSizes.push(ops.length);

        for (const op of ops) {
          if (
            op.collectionPath === 'ingresos' ||
            op.collectionPath === 'salidas' ||
            op.collectionPath === 'devoluciones'
          ) {
            this.historicalWriteAttempts++;
            throw new Error(`FORBIDDEN_HISTORICAL_WRITE: ${op.collectionPath}/${op.docId}`);
          }

          if (op.collectionPath === 'estadisticas' && op.docId === 'dashboard') {
            if (op.type === 'delete') {
              this.baseDoc = null;
            } else {
              this.baseDoc =
                op.merge !== false && this.baseDoc
                  ? ({ ...this.baseDoc, ...cloneDeep(op.data) } as DashboardBaseDoc)
                  : (cloneDeep(op.data) as DashboardBaseDoc);
            }
          } else if (op.collectionPath === 'estadisticas' && op.docId === 'migracion_etapa2') {
            if (op.type === 'delete') {
              this.checkpoint = null;
            } else {
              this.checkpoint =
                op.merge !== false && this.checkpoint
                  ? ({ ...this.checkpoint, ...cloneDeep(op.data) } as Etapa2CheckpointDoc)
                  : (cloneDeep(op.data) as Etapa2CheckpointDoc);
            }
          } else if (op.collectionPath === 'estadisticas/dashboard/shards') {
            if (op.type === 'delete') {
              this.shards.delete(op.docId);
            } else {
              const prev = this.shards.get(op.docId);
              const merged =
                op.merge !== false && prev
                  ? { ...prev, ...cloneDeep(op.data), id: op.docId }
                  : { ...(cloneDeep(op.data) as DashboardShardDoc), id: op.docId };
              this.shards.set(op.docId, merged);
            }
          } else if (op.collectionPath === UNIDADES_ACTIVAS_COLLECTION) {
            if (op.type === 'delete') {
              this.locks.delete(op.docId);
            } else {
              const prev = this.locks.get(op.docId);
              const merged =
                op.merge !== false && prev
                  ? ({ ...prev, ...cloneDeep(op.data) } as UnidadActivaLockDoc)
                  : (cloneDeep(op.data) as UnidadActivaLockDoc);
              this.locks.set(op.docId, merged);
            }
          } else if (op.collectionPath === 'skus') {
            const existing = this.skus.get(op.docId);
            if (!existing) continue;
            if (op.type === 'clearSkuDenorm') {
              const cleaned: any = { ...existing };
              delete cleaned.stockActual;
              delete cleaned.valorStockPeps;
              delete cleaned.unidadesSinCosto;
              delete cleaned.stockReconciledAt;
              this.skus.set(op.docId, cleaned);
            } else if (op.type === 'set') {
              this.skus.set(op.docId, { ...existing, ...cloneDeep(op.data) });
            }
          }
        }
      },
      writeAuditMilestone: async (entry) => {
        this.auditLogs.push(entry);
      },
    };
  }
}

async function runTests() {
  const results: TestResult[] = [];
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

  let realBackupDataset: Etapa2CoreDataset | null = null;

  // T1: Original 14-collection backup SHA-256 integrity
  await runCase('T1', 'Integridad SHA-256 del respaldo original (14 colecciones)', async () => {
    const resolvedPath = path.resolve(BACKUP_ARTIFACT_PATH);
    assert.ok(fs.existsSync(resolvedPath), `No existe el respaldo en ${resolvedPath}`);
    const rawJson = fs.readFileSync(resolvedPath, 'utf8');
    const verification = await verifyBackupJsonIntegrity(rawJson, ETAPA2_REFERENCE_BACKUP.fileName);

    assert.equal(verification.valid, true, `Verificación SHA-256 falló: ${verification.mismatches.join('; ')}`);
    assert.equal(verification.computedSha256, ETAPA2_REFERENCE_BACKUP.sha256);
    assert.equal(verification.countsMatchArrays, true);
    assert.equal(verification.totalCollections, 14);
    assert.equal(verification.totalDocuments, ETAPA2_REFERENCE_BACKUP.totalDocuments);

    const parsed = JSON.parse(rawJson);
    realBackupDataset = {
      skus: parsed.collections.skus,
      ingresos: parsed.collections.ingresos,
      salidas: parsed.collections.salidas,
      devoluciones: parsed.collections.devoluciones,
    };
    return `14 colecciones, ${verification.totalDocuments.toLocaleString('en-US')} docs, SHA-256=${verification.computedSha256.slice(0, 16)}...`;
  });

  assert.ok(realBackupDataset, 'Backup dataset is required for subsequent tests');
  const backupData: Etapa2CoreDataset = realBackupDataset;

  // T2: Official PEPS/FIFO + Literal Historical Totals + Separate Return Adjustment
  await runCase(
    'T2',
    'Valoración PEPS (S/ 148,705.88), 654 unds, 7 sin costo e históricos literales separados',
    () => {
      const dryRun = buildEtapa2DryRunPlanFromDataset({
        dataset: backupData,
        actorName: 'TEST_RUNNER',
      });
      const kpis = dryRun.report.kpis;

      assert.equal(kpis.valorInventarioPeps, 148705.88);
      assert.equal(kpis.totalUnidadesDisponibles, 654);
      assert.equal(kpis.unidadesSinCostoCount, 7);
      assert.equal(dryRun.report.exceptions.zeroCostUnits.length, 7);
      dryRun.report.exceptions.zeroCostUnits.forEach((u) => {
        assert.equal(u.cantidadDisponible, 1);
      });

      assert.equal(kpis.totalSkus, 679);
      assert.equal(kpis.skusStockNormal, 54);
      assert.equal(kpis.skusStockBajo, 138);
      assert.equal(kpis.skusAgotados, 487);

      // Condition #1: literal ingresos + separate 1,110.00 return adjustment + literal salidas
      assert.equal(kpis.totalHistoricoIngresosMonto, 2030803.36);
      assert.equal(kpis.ajusteDevolucionesSinCantidadMonto, 1110.0);
      assert.equal(kpis.ajusteDevolucionesSinCantidadCount, 3);
      assert.equal(kpis.totalHistoricoIngresosNormalizadoMonto, 2031913.36);
      assert.equal(kpis.totalHistoricoSalidasMonto, 1886666.49);
      assert.equal(kpis.salidasHistoricasSinCostoCount, 5);

      // Invariants + dual-IMEI + universal SERIE protection (including all 116 NINGUNO units with valid series)
      // Real backup: 31 IMEI physical units -> 54 IMEI locks (23 dual + 8 single)
      // + 618 SERIE units with real ingresoId (502 non-NINGUNO + 116 NINGUNO) -> 604 unique + 7 duplicate-conflict pairs = 611 SERIE locks
      // Total active lock docs = 54 + 611 = 665; plus 2 synth-dev units tracked separately and 3 units without valid identifier.
      assert.equal(dryRun.report.invariants.allPassed, true);
      assert.equal(dryRun.report.invariants.dualImeiSingleUnitVerified, true);
      assert.equal(kpis.activeImeiPhysicalUnitsCount, 31);
      assert.equal(kpis.activeImeiLockDocsCount, 54);
      assert.equal(kpis.activeSerieLockDocsCount, 611);
      assert.equal(kpis.ningunoUnitsWithSerieLockCount, 116);
      assert.equal(kpis.duplicateSerieConflictPairsCount, 7);
      assert.equal(kpis.syntheticDevolucionUnitsCount, 2);
      assert.equal(dryRun.historicalCollectionsTouched, 0);

      // Base doc payload checks
      const base = dryRun.plannedWrites.baseDocPayload;
      assert.equal(base.baseHistoricoIngresosMonto, 2030803.36);
      assert.equal(base.ajusteDevolucionesSinCantidadMonto, 1110.0);
      assert.equal(base.ajusteDevolucionesSinCantidadCount, 3);
      assert.equal(base.baseHistoricoSalidasMonto, 1886666.49);
      assert.equal(base.salidasHistoricasSinCostoCount, 5);
      assert.equal(base.backupSha256Ref, ETAPA2_REFERENCE_BACKUP.sha256);

      return `PEPS=S/ ${kpis.valorInventarioPeps}, Unds=${kpis.totalUnidadesDisponibles}, SinCosto=${kpis.unidadesSinCostoCount}, IngLiteral=S/ ${kpis.totalHistoricoIngresosMonto}, AjusteDev=+S/ ${kpis.ajusteDevolucionesSinCantidadMonto} (${kpis.ajusteDevolucionesSinCantidadCount}), SalLiteral=S/ ${kpis.totalHistoricoSalidasMonto} (${kpis.salidasHistoricasSinCostoCount} sin costo)`;
    }
  );

  // T3: Write Authorization Gate
  await runCase('T3', 'Bloqueo de seguridad contra ejecución no autorizada', async () => {
    const store = new InMemoryEtapa2Store(backupData);
    let blockedNoFlag = false;
    try {
      await executeEtapa2Migration(store.asAdapter(), {
        actorName: 'TEST',
        allowFirestoreWrites: false,
        confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
      });
    } catch {
      blockedNoFlag = true;
    }

    let blockedBadToken = false;
    try {
      await executeEtapa2Migration(store.asAdapter(), {
        actorName: 'TEST',
        allowFirestoreWrites: true,
        confirmationToken: 'TOKEN_INVALIDO',
      });
    } catch {
      blockedBadToken = true;
    }

    assert.equal(blockedNoFlag, true);
    assert.equal(blockedBadToken, true);
    assert.equal(store.batchSizes.length, 0);
    return 'Ejecución rechazada sin autorización expresa (0 lotes escritos)';
  });

  // T4: T0 vs T1 Delta Detection (Added, Modified, AND Deleted + zero false positives on SKU denorm fields)
  await runCase(
    'T4',
    'Detección delta T0 vs T1: altas, modificaciones y eliminaciones (0 falsos positivos)',
    () => {
      const t0Dataset = cloneDeep(backupData);
      const t0Fp = captureDatasetFingerprints(t0Dataset);

      const t1Dataset = cloneDeep(backupData);

      // Mutate Etapa 2 denormalized fields on 50 SKUs -> must NOT register as delta!
      for (let i = 0; i < 50; i++) {
        t1Dataset.skus[i].stockActual = 999;
        t1Dataset.skus[i].valorStockPeps = 12345.67;
        t1Dataset.skus[i].unidadesSinCosto = 1;
        t1Dataset.skus[i].stockReconciledAt = '2026-12-17T00:00:00Z';
      }
      const zeroDiff = diffDatasetSnapshots(t0Fp, captureDatasetFingerprints(t1Dataset));
      assert.equal(zeroDiff.hasChanges, false, 'SKU denorm fields should not trigger false deltas');
      assert.equal(zeroDiff.totalChanges, 0);

      // Now inject real ADDED, MODIFIED, and DELETED mutations across collections:
      // 1. ADD 1 ingreso + 1 salida
      t1Dataset.ingresos.push({
        id: 'ing-test-added-1',
        fechaIngreso: '2026-12-17',
        sku: 'R000001',
        categoria: 'TEST',
        marca: 'TEST',
        proveedor: 'PROV',
        emision: 'LIBRE',
        producto: 'PROD',
        cantidad: 1,
        precioCompra: 250,
        serie: 'SER-ADDED-1',
        imei1: '',
        imei2: '',
        createdAt: '2026-12-17T10:00:00Z',
      });
      t1Dataset.salidas.push({
        id: 'sal-test-added-1',
        fechaSalida: '2026-12-17',
        sku: 'R000002',
        marca: 'TEST',
        plataformaVenta: 'TIENDA',
        documentoOc: 'OC-1',
        tipoVenta: 'LIBRE',
        empresaFacturacion: 'NESSOUL',
        categoria: 'TEST',
        producto: 'PROD',
        precioVenta: 400,
        precioCompra: 200,
        imei1: '',
        imei2: '',
        serie: 'SER-OUT',
        cantidad: 1,
        createdAt: '2026-12-17T10:01:00Z',
      });

      // 2. MODIFY 1 ingreso cost + 1 devolucion condition
      const modIng = t1Dataset.ingresos[0];
      modIng.precioCompra = Number(modIng.precioCompra || 0) + 50;
      const modDev = t1Dataset.devoluciones[0];
      modDev.observaciones = `${modDev.observaciones || ''} [MODIFIED]`;

      // 3. DELETE 1 ingreso, 1 salida, 1 devolucion, 1 SKU
      const deletedIng = t1Dataset.ingresos.splice(10, 1)[0];
      const deletedSal = t1Dataset.salidas.splice(10, 1)[0];
      const deletedDev = t1Dataset.devoluciones.splice(5, 1)[0];
      const deletedSku = t1Dataset.skus.splice(20, 1)[0];

      const delta = diffDatasetSnapshots(t0Fp, captureDatasetFingerprints(t1Dataset));

      assert.equal(delta.hasChanges, true);
      assert.equal(delta.totalAdded, 2);
      assert.equal(delta.totalModified, 2);
      assert.equal(delta.totalDeleted, 4);
      assert.equal(delta.totalChanges, 8);

      assert.deepEqual(delta.collections.ingresos.addedIds, ['ing-test-added-1']);
      assert.deepEqual(delta.collections.salidas.addedIds, ['sal-test-added-1']);
      assert.deepEqual(delta.collections.ingresos.modifiedIds, [modIng.id]);
      assert.deepEqual(delta.collections.devoluciones.modifiedIds, [modDev.id]);
      assert.deepEqual(delta.collections.ingresos.deletedIds, [deletedIng.id]);
      assert.deepEqual(delta.collections.salidas.deletedIds, [deletedSal.id]);
      assert.deepEqual(delta.collections.devoluciones.deletedIds, [deletedDev.id]);
      assert.deepEqual(delta.collections.skus.deletedIds, [deletedSku.id]);

      // Deleted documents' SKUs must appear in affectedSkus!
      const deletedIngSku = (deletedIng.sku || '').trim().toUpperCase();
      if (deletedIngSku) {
        assert.ok(delta.affectedSkus.includes(deletedIngSku));
      }
      const deletedSkuCode = (deletedSku.sku || '').trim().toUpperCase();
      if (deletedSkuCode) {
        assert.ok(delta.affectedSkus.includes(deletedSkuCode));
      }

      return `Detectados: +${delta.totalAdded} altas, ~${delta.totalModified} modificados, -${delta.totalDeleted} eliminados (${delta.affectedSkus.length} SKUs afectados)`;
    }
  );

  // T5: Full In-Memory Migration on Real 8,176-doc Dataset + Crash/Checkpoint Resume
  await runCase(
    'T5',
    'Migración Etapa 2 en memoria (679 SKUs reales), lotes <= 200 y reanudación idempotente por checkpoint',
    async () => {
      const store = new InMemoryEtapa2Store(backupData);
      const beforeHistFp = captureDatasetFingerprints({
        skus: [],
        ingresos: backupData.ingresos,
        salidas: backupData.salidas,
        devoluciones: backupData.devoluciones,
      });

      // Simulate a crash mid-migration during SKU batching (#5) then resume cleanly
      store.failAtBatchNumber = 5;
      let crashed = false;
      try {
        await executeEtapa2Migration(store.asAdapter(), {
          actorName: 'AdminTest',
          allowFirestoreWrites: true,
          confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
          batchSize: 200,
        });
      } catch (err: any) {
        crashed = String(err.message).includes('SIMULATED_CRASH');
      }
      assert.equal(crashed, true, 'Expected simulated crash on batch #5');
      assert.ok(store.checkpoint, 'Checkpoint should be persisted before crash');
      assert.equal(store.baseDoc?.migrationStatus, 'MIGRATING');
      assert.equal(store.baseDoc?.transactionsEnabled, false);

      // Resume from checkpoint -> must complete cleanly to READY
      const execResult = await executeEtapa2Migration(store.asAdapter(), {
        actorName: 'AdminTest',
        allowFirestoreWrites: true,
        confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
        batchSize: 200,
        resumeFromCheckpoint: true,
      });

      assert.equal(execResult.success, true);
      assert.equal(execResult.status, 'READY');
      assert.equal(store.historicalWriteAttempts, 0);
      assert.equal(store.shards.size, DASHBOARD_SHARD_COUNT);
      assert.equal(store.baseDoc?.migrationStatus, 'READY');
      assert.equal(store.baseDoc?.transactionsEnabled, true);
      assert.equal(store.baseDoc?.maintenanceWriteLock, false);
      assert.equal(store.baseDoc?.baseHistoricoIngresosMonto, 2030803.36);
      assert.equal(store.baseDoc?.ajusteDevolucionesSinCantidadMonto, 1110.0);
      assert.equal(store.baseDoc?.baseHistoricoSalidasMonto, 1886666.49);
      assert.ok(store.batchSizes.every((sz) => sz <= 200));

      // Verify live dashboard summary derived from the 679 migrated SKUs
      const summary = computeLiveSkuInventorySummary(
        Array.from(store.skus.values()),
        store.baseDoc,
        Array.from(store.shards.values())
      );
      assert.equal(summary.initialized, true);
      assert.equal(summary.valorInventarioPeps, 148705.88);
      assert.equal(summary.totalUnidadesDisponibles, 654);
      assert.equal(summary.unidadesSinCostoTotal, 7);
      assert.equal(summary.totalHistoricoIngresosMonto, 2030803.36);
      assert.equal(summary.ajusteDevolucionesSinCantidadMonto, 1110.0);
      assert.equal(summary.totalHistoricoSalidasMonto, 1886666.49);

      // Verify zero historical mutations
      const afterHistFp = captureDatasetFingerprints({
        skus: [],
        ingresos: Array.from(store.ingresos.values()),
        salidas: Array.from(store.salidas.values()),
        devoluciones: Array.from(store.devoluciones.values()),
      });
      assert.equal(diffDatasetSnapshots(beforeHistFp, afterHistFp).totalChanges, 0);

      return `Crash en lote #5 reanudado OK -> READY, maxBatch=${Math.max(...store.batchSizes)}<=200, locks=${store.locks.size}, historicalWrites=0`;
    }
  );

  // T6: Offline-reconnecting writes during migration -> Delta Catch-up (Converge) + Unsettled Abort
  await runCase(
    'T6',
    'Conciliación delta con reconexión offline (venta + eliminación) y aborto si no estabiliza',
    async () => {
      // Part A: Reconnecting offline client replays 1 sale + 1 deleted available ingreso before Pass 1 -> must reconcile and reach READY
      const storeA = new InMemoryEtapa2Store(backupData);
      const initialBundle = computePepsReconciliationFromDataset({
        skus: backupData.skus,
        ingresos: backupData.ingresos,
        salidas: backupData.salidas,
        devoluciones: backupData.devoluciones,
      });
      // Pick two distinct available single-unit priced ingresos
      const availSingleLots = initialBundle.availableUnits.filter(
        (u) => u.ingresoId && !u.ingresoId.startsWith('synth-dev-') && Number(u.precioCompra) > 0
      );
      const unitToSell = availSingleLots[0];
      const unitToDelete = availSingleLots.find((u) => u.ingresoId !== unitToSell.ingresoId && u.sku !== unitToSell.sku)!;
      const expectedPepsAfterDelta = roundMoney(
        148705.88 - Number(unitToSell.precioCompra) - Number(unitToDelete.precioCompra)
      );

      const resA = await executeEtapa2Migration(storeA.asAdapter(), {
        actorName: 'AdminDelta',
        allowFirestoreWrites: true,
        confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
        beforeDeltaCheckHook: (pass) => {
          if (pass === 1) {
            // Reconnected offline client injects a queued sale AND a deleted ingreso!
            storeA.salidas.set('sal-offline-replay-1', {
              id: 'sal-offline-replay-1',
              fechaSalida: '2026-12-17',
              sku: unitToSell.sku,
              marca: unitToSell.marca,
              plataformaVenta: 'TIENDA',
              documentoOc: 'OFFLINE-001',
              tipoVenta: 'LIBRE',
              empresaFacturacion: 'NESSOUL',
              categoria: unitToSell.categoria,
              producto: unitToSell.producto,
              precioVenta: Number(unitToSell.precioCompra) + 100,
              precioCompra: Number(unitToSell.precioCompra),
              imei1: unitToSell.imei1,
              imei2: unitToSell.imei2,
              serie: unitToSell.serie,
              cantidad: 1,
              ingresoId: unitToSell.ingresoId,
              createdAt: '2026-12-17T12:00:00Z',
            });
            storeA.ingresos.delete(unitToDelete.ingresoId);
          }
        },
      });

      assert.equal(resA.success, true);
      assert.equal(resA.status, 'READY');
      assert.equal(resA.deltaPassesExecuted, 1);
      assert.equal(resA.finalDelta.totalChanges, 0);
      assert.equal(resA.report.kpis.totalUnidadesDisponibles, 652);
      assert.equal(resA.report.kpis.valorInventarioPeps, expectedPepsAfterDelta);

      // Verify locks for sold AND deleted units were removed from unidades_activas!
      const soldLocks = buildUnitLockKeys({
        sku: unitToSell.sku,
        serie: unitToSell.serie,
        imei1: unitToSell.imei1,
        imei2: unitToSell.imei2,
        tipoControl: unitToSell.tipoControl,
      });
      soldLocks.forEach((lk) => {
        assert.equal(storeA.locks.has(lk.key), false, `Lock ${lk.key} for offline-sold unit must be removed`);
      });
      const delLocks = buildUnitLockKeys({
        sku: unitToDelete.sku,
        serie: unitToDelete.serie,
        imei1: unitToDelete.imei1,
        imei2: unitToDelete.imei2,
        tipoControl: unitToDelete.tipoControl,
      });
      delLocks.forEach((lk) => {
        assert.equal(storeA.locks.has(lk.key), false, `Lock ${lk.key} for deleted ingreso must be removed`);
      });

      // Part B: Continuous writes on every pass (>3 passes) -> MUST abort activation keeping VERIFYING & transactionsEnabled=false
      const storeB = new InMemoryEtapa2Store(backupData);
      const resB = await executeEtapa2Migration(storeB.asAdapter(), {
        actorName: 'AdminAbort',
        allowFirestoreWrites: true,
        confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
        maxDeltaPasses: 3,
        beforeDeltaCheckHook: (pass) => {
          storeB.ingresos.set(`ing-storm-${pass}`, {
            id: `ing-storm-${pass}`,
            fechaIngreso: '2026-12-17',
            sku: 'R000001',
            categoria: 'TEST',
            marca: 'TEST',
            proveedor: 'PROV',
            emision: 'LIBRE',
            producto: 'PROD',
            cantidad: 1,
            precioCompra: 100,
            serie: `STORM-${pass}`,
            imei1: '',
            imei2: '',
            createdAt: '2026-12-17T12:00:00Z',
          });
        },
      });

      assert.equal(resB.success, false);
      assert.equal(resB.status, 'VERIFYING_ABORTED');
      assert.equal(resB.deltaPassesExecuted, 3);
      assert.equal(storeB.baseDoc?.migrationStatus, 'VERIFYING');
      assert.equal(storeB.baseDoc?.transactionsEnabled, false);
      assert.equal(storeB.baseDoc?.activatedAt, null);

      const summaryB = computeLiveSkuInventorySummary(
        Array.from(storeB.skus.values()),
        storeB.baseDoc,
        Array.from(storeB.shards.values())
      );
      assert.equal(summaryB.initialized, false);

      return `Catch-up convergió en 1 pase (654->652 u., PEPS=S/ ${expectedPepsAfterDelta}); tormenta de escrituras abortó activación manteniendo VERIFYING/transactionsEnabled=false`;
    }
  );

  // T7: maintenanceWriteLock & Offline Transaction Guard
  await runCase('T7', 'Protección maintenanceWriteLock en transacciones y sesiones desconectadas', () => {
    const lockedCheck = validateMaintenanceWriteLockState({
      migrationStatus: 'MIGRATING',
      maintenanceWriteLock: true,
      maintenanceLockedBy: 'Admi',
    });
    assert.equal(lockedCheck.allowed, false);
    assert.ok(lockedCheck.reason?.includes('MANTENIMIENTO_ACTIVO'));

    const migratingWithoutFlag = validateMaintenanceWriteLockState({
      migrationStatus: 'MIGRATING',
      maintenanceWriteLock: false,
    });
    assert.equal(migratingWithoutFlag.allowed, false);

    const readyUnlocked = validateMaintenanceWriteLockState({
      migrationStatus: 'READY',
      transactionsEnabled: true,
      maintenanceWriteLock: false,
    });
    assert.equal(readyUnlocked.allowed, true);

    // Summary must NOT report initialized while VERIFYING or while any SKU lacks denormalized fields
    const partialSkus = cloneDeep(backupData.skus);
    partialSkus[0].stockActual = 1;
    partialSkus[0].valorStockPeps = 100;
    // Remaining 678 SKUs do not have stockActual/valorStockPeps
    const partialSummary = computeLiveSkuInventorySummary(
      partialSkus,
      {
        schemaVersion: 2,
        shardCount: 10,
        migrationStatus: 'READY',
        transactionsEnabled: true,
        maintenanceWriteLock: false,
        baseHistoricoIngresosMonto: 2030803.36,
        baseHistoricoIngresosUnidades: 3000,
        baseHistoricoSalidasMonto: 1886666.49,
        baseHistoricoSalidasUnidades: 2363,
        lastReconciledAt: '2026-12-17T00:00:00Z',
        lastReconciledBy: 'Admi',
      },
      []
    );
    assert.equal(partialSummary.initialized, false, 'Partial SKU migration must NOT activate READY UI');

    return 'Bloqueo MANTENIMIENTO_ACTIVO validado en MIGRATING/maintenanceWriteLock=true y activación bloqueada si falta cualquier SKU';
  });

  // T8: Dual-IMEI Single Physical Unit & Concurrent Double-Sale Prevention + Stale Lot Rejection
  await runCase(
    'T8',
    'Dual-IMEI (IMEI1 + IMEI2) = 1 unidad física, bloqueo contra doble venta y filtro FIFO de lotes obsoletos',
    () => {
      const imei1 = '354829104857111';
      const imei2 = '354829104857222';
      const locks = buildUnidadActivaLockDocsForUnit({
        ingresoId: 'ing-dual-001',
        sku: 'R000500',
        imei1,
        imei2,
        tipoControl: 'IMEI_SERIE',
        estado: 'DISPONIBLE',
        updatedAt: '2026-12-17T10:00:00Z',
        updatedBy: 'Admi',
      });

      assert.equal(locks.length, 2, 'Dual-SIM handset must produce 2 linked lock docs');
      assert.equal(locks[0].unidadId, locks[1].unidadId);
      assert.equal(locks[0].ingresoId, 'ing-dual-001');
      assert.equal(locks[1].ingresoId, 'ing-dual-001');
      assert.equal(locks[0].imeiSlot, 'IMEI1');
      assert.equal(locks[1].imeiSlot, 'IMEI2');
      assert.deepEqual(locks[0].peerLockKeys, [`imei_${imei2}`]);
      assert.deepEqual(locks[1].peerLockKeys, [`imei_${imei1}`]);

      // Distinct physical units count MUST be 1
      const distinctPhysicalUnits = new Set(locks.map((l) => l.ingresoId)).size;
      assert.equal(distinctPhysicalUnits, 1);

      // Seller A sells using IMEI1 -> both locks pass validation when DISPONIBLE
      const sellerACheck = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-dual-001',
        lockSnapshots: locks.map((l) => ({ key: l.id, exists: true, data: l })),
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(sellerACheck.ok, true);

      // Atomic transition marks BOTH IMEI1 and IMEI2 as SALIDA
      const postSaleLocks = locks.map((l) => ({
        ...l,
        estado: 'SALIDA' as const,
        salidaId: 'sal-vendedor-A',
      }));

      // Seller B concurrently tries to sell the same handset via IMEI2 (even if only IMEI1 or IMEI2 is marked SALIDA)
      const sellerBCheck = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-dual-001',
        lockSnapshots: postSaleLocks.map((l) => ({ key: l.id, exists: true, data: l })),
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(sellerBCheck.ok, false);
      assert.ok(sellerBCheck.error?.includes('BLOQUEO DE SERIE/IMEI'));

      // Even a half-corrupted state where only IMEI1 is SALIDA and IMEI2 says DISPONIBLE must REJECT!
      const asymmetricCheck = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-dual-001',
        lockSnapshots: [
          { key: postSaleLocks[0].id, exists: true, data: postSaleLocks[0] },
          { key: locks[1].id, exists: true, data: locks[1] },
        ],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(asymmetricCheck.ok, false);

      // Stale historical lot with estadoUnidad='DISPONIBLE' but NO active lock in unidades_activas -> REJECTED for FIFO skip!
      const staleHistoricalLotCheck = validateDualImeiLockStateForSale({
        lotIngresoId: 'ing-stale-historical-45',
        lockSnapshots: [{ key: 'serie_R000010_OLD1234', exists: false }],
        requireActiveLockWhenInitialized: true,
      });
      assert.equal(staleHistoricalLotCheck.ok, false);

      // Also check real dual-IMEI handsets from the 14-collection backup
      const realBundle = computePepsReconciliationFromDataset({
        skus: backupData.skus,
        ingresos: backupData.ingresos,
        salidas: backupData.salidas,
        devoluciones: backupData.devoluciones,
      });
      const realDualLocks = realBundle.activeLockDocs.filter(
        (l) => l.tipo === 'IMEI' && (l.peerLockKeys?.length || 0) > 0
      );
      assert.equal(realBundle.report.invariants.dualImeiSingleUnitVerified, true);
      assert.equal(realBundle.report.kpis.activeImeiPhysicalUnitsCount, 31);
      assert.equal(realBundle.report.kpis.activeImeiLockDocsCount, 54);
      assert.equal(realDualLocks.length, 46);

      return `Dual-IMEI vinculado bidireccionalmente (1 unidad física, doble venta vía IMEI2 bloqueada; respaldo real: 31 equipos con IMEI válido = 23 dual-IMEI [46 locks con peerLockKeys] + 8 single-IMEI = 54 locks IMEI; 1 registro con imei1="-" excluido de IMEI y protegido por SERIE)`;
    }
  );

  // T9: Two-Tier Recovery (Pre-READY Rollback Guards + Post-READY Forward Recovery)
  await runCase(
    'T9',
    'Recuperación en 2 niveles: Rollback Pre-READY con guardas + Forward Recovery Post-READY sin perder ventas',
    async () => {
      // 1. Pre-READY rollback allowed in VERIFYING with zero shards
      const storePre = new InMemoryEtapa2Store(backupData);
      await executeEtapa2Migration(storePre.asAdapter(), {
        actorName: 'AdminPre',
        allowFirestoreWrites: true,
        confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
        maxDeltaPasses: 0,
        beforeDeltaCheckHook: () => {
          // Force VERIFYING_ABORTED by mutating once
          storePre.ingresos.set('ing-temp-abort', {
            id: 'ing-temp-abort',
            fechaIngreso: '2026-12-17',
            sku: 'R000001',
            categoria: 'TEST',
            marca: 'TEST',
            proveedor: 'PROV',
            emision: 'LIBRE',
            producto: 'PROD',
            cantidad: 1,
            precioCompra: 10,
            serie: 'TMP1',
            imei1: '',
            imei2: '',
            createdAt: '2026-12-17T12:00:00Z',
          });
        },
      });
      assert.equal(storePre.baseDoc?.migrationStatus, 'VERIFYING');
      const rbOk = await executePreReadyRollback(storePre.asAdapter(), {
        actorName: 'AdminPre',
        allowFirestoreWrites: true,
      });
      assert.equal(rbOk.rolledBack, true);
      assert.equal(storePre.baseDoc, null);
      assert.equal(storePre.checkpoint, null);
      assert.equal(storePre.shards.size, 0);
      assert.equal(storePre.locks.size, 0);
      assert.equal(Array.from(storePre.skus.values()).every((s) => s.valorStockPeps === undefined), true);

      // 2. Pre-READY rollback MUST BE BLOCKED after READY
      const storePost = new InMemoryEtapa2Store(backupData);
      await executeEtapa2Migration(storePost.asAdapter(), {
        actorName: 'AdminPost',
        allowFirestoreWrites: true,
        confirmationToken: ETAPA2_CONFIRMATION_TOKEN,
      });
      const rbBlockedReady = await executePreReadyRollback(storePost.asAdapter(), {
        actorName: 'AdminPost',
        allowFirestoreWrites: true,
      });
      assert.equal(rbBlockedReady.rolledBack, false);
      assert.ok(rbBlockedReady.blockedReason?.includes('READY'));

      // 3. Pre-READY rollback MUST BE BLOCKED if any shard has non-zero delta
      storePost.baseDoc!.migrationStatus = 'VERIFYING';
      storePost.baseDoc!.activatedAt = null;
      storePost.shards.set('0', {
        id: '0',
        deltaIngresosMonto: 100,
        deltaIngresosUnidades: 1,
        deltaSalidasMonto: 0,
        deltaSalidasUnidades: 0,
      });
      const rbBlockedShards = await executePreReadyRollback(storePost.asAdapter(), {
        actorName: 'AdminPost',
        allowFirestoreWrites: true,
      });
      assert.equal(rbBlockedShards.rolledBack, false);
      assert.ok(rbBlockedShards.blockedReason?.includes('shards'));

      // 4. Post-READY Forward Recovery (SINGLE_SKU + FULL_FORWARD) preserves a post-READY sale!
      storePost.baseDoc!.migrationStatus = 'READY';
      const targetSku = Array.from(storePost.skus.values()).find((s) => (s.stockActual || 0) > 0)!;
      const origStock = targetSku.stockActual!;
      const origPeps = targetSku.valorStockPeps!;

      // Inject an intentional SKU counter corruption (simulating drift) AND a real post-READY sale
      targetSku.stockActual = 9999;
      targetSku.valorStockPeps = 999999;

      const skuSingleRecovery = await executePostReadyForwardRecovery(storePost.asAdapter(), {
        actorName: 'AdminRecovery',
        allowFirestoreWrites: true,
        scope: 'SINGLE_SKU',
        targetSkuCode: targetSku.sku,
      });
      assert.equal(skuSingleRecovery.recovered, true);
      assert.equal(storePost.skus.get(targetSku.id)?.stockActual, origStock);
      assert.equal(storePost.skus.get(targetSku.id)?.valorStockPeps, origPeps);

      // Now add a post-READY sale and run FULL_FORWARD recovery -> sale must be preserved and reflected!
      const availUnit = computePepsReconciliationFromDataset({
        skus: Array.from(storePost.skus.values()),
        ingresos: Array.from(storePost.ingresos.values()),
        salidas: Array.from(storePost.salidas.values()),
        devoluciones: Array.from(storePost.devoluciones.values()),
      }).availableUnits.find((u) => u.ingresoId && !u.ingresoId.startsWith('synth-dev-') && Number(u.precioCompra) > 0)!;

      storePost.salidas.set('sal-post-ready-preserved', {
        id: 'sal-post-ready-preserved',
        fechaSalida: '2026-12-17',
        sku: availUnit.sku,
        marca: availUnit.marca,
        plataformaVenta: 'TIENDA',
        documentoOc: 'POST-READY-1',
        tipoVenta: 'LIBRE',
        empresaFacturacion: 'NESSOUL',
        categoria: availUnit.categoria,
        producto: availUnit.producto,
        precioVenta: Number(availUnit.precioCompra) + 50,
        precioCompra: Number(availUnit.precioCompra),
        imei1: availUnit.imei1,
        imei2: availUnit.imei2,
        serie: availUnit.serie,
        cantidad: 1,
        ingresoId: availUnit.ingresoId,
        createdAt: '2026-12-17T13:00:00Z',
      });

      const fullRecovery = await executePostReadyForwardRecovery(storePost.asAdapter(), {
        actorName: 'AdminRecovery',
        allowFirestoreWrites: true,
        scope: 'FULL_FORWARD',
      });
      assert.equal(fullRecovery.recovered, true);
      assert.equal(storePost.salidas.has('sal-post-ready-preserved'), true);
      assert.equal(fullRecovery.totalUnidadesDisponibles, 653);
      assert.equal(fullRecovery.valorInventarioPeps, roundMoney(148705.88 - Number(availUnit.precioCompra)));
      assert.equal(storePost.baseDoc?.migrationStatus, 'READY');
      assert.equal(storePost.baseDoc?.maintenanceWriteLock, false);

      return `Rollback Pre-READY OK (limpió ${rbOk.clearedSkus} SKUs y ${rbOk.deletedLocks} locks); bloqueado post-READY y con shards!=0; Forward Recovery preservó venta post-READY (653 u.)`;
    }
  );

  // T10: Strictly READ-ONLY verification against live Firebase Firestore (confirming ZERO writes occurred!)
  await runCase(
    'T10',
    'Verificación en Firebase real (SOLO LECTURA): 0 escrituras, 0 migración ejecutada',
    async () => {
      const app = initializeApp(firebaseConfig, `etapa2-readonly-verify-${Date.now()}`);
      const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
      try {
        const [dashSnap, cpSnap, locksCountSnap, ...colSnaps] = await Promise.all([
          getDoc(doc(db, 'estadisticas', 'dashboard')),
          getDoc(doc(db, 'estadisticas', 'migracion_etapa2')),
          getCountFromServer(collection(db, UNIDADES_ACTIVAS_COLLECTION)),
          ...FULL_BACKUP_COLLECTIONS.map((colName) => getCountFromServer(collection(db, colName))),
        ]);

        assert.equal(dashSnap.exists(), false, 'estadisticas/dashboard NO debe existir todavía');
        assert.equal(cpSnap.exists(), false, 'estadisticas/migracion_etapa2 NO debe existir todavía');
        assert.equal(locksCountSnap.data().count, 0, 'unidades_activas debe tener 0 documentos');

        let liveTotal = 0;
        const countsByCol: Record<string, number> = {};
        FULL_BACKUP_COLLECTIONS.forEach((colName, idx) => {
          const c = colSnaps[idx].data().count;
          countsByCol[colName] = c;
          liveTotal += c;
        });

        assert.equal(countsByCol.skus, 679);
        assert.equal(countsByCol.ingresos, 3032);
        assert.equal(countsByCol.salidas, 2363);
        assert.equal(countsByCol.devoluciones, 77);
        assert.equal(countsByCol.ventasDirectas, 140);
        assert.equal(countsByCol.ventasDirectasAbonos, 48);
        assert.equal(countsByCol.despachos_masivos, 19);
        assert.equal(countsByCol.proveedores, 145);
        assert.equal(countsByCol.marcas, 54);
        assert.equal(countsByCol.categorias, 58);
        assert.equal(countsByCol.clientes, 20);
        assert.equal(countsByCol.configuracion, 1);
        assert.equal(countsByCol.audit_logs, 1198);
        assert.ok(
          countsByCol.backups_reconciliacion >= 342,
          'backups_reconciliacion nunca debe perder documentos'
        );

        const extBackupsDelta = countsByCol.backups_reconciliacion - 342;
        return `estadisticas/dashboard=NO_EXISTE, migracion_etapa2=NO_EXISTE, unidades_activas=0, 13 col. operativas=7,834 exactos, backups_reconciliacion=${countsByCol.backups_reconciliacion} (${extBackupsDelta >= 0 ? '+' : ''}${extBackupsDelta} externos), total=${liveTotal}`;
      } finally {
        await terminate(db);
        await deleteApp(app);
      }
    }
  );

  console.log('\n================ RESUMEN DE PRUEBAS AUTOMATIZADAS ETAPA 2 ================');
  const passedCount = results.filter((r) => r.passed).length;
  console.log(`Total: ${passedCount}/${results.length} pruebas aprobadas.`);
  if (passedCount !== results.length) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error('Error fatal ejecutando pruebas:', err);
  process.exit(1);
});
