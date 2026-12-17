import {
  collection,
  deleteField,
  doc,
  Firestore,
  getDoc,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import {
  DashboardBaseDoc,
  DashboardShardDoc,
  DevolucionItem,
  Etapa2CheckpointDoc,
  Etapa2DeltaAuditResult,
  Etapa2ExecutionResult,
  Etapa2ForwardRecoveryResult,
  Etapa2MigrationDryRunPlan,
  Etapa2RollbackResult,
  IngresoItem,
  SalidaItem,
  SKUItem,
  UnidadActivaLockDoc,
} from '../types';
import {
  areAllShardsZero,
  DASHBOARD_SCHEMA_VERSION,
  DASHBOARD_SHARD_COUNT,
  getDashboardBaseDocRef,
  getDashboardShardDocRef,
  getDashboardShardsCollectionRef,
  getEtapa2CheckpointDocRef,
  roundMoney,
} from './distributedCounters';
import {
  computePepsReconciliationFromDataset,
  computeSingleSkuPepsState,
  fetchCollectionPaginatedReadOnly,
  FullPepsReconciliationBundle,
  ReconciliationProgressCallback,
} from './inventoryReconciliation';
import {
  buildUnidadActivaLockDocsForUnit,
  UNIDADES_ACTIVAS_COLLECTION,
} from './inventoryTransactions';

export const ETAPA2_BATCH_SIZE = 200;
export const ETAPA2_MAX_DELTA_PASSES = 3;
export const ETAPA2_CONFIRMATION_TOKEN = 'AUTORIZO_ETAPA_2_PRODUCCION';

/**
 * Verified 14-collection pre-migration backup reference (read-only recovery anchor).
 * NEVER overwrite or delete this backup.
 */
export const ETAPA2_REFERENCE_BACKUP = {
  fileName: 'nessoul-backup-14col-2026-12-17T18-05-47.json',
  sha256: '0f8cd6e5367b79f72ab9c3719174bbba200a0a0182bf74d6d8d5907c73495920',
  totalCollections: 14,
  totalDocuments: 8178,
  expectedPepsValuation: 148705.88,
  expectedPhysicalUnits: 654,
  expectedZeroCostUnits: 7,
  expectedLiteralIngresos: 2030803.36,
  expectedDevolucionesSinCantidadAjuste: 1110.0,
  expectedLiteralSalidas: 1886666.49,
} as const;

export interface Etapa2CoreDataset {
  skus: SKUItem[];
  ingresos: IngresoItem[];
  salidas: SalidaItem[];
  devoluciones: DevolucionItem[];
}

export interface DocumentFingerprintEntry {
  id: string;
  hash: string;
  skuUpper: string;
}

export interface DatasetFingerprintSnapshot {
  capturedAt: string;
  skus: Map<string, DocumentFingerprintEntry>;
  ingresos: Map<string, DocumentFingerprintEntry>;
  salidas: Map<string, DocumentFingerprintEntry>;
  devoluciones: Map<string, DocumentFingerprintEntry>;
}

/**
 * Storage abstraction so Etapa 2 migration logic runs identically against real Firestore
 * (when explicitly authorized) and against in-memory transactional simulators in automated tests
 * with ZERO writes to Firebase.
 */
export interface Etapa2BatchOp {
  type: 'set' | 'delete' | 'clearSkuDenorm';
  collectionPath: string;
  docId: string;
  data?: Record<string, any>;
  merge?: boolean;
}

export interface Etapa2StorageAdapter {
  readCoreDataset: () => Promise<Etapa2CoreDataset>;
  getBaseDoc: () => Promise<DashboardBaseDoc | null>;
  getShards: () => Promise<Array<DashboardShardDoc & { id: string }>>;
  getCheckpoint: () => Promise<Etapa2CheckpointDoc | null>;
  listActiveLocks: () => Promise<UnidadActivaLockDoc[]>;
  commitBatch: (ops: Etapa2BatchOp[]) => Promise<void>;
  writeAuditMilestone: (params: {
    actor: string;
    accion: 'CONFIGURACION' | 'RESTAURAR';
    registroAfectado: string;
    detalles: string;
  }) => Promise<void>;
}

const SKU_MIGRATION_IGNORED_FIELDS = new Set([
  'stockActual',
  'valorStockPeps',
  'unidadesSinCosto',
  'stockReconciledAt',
  'updatedAt',
]);

/**
 * Deterministic canonical JSON stringifier with deep key sorting.
 */
const canonicalStringify = (value: any): string => {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const pairs: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = value[k];
    if (v === undefined) continue;
    pairs.push(`${JSON.stringify(k)}:${canonicalStringify(v)}`);
  }
  return `{${pairs.join(',')}}`;
};

/**
 * Fast, deterministic 64-bit dual-FNV1a hex hash for document-level delta detection.
 */
export const computeDeterministicDocHash = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
};

/**
 * Builds a canonical business-field fingerprint for a document.
 * For `skus`, Etapa 2 denormalized fields are excluded so our own migration batches do not trigger false deltas.
 */
export const buildCanonicalDocFingerprint = (
  collectionName: 'skus' | 'ingresos' | 'salidas' | 'devoluciones',
  docObj: Record<string, any>
): string => {
  const filtered: Record<string, any> = {};
  const keys = Object.keys(docObj).sort();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (collectionName === 'skus' && SKU_MIGRATION_IGNORED_FIELDS.has(k)) {
      continue;
    }
    const v = docObj[k];
    if (v !== undefined) {
      filtered[k] = v;
    }
  }
  return computeDeterministicDocHash(canonicalStringify(filtered));
};

const extractSkuUpper = (docObj: Record<string, any>): string => {
  const raw = docObj.sku || docObj.skuCorrecto || docObj.skuErroneo || '';
  return String(raw).trim().toUpperCase();
};

/**
 * Captures per-document fingerprints across all 4 core inventory collections (`T0` or `T1`).
 */
export const captureDatasetFingerprints = (
  dataset: Etapa2CoreDataset,
  capturedAt: string = new Date().toISOString()
): DatasetFingerprintSnapshot => {
  const buildMap = (
    col: 'skus' | 'ingresos' | 'salidas' | 'devoluciones',
    items: Array<{ id: string } & Record<string, any>>
  ) => {
    const map = new Map<string, DocumentFingerprintEntry>();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item?.id) continue;
      map.set(item.id, {
        id: item.id,
        hash: buildCanonicalDocFingerprint(col, item),
        skuUpper: extractSkuUpper(item),
      });
    }
    return map;
  };

  return {
    capturedAt,
    skus: buildMap('skus', dataset.skus),
    ingresos: buildMap('ingresos', dataset.ingresos),
    salidas: buildMap('salidas', dataset.salidas),
    devoluciones: buildMap('devoluciones', dataset.devoluciones),
  };
};

/**
 * Compares two full snapshots (`T0` vs `T1`) and detects:
 * - ADDED documents (present in T1, absent in T0)
 * - MODIFIED documents (present in both, hash changed)
 * - DELETED documents (present in T0, absent in T1)
 * Also returns the exact sorted list of `affectedSkus` (combining T0 and T1 so deleted docs' SKUs are always reconciled).
 */
export const diffDatasetSnapshots = (
  t0: DatasetFingerprintSnapshot,
  t1: DatasetFingerprintSnapshot
): Etapa2DeltaAuditResult => {
  const affectedSkuSet = new Set<string>();

  const diffCollection = (
    col: 'skus' | 'ingresos' | 'salidas' | 'devoluciones',
    m0: Map<string, DocumentFingerprintEntry>,
    m1: Map<string, DocumentFingerprintEntry>
  ) => {
    const addedIds: string[] = [];
    const modifiedIds: string[] = [];
    const deletedIds: string[] = [];

    m1.forEach((entry1, id) => {
      const entry0 = m0.get(id);
      if (!entry0) {
        addedIds.push(id);
        if (entry1.skuUpper) affectedSkuSet.add(entry1.skuUpper);
      } else if (entry0.hash !== entry1.hash) {
        modifiedIds.push(id);
        if (entry0.skuUpper) affectedSkuSet.add(entry0.skuUpper);
        if (entry1.skuUpper) affectedSkuSet.add(entry1.skuUpper);
      }
    });

    m0.forEach((entry0, id) => {
      if (!m1.has(id)) {
        deletedIds.push(id);
        if (entry0.skuUpper) affectedSkuSet.add(entry0.skuUpper);
      }
    });

    addedIds.sort();
    modifiedIds.sort();
    deletedIds.sort();

    return {
      collection: col,
      addedIds,
      modifiedIds,
      deletedIds,
      totalChanges: addedIds.length + modifiedIds.length + deletedIds.length,
    };
  };

  const skusDelta = diffCollection('skus', t0.skus, t1.skus);
  const ingresosDelta = diffCollection('ingresos', t0.ingresos, t1.ingresos);
  const salidasDelta = diffCollection('salidas', t0.salidas, t1.salidas);
  const devolucionesDelta = diffCollection('devoluciones', t0.devoluciones, t1.devoluciones);

  const totalAdded =
    skusDelta.addedIds.length +
    ingresosDelta.addedIds.length +
    salidasDelta.addedIds.length +
    devolucionesDelta.addedIds.length;
  const totalModified =
    skusDelta.modifiedIds.length +
    ingresosDelta.modifiedIds.length +
    salidasDelta.modifiedIds.length +
    devolucionesDelta.modifiedIds.length;
  const totalDeleted =
    skusDelta.deletedIds.length +
    ingresosDelta.deletedIds.length +
    salidasDelta.deletedIds.length +
    devolucionesDelta.deletedIds.length;
  const totalChanges = totalAdded + totalModified + totalDeleted;

  return {
    hasChanges: totalChanges > 0,
    totalChanges,
    totalAdded,
    totalModified,
    totalDeleted,
    collections: {
      skus: skusDelta,
      ingresos: ingresosDelta,
      salidas: salidasDelta,
      devoluciones: devolucionesDelta,
    },
    affectedSkus: Array.from(affectedSkuSet).sort(),
  };
};

const chunkArray = <T>(items: T[], size: number): T[][] => {
  const safeSize = Math.max(1, Math.min(ETAPA2_BATCH_SIZE, Math.floor(size)));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    out.push(items.slice(i, i + safeSize));
  }
  return out;
};

/**
 * Builds the canonical `estadisticas/dashboard` payload from a reconciliation bundle.
 * Strictly separates PEPS valuation (on `skus/*`) from literal historical totals + separate return adjustment.
 */
export const buildDashboardBasePayload = (params: {
  bundle: FullPepsReconciliationBundle;
  actorName: string;
  migrationStatus: Exclude<DashboardBaseDoc['migrationStatus'], undefined>;
  transactionsEnabled: boolean;
  maintenanceWriteLock: boolean;
  activatedAt?: string | null;
  backupSha256Ref?: string;
  backupFileNameRef?: string;
  timestamp?: string;
}): DashboardBaseDoc => {
  const {
    bundle,
    actorName,
    migrationStatus,
    transactionsEnabled,
    maintenanceWriteLock,
    activatedAt = null,
    backupSha256Ref = ETAPA2_REFERENCE_BACKUP.sha256,
    backupFileNameRef = ETAPA2_REFERENCE_BACKUP.fileName,
    timestamp = new Date().toISOString(),
  } = params;

  return {
    schemaVersion: DASHBOARD_SCHEMA_VERSION,
    shardCount: DASHBOARD_SHARD_COUNT,
    migrationStatus,
    transactionsEnabled,
    maintenanceWriteLock,
    maintenanceLockedBy: maintenanceWriteLock ? actorName : null,
    maintenanceLockedAt: maintenanceWriteLock ? timestamp : null,
    activatedAt,
    backupSha256Ref,
    backupFileNameRef,
    baseHistoricoIngresosMonto: bundle.report.kpis.totalHistoricoIngresosMonto,
    baseHistoricoIngresosUnidades: bundle.report.kpis.totalHistoricoIngresosUnidades,
    ajusteDevolucionesSinCantidadMonto: bundle.report.kpis.ajusteDevolucionesSinCantidadMonto,
    ajusteDevolucionesSinCantidadCount: bundle.report.kpis.ajusteDevolucionesSinCantidadCount,
    baseHistoricoSalidasMonto: bundle.report.kpis.totalHistoricoSalidasMonto,
    baseHistoricoSalidasUnidades: bundle.report.kpis.totalHistoricoSalidasUnidades,
    salidasHistoricasSinCostoCount: bundle.report.kpis.salidasHistoricasSinCostoCount,
    lastReconciledAt: timestamp,
    lastReconciledBy: actorName,
  };
};

/**
 * Strictly READ-ONLY Etapa 2 dry-run planner.
 * Computes the exact batches, locks, dual-IMEI verification, and base payload with ZERO writes.
 */
export const buildEtapa2DryRunPlanFromDataset = (params: {
  dataset: Etapa2CoreDataset;
  actorName: string;
  batchSize?: number;
  backupSha256Ref?: string;
  backupFileNameRef?: string;
  generatedAt?: string;
}): Etapa2MigrationDryRunPlan => {
  const {
    dataset,
    actorName,
    batchSize = ETAPA2_BATCH_SIZE,
    backupSha256Ref = ETAPA2_REFERENCE_BACKUP.sha256,
    backupFileNameRef = ETAPA2_REFERENCE_BACKUP.fileName,
    generatedAt = new Date().toISOString(),
  } = params;

  const safeBatchSize = Math.max(1, Math.min(ETAPA2_BATCH_SIZE, Math.floor(batchSize)));
  const bundle = computePepsReconciliationFromDataset({
    skus: dataset.skus,
    ingresos: dataset.ingresos,
    salidas: dataset.salidas,
    devoluciones: dataset.devoluciones,
    actorName,
    generatedAt,
  });

  const baseDocPayload = buildDashboardBasePayload({
    bundle,
    actorName,
    migrationStatus: 'VERIFYING',
    transactionsEnabled: false,
    maintenanceWriteLock: true,
    activatedAt: null,
    backupSha256Ref,
    backupFileNameRef,
    timestamp: generatedAt,
  });

  return {
    dryRun: true,
    generatedAt,
    batchSize: safeBatchSize,
    backupSha256Ref,
    backupFileNameRef,
    report: bundle.report,
    plannedWrites: {
      shardsCount: DASHBOARD_SHARD_COUNT,
      skusUpdateCount: dataset.skus.length,
      skuBatchesCount: Math.ceil(dataset.skus.length / safeBatchSize),
      locksWriteCount: bundle.activeLockDocs.length,
      lockBatchesCount: Math.ceil(bundle.activeLockDocs.length / safeBatchSize),
      imeiLockDocsCount: bundle.report.kpis.activeImeiLockDocsCount,
      imeiPhysicalUnitsCount: bundle.report.kpis.activeImeiPhysicalUnitsCount,
      serieLockDocsCount: bundle.report.kpis.activeSerieLockDocsCount,
      baseDocPayload,
    },
    historicalCollectionsTouched: 0,
  };
};

/**
 * Real Firestore storage adapter (ONLY used when Etapa 2 is explicitly authorized & executed).
 */
export const createFirestoreEtapa2Adapter = (
  db: Firestore,
  actorContext?: { actorUid?: string; actorEmail?: string }
): Etapa2StorageAdapter => ({
  readCoreDataset: async () => {
    const [skus, ingresos, salidas, devoluciones] = await Promise.all([
      fetchCollectionPaginatedReadOnly<SKUItem>(db, 'skus'),
      fetchCollectionPaginatedReadOnly<IngresoItem>(db, 'ingresos'),
      fetchCollectionPaginatedReadOnly<SalidaItem>(db, 'salidas'),
      fetchCollectionPaginatedReadOnly<DevolucionItem>(db, 'devoluciones'),
    ]);
    return { skus, ingresos, salidas, devoluciones };
  },
  getBaseDoc: async () => {
    const snap = await getDoc(getDashboardBaseDocRef(db));
    return snap.exists() ? (snap.data() as DashboardBaseDoc) : null;
  },
  getShards: async () => {
    const snap = await getDocs(getDashboardShardsCollectionRef(db));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as DashboardShardDoc) }));
  },
  getCheckpoint: async () => {
    const snap = await getDoc(getEtapa2CheckpointDocRef(db));
    return snap.exists() ? (snap.data() as Etapa2CheckpointDoc) : null;
  },
  listActiveLocks: async () => {
    return fetchCollectionPaginatedReadOnly<UnidadActivaLockDoc>(db, UNIDADES_ACTIVAS_COLLECTION);
  },
  commitBatch: async (ops) => {
    if (ops.length === 0) return;
    if (ops.length > ETAPA2_BATCH_SIZE) {
      throw new Error(`Lote excede el límite seguro de ${ETAPA2_BATCH_SIZE} operaciones.`);
    }
    const batch = writeBatch(db);
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const ref =
        op.collectionPath === 'estadisticas/dashboard/shards'
          ? getDashboardShardDocRef(db, op.docId)
          : doc(db, op.collectionPath, op.docId);

      if (op.type === 'delete') {
        batch.delete(ref);
      } else if (op.type === 'clearSkuDenorm') {
        batch.set(
          ref,
          {
            stockActual: deleteField(),
            valorStockPeps: deleteField(),
            unidadesSinCosto: deleteField(),
            stockReconciledAt: deleteField(),
          },
          { merge: true }
        );
      } else {
        batch.set(ref, op.data || {}, { merge: op.merge !== false });
      }
    }
    await batch.commit();
  },
  writeAuditMilestone: async ({ actor, accion, registroAfectado, detalles }) => {
    const now = new Date();
    const id = `audit_etapa2_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`;
    const fechaHora = now.toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      dateStyle: 'short',
      timeStyle: 'medium',
    });
    const currentUid = actorContext?.actorUid || 'admin_migration';
    const currentEmail = actorContext?.actorEmail || '';
    const batch = writeBatch(db);
    batch.set(doc(db, 'audit_logs', id), {
      id,
      ownerId: currentUid,
      uid: currentUid,
      email: currentEmail,
      timestamp: now.toISOString(),
      fechaHora,
      usuario: actor,
      rol: 'Administrador',
      accion,
      modulo: 'MIGRACION_ETAPA2',
      registroAfectado,
      detalles: detalles.slice(0, 1000),
    });
    await batch.commit();
  },
});

/**
 * Full Etapa 2 Migration Orchestrator (idempotent, batched <= 200, resumable via checkpoint,
 * maintenance-locked, with multi-pass T0/T1 added+modified+deleted delta reconciliation).
 *
 * SAFETY GATE:
 * Requires `allowFirestoreWrites === true` AND `confirmationToken === ETAPA2_CONFIRMATION_TOKEN`.
 * NEVER mutates `ingresos`, `salidas`, or `devoluciones`.
 */
export async function executeEtapa2Migration(
  adapter: Etapa2StorageAdapter,
  options: {
    actorName: string;
    allowFirestoreWrites: boolean;
    confirmationToken: string;
    backupSha256Ref?: string;
    backupFileNameRef?: string;
    batchSize?: number;
    maxDeltaPasses?: number;
    resumeFromCheckpoint?: boolean;
    releaseLockOnAbort?: boolean;
    onProgress?: ReconciliationProgressCallback;
    /** Optional test hook invoked right before DELTA_CATCHUP reads T1 (used only by automated tests) */
    beforeDeltaCheckHook?: (passNumber: number) => Promise<void> | void;
  }
): Promise<Etapa2ExecutionResult> {
  if (
    options.allowFirestoreWrites !== true ||
    options.confirmationToken !== ETAPA2_CONFIRMATION_TOKEN
  ) {
    throw new Error(
      'BLOQUEO DE SEGURIDAD ETAPA 2: Se requiere autorización expresa (allowFirestoreWrites=true y confirmationToken válido).'
    );
  }

  const {
    actorName,
    backupSha256Ref = ETAPA2_REFERENCE_BACKUP.sha256,
    backupFileNameRef = ETAPA2_REFERENCE_BACKUP.fileName,
    batchSize = ETAPA2_BATCH_SIZE,
    maxDeltaPasses = ETAPA2_MAX_DELTA_PASSES,
    resumeFromCheckpoint = true,
    releaseLockOnAbort = true,
    onProgress,
    beforeDeltaCheckHook,
  } = options;

  const safeBatchSize = Math.max(1, Math.min(ETAPA2_BATCH_SIZE, Math.floor(batchSize)));
  const startedAt = new Date().toISOString();
  const existingCheckpoint = resumeFromCheckpoint ? await adapter.getCheckpoint() : null;
  const migrationId = existingCheckpoint?.migrationId || `etapa2-${Date.now()}`;
  let batchesCommitted = 0;

  const saveCheckpoint = async (patch: Partial<Etapa2CheckpointDoc>) => {
    const checkpoint: Etapa2CheckpointDoc = {
      migrationId,
      phase: patch.phase || 'IDLE',
      startedAt: existingCheckpoint?.startedAt || startedAt,
      updatedAt: new Date().toISOString(),
      startedBy: actorName,
      backupSha256Ref,
      backupFileNameRef,
      batchSize: safeBatchSize,
      shardsCompleted: patch.shardsCompleted ?? existingCheckpoint?.shardsCompleted ?? false,
      skusProcessedCount: patch.skusProcessedCount ?? existingCheckpoint?.skusProcessedCount ?? 0,
      skusTotalCount: patch.skusTotalCount ?? existingCheckpoint?.skusTotalCount ?? 0,
      lastSkuDocId: patch.lastSkuDocId ?? existingCheckpoint?.lastSkuDocId ?? null,
      locksProcessedCount: patch.locksProcessedCount ?? existingCheckpoint?.locksProcessedCount ?? 0,
      locksTotalCount: patch.locksTotalCount ?? existingCheckpoint?.locksTotalCount ?? 0,
      deltaPassesExecuted: patch.deltaPassesExecuted ?? 0,
      lastDeltaCount: patch.lastDeltaCount ?? 0,
      abortedReason: patch.abortedReason ?? null,
      completedAt: patch.completedAt ?? null,
    };
    await adapter.commitBatch([
      {
        type: 'set',
        collectionPath: 'estadisticas',
        docId: 'migracion_etapa2',
        data: checkpoint,
        merge: true,
      },
    ]);
    batchesCommitted++;
  };

  // Phase 1: Engage maintenanceWriteLock immediately before reading T0
  onProgress?.('Fase 1/8: Activando bloqueo temporal maintenanceWriteLock...', 5);
  await adapter.commitBatch([
    {
      type: 'set',
      collectionPath: 'estadisticas',
      docId: 'dashboard',
      data: {
        schemaVersion: DASHBOARD_SCHEMA_VERSION,
        shardCount: DASHBOARD_SHARD_COUNT,
        migrationStatus: 'MIGRATING',
        transactionsEnabled: false,
        maintenanceWriteLock: true,
        maintenanceLockedBy: actorName,
        maintenanceLockedAt: startedAt,
        lastReconciledAt: startedAt,
        lastReconciledBy: actorName,
        backupSha256Ref,
        backupFileNameRef,
      },
      merge: true,
    },
  ]);
  batchesCommitted++;
  await saveCheckpoint({ phase: 'LOCK_MAINTENANCE' });
  await adapter.writeAuditMilestone({
    actor: actorName,
    accion: 'CONFIGURACION',
    registroAfectado: 'estadisticas/dashboard',
    detalles: `Inicio Etapa 2 (${migrationId}). maintenanceWriteLock=true. Backup ref SHA-256: ${backupSha256Ref.slice(0, 16)}...`,
  });

  // Phase 2: Capture T0 snapshot & compute authoritative PEPS/FIFO + locks
  onProgress?.('Fase 2/8: Leyendo snapshot T0 y ejecutando motor PEPS/FIFO...', 15);
  let currentDataset = await adapter.readCoreDataset();
  let currentFingerprints = captureDatasetFingerprints(currentDataset);
  let currentBundle = computePepsReconciliationFromDataset({
    skus: currentDataset.skus,
    ingresos: currentDataset.ingresos,
    salidas: currentDataset.salidas,
    devoluciones: currentDataset.devoluciones,
    actorName,
  });

  if (!currentBundle.report.invariants.allPassed) {
    throw new Error(
      'Las invariantes PEPS/FIFO o dual-IMEI fallaron en T0. Migración abortada sin activar READY.'
    );
  }

  await saveCheckpoint({
    phase: 'CAPTURE_T0',
    skusTotalCount: currentDataset.skus.length,
    locksTotalCount: currentBundle.activeLockDocs.length,
  });

  // Phase 3: Initialize 10 distributed counter shards to 0 (idempotent if already done on resume)
  onProgress?.('Fase 3/8: Inicializando 10 shards distribuidos en cero...', 25);
  if (!existingCheckpoint?.shardsCompleted) {
    const shardOps: Etapa2BatchOp[] = [];
    const nowIso = new Date().toISOString();
    for (let i = 0; i < DASHBOARD_SHARD_COUNT; i++) {
      shardOps.push({
        type: 'set',
        collectionPath: 'estadisticas/dashboard/shards',
        docId: String(i),
        data: {
          deltaIngresosMonto: 0,
          deltaIngresosUnidades: 0,
          deltaSalidasMonto: 0,
          deltaSalidasUnidades: 0,
          updatedAt: nowIso,
        },
        merge: false,
      });
    }
    await adapter.commitBatch(shardOps);
    batchesCommitted++;
  }
  await saveCheckpoint({
    phase: 'INIT_SHARDS',
    shardsCompleted: true,
    skusTotalCount: currentDataset.skus.length,
    locksTotalCount: currentBundle.activeLockDocs.length,
  });

  // Phase 4: Populate stockActual, valorStockPeps, unidadesSinCosto on all SKUs (batches <= 200)
  onProgress?.('Fase 4/8: Poblando campos PEPS en catálogo de SKUs (lotes <= 200)...', 40);
  const sortedSkus = [...currentDataset.skus].sort((a, b) => a.id.localeCompare(b.id));
  const resumeAfterSkuId = existingCheckpoint?.lastSkuDocId || null;
  const skusToWrite = resumeAfterSkuId
    ? sortedSkus.filter((s) => s.id > resumeAfterSkuId)
    : sortedSkus;

  const reconciledAt = new Date().toISOString();
  const skuBatches = chunkArray(skusToWrite, safeBatchSize);
  let skusWrittenCount = sortedSkus.length - skusToWrite.length;

  for (let b = 0; b < skuBatches.length; b++) {
    const chunk = skuBatches[b];
    const ops: Etapa2BatchOp[] = chunk.map((skuDoc) => {
      const k = (skuDoc.sku || '').trim().toUpperCase();
      const computed = currentBundle.pepsBySkuUpper.get(k);
      return {
        type: 'set',
        collectionPath: 'skus',
        docId: skuDoc.id,
        data: {
          stockActual: computed ? computed.stockActual : 0,
          valorStockPeps: computed ? computed.valorStockPeps : 0,
          unidadesSinCosto: computed ? computed.unidadesSinCosto : 0,
          stockReconciledAt: reconciledAt,
        },
        merge: true,
      };
    });
    await adapter.commitBatch(ops);
    batchesCommitted++;
    skusWrittenCount += chunk.length;
    await saveCheckpoint({
      phase: 'POPULATE_SKUS',
      shardsCompleted: true,
      skusProcessedCount: skusWrittenCount,
      skusTotalCount: sortedSkus.length,
      lastSkuDocId: chunk[chunk.length - 1].id,
      locksTotalCount: currentBundle.activeLockDocs.length,
    });
  }

  // Phase 5: Populate unidades_activas locks (batches <= 200, dual-IMEI linked)
  onProgress?.('Fase 5/8: Poblando bloqueos de concurrencia unidades_activas...', 60);
  const lockBatches = chunkArray(currentBundle.activeLockDocs, safeBatchSize);
  let locksWritten = 0;
  for (let b = 0; b < lockBatches.length; b++) {
    const chunk = lockBatches[b];
    const ops: Etapa2BatchOp[] = chunk.map((lk) => ({
      type: 'set',
      collectionPath: UNIDADES_ACTIVAS_COLLECTION,
      docId: lk.id,
      data: { ...lk },
      merge: false,
    }));
    await adapter.commitBatch(ops);
    batchesCommitted++;
    locksWritten += chunk.length;
    await saveCheckpoint({
      phase: 'POPULATE_LOCKS',
      shardsCompleted: true,
      skusProcessedCount: sortedSkus.length,
      skusTotalCount: sortedSkus.length,
      lastSkuDocId: sortedSkus[sortedSkus.length - 1]?.id || null,
      locksProcessedCount: locksWritten,
      locksTotalCount: currentBundle.activeLockDocs.length,
    });
  }

  // Phase 6: Write estadisticas/dashboard in VERIFYING state (transactionsEnabled=false)
  onProgress?.('Fase 6/8: Escribiendo estadisticas/dashboard en estado VERIFYING...', 72);
  await adapter.commitBatch([
    {
      type: 'set',
      collectionPath: 'estadisticas',
      docId: 'dashboard',
      data: buildDashboardBasePayload({
        bundle: currentBundle,
        actorName,
        migrationStatus: 'VERIFYING',
        transactionsEnabled: false,
        maintenanceWriteLock: true,
        activatedAt: null,
        backupSha256Ref,
        backupFileNameRef,
      }),
      merge: true,
    },
  ]);
  batchesCommitted++;
  await saveCheckpoint({
    phase: 'WRITE_BASE_VERIFYING',
    shardsCompleted: true,
    skusProcessedCount: sortedSkus.length,
    skusTotalCount: sortedSkus.length,
    locksProcessedCount: locksWritten,
    locksTotalCount: currentBundle.activeLockDocs.length,
  });

  // Phase 7: Mandatory T0 vs T1 delta audit & surgical catch-up (added + modified + deleted)
  onProgress?.('Fase 7/8: Conciliación final delta T0 vs T1 (altas, cambios y eliminaciones)...', 82);
  let deltaPassesExecuted = 0;
  let finalDelta: Etapa2DeltaAuditResult = {
    hasChanges: false,
    totalChanges: 0,
    totalAdded: 0,
    totalModified: 0,
    totalDeleted: 0,
    collections: {
      skus: { collection: 'skus', addedIds: [], modifiedIds: [], deletedIds: [], totalChanges: 0 },
      ingresos: { collection: 'ingresos', addedIds: [], modifiedIds: [], deletedIds: [], totalChanges: 0 },
      salidas: { collection: 'salidas', addedIds: [], modifiedIds: [], deletedIds: [], totalChanges: 0 },
      devoluciones: { collection: 'devoluciones', addedIds: [], modifiedIds: [], deletedIds: [], totalChanges: 0 },
    },
    affectedSkus: [],
  };

  let settled = false;
  for (let pass = 1; pass <= maxDeltaPasses + 1; pass++) {
    if (beforeDeltaCheckHook) {
      await beforeDeltaCheckHook(pass);
    }
    const nextDataset = await adapter.readCoreDataset();
    const nextFingerprints = captureDatasetFingerprints(nextDataset);
    finalDelta = diffDatasetSnapshots(currentFingerprints, nextFingerprints);

    if (!finalDelta.hasChanges) {
      settled = true;
      break;
    }

    // If we already exhausted maxDeltaPasses catch-up loops and changes STILL keep arriving, abort activation!
    if (pass > maxDeltaPasses) {
      settled = false;
      break;
    }

    deltaPassesExecuted++;
    const nextBundle = computePepsReconciliationFromDataset({
      skus: nextDataset.skus,
      ingresos: nextDataset.ingresos,
      salidas: nextDataset.salidas,
      devoluciones: nextDataset.devoluciones,
      actorName,
    });

    // Surgical update of all affected SKUs (and any newly added SKU)
    const affectedSet = new Set(finalDelta.affectedSkus);
    const affectedSkuDocs = nextDataset.skus.filter(
      (s) =>
        affectedSet.has((s.sku || '').trim().toUpperCase()) ||
        finalDelta.collections.skus.addedIds.includes(s.id)
    );
    const catchupTime = new Date().toISOString();

    for (const chunk of chunkArray(affectedSkuDocs, safeBatchSize)) {
      const ops: Etapa2BatchOp[] = chunk.map((skuDoc) => {
        const k = (skuDoc.sku || '').trim().toUpperCase();
        const computed = nextBundle.pepsBySkuUpper.get(k);
        return {
          type: 'set',
          collectionPath: 'skus',
          docId: skuDoc.id,
          data: {
            stockActual: computed ? computed.stockActual : 0,
            valorStockPeps: computed ? computed.valorStockPeps : 0,
            unidadesSinCosto: computed ? computed.unidadesSinCosto : 0,
            stockReconciledAt: catchupTime,
          },
          merge: true,
        };
      });
      await adapter.commitBatch(ops);
      batchesCommitted++;
    }

    // Surgical sync of `unidades_activas`: upsert newly active locks and delete stale locks (handles deletions & sales!)
    const prevLockMap = new Map(currentBundle.activeLockDocs.map((l) => [l.id, l]));
    const nextLockMap = new Map(nextBundle.activeLockDocs.map((l) => [l.id, l]));
    const lockSyncOps: Etapa2BatchOp[] = [];

    nextLockMap.forEach((lk, id) => {
      const prev = prevLockMap.get(id);
      if (
        !prev ||
        prev.ingresoId !== lk.ingresoId ||
        prev.estado !== lk.estado ||
        JSON.stringify(prev.peerLockKeys || []) !== JSON.stringify(lk.peerLockKeys || [])
      ) {
        lockSyncOps.push({
          type: 'set',
          collectionPath: UNIDADES_ACTIVAS_COLLECTION,
          docId: id,
          data: { ...lk },
          merge: false,
        });
      }
    });

    prevLockMap.forEach((_lk, id) => {
      if (!nextLockMap.has(id)) {
        lockSyncOps.push({
          type: 'delete',
          collectionPath: UNIDADES_ACTIVAS_COLLECTION,
          docId: id,
        });
      }
    });

    for (const chunk of chunkArray(lockSyncOps, safeBatchSize)) {
      await adapter.commitBatch(chunk);
      batchesCommitted++;
    }

    // Refresh VERIFYING base doc counters with the reconciled totals
    await adapter.commitBatch([
      {
        type: 'set',
        collectionPath: 'estadisticas',
        docId: 'dashboard',
        data: buildDashboardBasePayload({
          bundle: nextBundle,
          actorName,
          migrationStatus: 'VERIFYING',
          transactionsEnabled: false,
          maintenanceWriteLock: true,
          activatedAt: null,
          backupSha256Ref,
          backupFileNameRef,
          timestamp: catchupTime,
        }),
        merge: true,
      },
    ]);
    batchesCommitted++;

    currentDataset = nextDataset;
    currentFingerprints = nextFingerprints;
    currentBundle = nextBundle;

    await saveCheckpoint({
      phase: 'DELTA_CATCHUP',
      shardsCompleted: true,
      skusProcessedCount: currentDataset.skus.length,
      skusTotalCount: currentDataset.skus.length,
      locksProcessedCount: currentBundle.activeLockDocs.length,
      locksTotalCount: currentBundle.activeLockDocs.length,
      deltaPassesExecuted,
      lastDeltaCount: finalDelta.totalChanges,
    });
  }

  // If concurrent/reconnecting writes never settled, ABORT activation keeping VERIFYING & transactionsEnabled=false
  if (!settled || !currentBundle.report.invariants.allPassed) {
    const abortedReason = !settled
      ? `Escrituras concurrentes no estabilizadas tras ${maxDeltaPasses} pases de conciliación delta (cambios pendientes: ${finalDelta.totalChanges} — altas: ${finalDelta.totalAdded}, ediciones: ${finalDelta.totalModified}, eliminaciones: ${finalDelta.totalDeleted}).`
      : 'Fallo en invariantes finales de conciliación PEPS/FIFO o dual-IMEI.';

    await adapter.commitBatch([
      {
        type: 'set',
        collectionPath: 'estadisticas',
        docId: 'dashboard',
        data: {
          migrationStatus: 'VERIFYING',
          transactionsEnabled: false,
          maintenanceWriteLock: !releaseLockOnAbort,
          maintenanceLockedBy: !releaseLockOnAbort ? actorName : null,
          maintenanceLockedAt: !releaseLockOnAbort ? new Date().toISOString() : null,
        },
        merge: true,
      },
    ]);
    batchesCommitted++;

    await saveCheckpoint({
      phase: 'ABORTED_VERIFYING',
      shardsCompleted: true,
      skusProcessedCount: currentDataset.skus.length,
      skusTotalCount: currentDataset.skus.length,
      locksProcessedCount: currentBundle.activeLockDocs.length,
      locksTotalCount: currentBundle.activeLockDocs.length,
      deltaPassesExecuted,
      lastDeltaCount: finalDelta.totalChanges,
      abortedReason,
    });

    await adapter.writeAuditMilestone({
      actor: actorName,
      accion: 'CONFIGURACION',
      registroAfectado: 'estadisticas/dashboard',
      detalles: `Activación Etapa 2 ABORTADA (se mantiene VERIFYING, transactionsEnabled=false): ${abortedReason}`,
    });

    return {
      success: false,
      status: 'VERIFYING_ABORTED',
      migrationId,
      startedAt,
      finishedAt: new Date().toISOString(),
      deltaPassesExecuted,
      finalDelta,
      report: currentBundle.report,
      batchesCommitted,
      locksWritten: currentBundle.activeLockDocs.length,
      skusUpdated: currentDataset.skus.length,
      abortedReason,
    };
  }

  // Phase 8: Final invariant verification & flip to READY + transactionsEnabled=true + maintenanceWriteLock=false
  onProgress?.('Fase 8/8: Invariantes verificadas (delta=0). Activando READY...', 95);
  const activatedAt = new Date().toISOString();
  await adapter.commitBatch([
    {
      type: 'set',
      collectionPath: 'estadisticas',
      docId: 'dashboard',
      data: buildDashboardBasePayload({
        bundle: currentBundle,
        actorName,
        migrationStatus: 'READY',
        transactionsEnabled: true,
        maintenanceWriteLock: false,
        activatedAt,
        backupSha256Ref,
        backupFileNameRef,
        timestamp: activatedAt,
      }),
      merge: true,
    },
  ]);
  batchesCommitted++;

  await saveCheckpoint({
    phase: 'COMPLETED',
    shardsCompleted: true,
    skusProcessedCount: currentDataset.skus.length,
    skusTotalCount: currentDataset.skus.length,
    locksProcessedCount: currentBundle.activeLockDocs.length,
    locksTotalCount: currentBundle.activeLockDocs.length,
    deltaPassesExecuted,
    lastDeltaCount: 0,
    completedAt: activatedAt,
  });

  await adapter.writeAuditMilestone({
    actor: actorName,
    accion: 'CONFIGURACION',
    registroAfectado: 'estadisticas/dashboard',
    detalles: `Etapa 2 READY (${migrationId}). PEPS=S/ ${currentBundle.report.kpis.valorInventarioPeps.toFixed(2)}, Unds=${currentBundle.report.kpis.totalUnidadesDisponibles}, SinCosto=${currentBundle.report.kpis.unidadesSinCostoCount}, PasesDelta=${deltaPassesExecuted}, Locks=${currentBundle.activeLockDocs.length}.`,
  });

  onProgress?.('Etapa 2 completada y activada en estado READY.', 100);

  return {
    success: true,
    status: 'READY',
    migrationId,
    startedAt,
    finishedAt: activatedAt,
    deltaPassesExecuted,
    finalDelta,
    report: currentBundle.report,
    batchesCommitted,
    locksWritten: currentBundle.activeLockDocs.length,
    skusUpdated: currentDataset.skus.length,
  };
}

/**
 * TIER-1 RECOVERY: Pre-READY Rollback.
 * STRICTLY BLOCKED once `migrationStatus === 'READY'`, `activatedAt != null`, or any shard has non-zero delta.
 * Never touches `ingresos`, `salidas`, `devoluciones`, or historical collections.
 */
export async function executePreReadyRollback(
  adapter: Etapa2StorageAdapter,
  options: {
    actorName: string;
    allowFirestoreWrites: boolean;
    batchSize?: number;
  }
): Promise<Etapa2RollbackResult> {
  if (options.allowFirestoreWrites !== true) {
    throw new Error('Se requiere allowFirestoreWrites=true para ejecutar el rollback Pre-READY.');
  }

  const baseDoc = await adapter.getBaseDoc();
  const shards = await adapter.getShards();

  if (baseDoc?.migrationStatus === 'READY' || Boolean(baseDoc?.activatedAt)) {
    return {
      rolledBack: false,
      blockedReason:
        'ROLLBACK PRE-READY BLOQUEADO: La migración ya alcanzó estado READY (activatedAt presente). Use Recuperación Hacia Adelante (Forward Recovery) para no perder ventas posteriores.',
      deletedShards: 0,
      deletedLocks: 0,
      clearedSkus: 0,
      deletedBaseDoc: false,
      deletedCheckpointDoc: false,
    };
  }

  if (!areAllShardsZero(shards)) {
    return {
      rolledBack: false,
      blockedReason:
        'ROLLBACK PRE-READY BLOQUEADO: Existen deltas no nulos en estadisticas/dashboard/shards. Use Recuperación Hacia Adelante (Forward Recovery).',
      deletedShards: 0,
      deletedLocks: 0,
      clearedSkus: 0,
      deletedBaseDoc: false,
      deletedCheckpointDoc: false,
    };
  }

  const safeBatchSize = Math.max(1, Math.min(ETAPA2_BATCH_SIZE, options.batchSize || ETAPA2_BATCH_SIZE));

  // 1. Delete shards
  let deletedShards = 0;
  if (shards.length > 0) {
    await adapter.commitBatch(
      shards.map((s) => ({
        type: 'delete',
        collectionPath: 'estadisticas/dashboard/shards',
        docId: s.id,
      }))
    );
    deletedShards = shards.length;
  }

  // 2. Delete unidades_activas
  const activeLocks = await adapter.listActiveLocks();
  let deletedLocks = 0;
  for (const chunk of chunkArray(activeLocks, safeBatchSize)) {
    await adapter.commitBatch(
      chunk.map((lk) => ({
        type: 'delete',
        collectionPath: UNIDADES_ACTIVAS_COLLECTION,
        docId: lk.id,
      }))
    );
    deletedLocks += chunk.length;
  }

  // 3. Clear only Etapa 2 denormalized fields on SKUs
  const dataset = await adapter.readCoreDataset();
  let clearedSkus = 0;
  for (const chunk of chunkArray(dataset.skus, safeBatchSize)) {
    await adapter.commitBatch(
      chunk.map((s) => ({
        type: 'clearSkuDenorm',
        collectionPath: 'skus',
        docId: s.id,
      }))
    );
    clearedSkus += chunk.length;
  }

  // 4. Delete base doc and checkpoint doc
  const checkpoint = await adapter.getCheckpoint();
  const metaDeletes: Etapa2BatchOp[] = [];
  if (baseDoc) {
    metaDeletes.push({ type: 'delete', collectionPath: 'estadisticas', docId: 'dashboard' });
  }
  if (checkpoint) {
    metaDeletes.push({ type: 'delete', collectionPath: 'estadisticas', docId: 'migracion_etapa2' });
  }
  if (metaDeletes.length > 0) {
    await adapter.commitBatch(metaDeletes);
  }

  await adapter.writeAuditMilestone({
    actor: options.actorName,
    accion: 'RESTAURAR',
    registroAfectado: 'estadisticas/dashboard',
    detalles: `Rollback Pre-READY completado. Shards eliminados=${deletedShards}, Locks eliminados=${deletedLocks}, SKUs limpiados=${clearedSkus}. Historial intacto.`,
  });

  return {
    rolledBack: true,
    deletedShards,
    deletedLocks,
    clearedSkus,
    deletedBaseDoc: Boolean(baseDoc),
    deletedCheckpointDoc: Boolean(checkpoint),
  };
}

/**
 * TIER-2 RECOVERY: Post-READY Forward Recovery.
 * Safely re-reconciles either a single SKU or the full catalog forward from the authoritative
 * `ingresos`/`salidas`/`devoluciones` collections WITHOUT deleting or losing any post-READY sales.
 */
export async function executePostReadyForwardRecovery(
  adapter: Etapa2StorageAdapter,
  options: {
    actorName: string;
    allowFirestoreWrites: boolean;
    scope: 'SINGLE_SKU' | 'FULL_FORWARD';
    targetSkuCode?: string;
    batchSize?: number;
  }
): Promise<Etapa2ForwardRecoveryResult> {
  if (options.allowFirestoreWrites !== true) {
    throw new Error('Se requiere allowFirestoreWrites=true para ejecutar Forward Recovery.');
  }

  const safeBatchSize = Math.max(1, Math.min(ETAPA2_BATCH_SIZE, options.batchSize || ETAPA2_BATCH_SIZE));
  const reconciledAt = new Date().toISOString();

  if (options.scope === 'SINGLE_SKU') {
    const skuUpper = (options.targetSkuCode || '').trim().toUpperCase();
    if (!skuUpper) {
      throw new Error('targetSkuCode es obligatorio para Forward Recovery de un solo SKU.');
    }

    const dataset = await adapter.readCoreDataset();
    const skuDoc = dataset.skus.find((s) => (s.sku || '').trim().toUpperCase() === skuUpper);
    if (!skuDoc) {
      throw new Error(`No se encontró el SKU ${skuUpper} en el catálogo.`);
    }

    const skuIngresos = dataset.ingresos.filter(
      (i) => (i.sku || '').trim().toUpperCase() === skuUpper
    );
    const skuSalidas = dataset.salidas.filter(
      (s) => (s.sku || '').trim().toUpperCase() === skuUpper
    );
    const skuDevoluciones = dataset.devoluciones.filter(
      (d) =>
        (d.sku || d.skuCorrecto || d.skuErroneo || '').trim().toUpperCase() === skuUpper
    );

    const state = computeSingleSkuPepsState(
      skuUpper,
      skuIngresos,
      skuSalidas,
      skuDevoluciones,
      skuDoc
    );

    // Build expected active locks for this SKU
    const expectedLocks = new Map<string, UnidadActivaLockDoc>();
    state.availableUnits.forEach((u) => {
      if (u.ingresoId && !u.ingresoId.startsWith('synth-dev-')) {
        buildUnidadActivaLockDocsForUnit({
          ingresoId: u.ingresoId,
          unidadId: u.id || `unit-${u.ingresoId}`,
          sku: skuUpper,
          serie: u.serie,
          imei1: u.imei1,
          imei2: u.imei2,
          tipoControl: u.tipoControl,
          estado: 'DISPONIBLE',
          updatedAt: reconciledAt,
          updatedBy: options.actorName,
        }).forEach((lk) => expectedLocks.set(lk.id, lk));
      }
    });

    const existingLocks = (await adapter.listActiveLocks()).filter(
      (l) => (l.sku || '').trim().toUpperCase() === skuUpper
    );

    const ops: Etapa2BatchOp[] = [
      {
        type: 'set',
        collectionPath: 'skus',
        docId: skuDoc.id,
        data: {
          stockActual: state.stockActual,
          valorStockPeps: state.valorStockPeps,
          unidadesSinCosto: state.unidadesSinCosto,
          stockReconciledAt: reconciledAt,
        },
        merge: true,
      },
    ];

    let locksUpserted = 0;
    let locksDeactivated = 0;

    expectedLocks.forEach((lk) => {
      ops.push({
        type: 'set',
        collectionPath: UNIDADES_ACTIVAS_COLLECTION,
        docId: lk.id,
        data: { ...lk },
        merge: false,
      });
      locksUpserted++;
    });

    existingLocks.forEach((lk) => {
      if (!expectedLocks.has(lk.id) && lk.estado === 'DISPONIBLE') {
        ops.push({
          type: 'set',
          collectionPath: UNIDADES_ACTIVAS_COLLECTION,
          docId: lk.id,
          data: {
            estado: 'SALIDA',
            updatedAt: reconciledAt,
            updatedBy: options.actorName,
          },
          merge: true,
        });
        locksDeactivated++;
      }
    });

    for (const chunk of chunkArray(ops, safeBatchSize)) {
      await adapter.commitBatch(chunk);
    }

    await adapter.writeAuditMilestone({
      actor: options.actorName,
      accion: 'RESTAURAR',
      registroAfectado: `skus/${skuDoc.id} (${skuUpper})`,
      detalles: `Forward Recovery quirúrgico (${skuUpper}): stockActual=${state.stockActual}, valorStockPeps=S/ ${roundMoney(state.valorStockPeps).toFixed(2)}, locksUpserted=${locksUpserted}, locksDeactivated=${locksDeactivated}.`,
    });

    return {
      recovered: true,
      scope: 'SINGLE_SKU',
      skusReconciled: 1,
      locksUpserted,
      locksDeactivated,
      reconciledAt,
      valorInventarioPeps: state.valorStockPeps,
      totalUnidadesDisponibles: state.stockActual,
    };
  }

  // FULL_FORWARD: Lock maintenance briefly, recompute full catalog + locks + base doc, reset shards to 0, release lock
  await adapter.commitBatch([
    {
      type: 'set',
      collectionPath: 'estadisticas',
      docId: 'dashboard',
      data: {
        maintenanceWriteLock: true,
        maintenanceLockedBy: options.actorName,
        maintenanceLockedAt: reconciledAt,
      },
      merge: true,
    },
  ]);

  const dataset = await adapter.readCoreDataset();
  const bundle = computePepsReconciliationFromDataset({
    skus: dataset.skus,
    ingresos: dataset.ingresos,
    salidas: dataset.salidas,
    devoluciones: dataset.devoluciones,
    actorName: options.actorName,
    generatedAt: reconciledAt,
  });

  for (const chunk of chunkArray(dataset.skus, safeBatchSize)) {
    await adapter.commitBatch(
      chunk.map((s) => {
        const k = (s.sku || '').trim().toUpperCase();
        const computed = bundle.pepsBySkuUpper.get(k);
        return {
          type: 'set',
          collectionPath: 'skus',
          docId: s.id,
          data: {
            stockActual: computed ? computed.stockActual : 0,
            valorStockPeps: computed ? computed.valorStockPeps : 0,
            unidadesSinCosto: computed ? computed.unidadesSinCosto : 0,
            stockReconciledAt: reconciledAt,
          },
          merge: true,
        };
      })
    );
  }

  const existingLocks = await adapter.listActiveLocks();
  const expectedLockMap = new Map(bundle.activeLockDocs.map((l) => [l.id, l]));
  const lockOps: Etapa2BatchOp[] = [];
  let locksUpserted = 0;
  let locksDeactivated = 0;

  expectedLockMap.forEach((lk) => {
    lockOps.push({
      type: 'set',
      collectionPath: UNIDADES_ACTIVAS_COLLECTION,
      docId: lk.id,
      data: { ...lk },
      merge: false,
    });
    locksUpserted++;
  });

  existingLocks.forEach((lk) => {
    if (!expectedLockMap.has(lk.id) && lk.estado === 'DISPONIBLE') {
      lockOps.push({
        type: 'set',
        collectionPath: UNIDADES_ACTIVAS_COLLECTION,
        docId: lk.id,
        data: {
          estado: 'SALIDA',
          updatedAt: reconciledAt,
          updatedBy: options.actorName,
        },
        merge: true,
      });
      locksDeactivated++;
    }
  });

  for (const chunk of chunkArray(lockOps, safeBatchSize)) {
    await adapter.commitBatch(chunk);
  }

  const shardResetOps: Etapa2BatchOp[] = [];
  for (let i = 0; i < DASHBOARD_SHARD_COUNT; i++) {
    shardResetOps.push({
      type: 'set',
      collectionPath: 'estadisticas/dashboard/shards',
      docId: String(i),
      data: {
        deltaIngresosMonto: 0,
        deltaIngresosUnidades: 0,
        deltaSalidasMonto: 0,
        deltaSalidasUnidades: 0,
        updatedAt: reconciledAt,
      },
      merge: false,
    });
  }
  await adapter.commitBatch(shardResetOps);

  const existingBase = await adapter.getBaseDoc();
  await adapter.commitBatch([
    {
      type: 'set',
      collectionPath: 'estadisticas',
      docId: 'dashboard',
      data: buildDashboardBasePayload({
        bundle,
        actorName: options.actorName,
        migrationStatus: 'READY',
        transactionsEnabled: true,
        maintenanceWriteLock: false,
        activatedAt: existingBase?.activatedAt || reconciledAt,
        backupSha256Ref: existingBase?.backupSha256Ref || ETAPA2_REFERENCE_BACKUP.sha256,
        backupFileNameRef: existingBase?.backupFileNameRef || ETAPA2_REFERENCE_BACKUP.fileName,
        timestamp: reconciledAt,
      }),
      merge: true,
    },
  ]);

  await adapter.writeAuditMilestone({
    actor: options.actorName,
    accion: 'RESTAURAR',
    registroAfectado: 'estadisticas/dashboard',
    detalles: `Forward Recovery completo ejecutado sin pérdida de ventas. PEPS=S/ ${bundle.report.kpis.valorInventarioPeps.toFixed(2)}, Unds=${bundle.report.kpis.totalUnidadesDisponibles}, SKUs=${dataset.skus.length}.`,
  });

  return {
    recovered: true,
    scope: 'FULL_FORWARD',
    skusReconciled: dataset.skus.length,
    locksUpserted,
    locksDeactivated,
    reconciledAt,
    valorInventarioPeps: bundle.report.kpis.valorInventarioPeps,
    totalUnidadesDisponibles: bundle.report.kpis.totalUnidadesDisponibles,
  };
}
