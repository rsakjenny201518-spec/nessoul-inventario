import {
  collection,
  doc,
  Firestore,
  getDocs,
  query,
  runTransaction,
  where,
} from 'firebase/firestore';
import {
  DashboardBaseDoc,
  DespachoMasivoRecord,
  DevolucionItem,
  IngresoItem,
  SalidaItem,
  SKUItem,
  TipoControlSerieImei,
  UnidadActivaLockDoc,
} from '../types';
import {
  canonicalCode,
  cleanSerialCode,
  extractIndividualImeis,
} from './serieImeiValidation';
import {
  DASHBOARD_SHARD_COUNT,
  getDashboardBaseDocRef,
  roundMoney,
  stageShardDeltaInTransaction,
} from './distributedCounters';

export const UNIDADES_ACTIVAS_COLLECTION = 'unidades_activas';

export interface UnitLockKeyDescriptor {
  key: string;
  tipo: 'IMEI' | 'SERIE';
  codigoCanonico: string;
  imeiSlot?: 'IMEI1' | 'IMEI2';
  peerLockKeys: string[];
}

/**
 * Generates an idempotent operation ID for form submissions.
 */
export const createOperationId = (prefix: 'ing' | 'sal' | 'dev'): string => {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-op-${Date.now()}-${rand}`;
};

/**
 * Pure server-state validator for `maintenanceWriteLock`.
 * Called inside every Firestore transaction after reading `estadisticas/dashboard`.
 */
export const validateMaintenanceWriteLockState = (
  baseDoc: Partial<DashboardBaseDoc> | null | undefined,
  options?: { allowDuringMigration?: boolean }
): { allowed: boolean; reason?: string } => {
  if (options?.allowDuringMigration) {
    return { allowed: true };
  }
  if (baseDoc?.maintenanceWriteLock === true) {
    const lockedBy = baseDoc.maintenanceLockedBy || 'Administrador';
    return {
      allowed: false,
      reason: `MANTENIMIENTO_ACTIVO: El inventario está bloqueado temporalmente para conciliación por ${lockedBy}. Reintente cuando finalice.`,
    };
  }
  if (baseDoc?.migrationStatus === 'MIGRATING') {
    return {
      allowed: false,
      reason:
        'MANTENIMIENTO_ACTIVO: Hay una migración de inventario en curso. Espere a que finalice antes de registrar movimientos.',
    };
  }
  return { allowed: true };
};

/**
 * Builds deterministic Firestore lock document IDs for physical serial/IMEI units
 * under `unidades_activas/{lockKey}` to prevent duplicate intakes or concurrent double-sales.
 *
 * Dual-IMEI invariant:
 * - IMEI1 and IMEI2 of the same physical handset ALWAYS link to the same `unidadId` / `ingresoId`.
 * - Each lock descriptor carries `imeiSlot` ('IMEI1' | 'IMEI2') and `peerLockKeys` listing its sibling lock(s).
 */
export const buildUnitLockKeys = (params: {
  sku?: string;
  serie?: string;
  imei1?: string;
  imei2?: string;
  tipoControl?: TipoControlSerieImei;
}): UnitLockKeyDescriptor[] => {
  const rawKeys: Array<{
    key: string;
    tipo: 'IMEI' | 'SERIE';
    codigoCanonico: string;
    imeiSlot?: 'IMEI1' | 'IMEI2';
  }> = [];
  const seen = new Set<string>();
  const skuUpper = (params.sku || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');

  const addKey = (
    tipo: 'IMEI' | 'SERIE',
    code: string,
    imeiSlot?: 'IMEI1' | 'IMEI2'
  ) => {
    const canon = canonicalCode(code).replace(/[^A-Z0-9]/g, '');
    if (!canon || canon.length < 4) return;
    const key = tipo === 'IMEI' ? `imei_${canon}` : `serie_${skuUpper || 'GEN'}_${canon}`;
    if (seen.has(key)) return;
    seen.add(key);
    rawKeys.push({ key, tipo, codigoCanonico: canon, imeiSlot });
  };

  const imei1Clean = cleanSerialCode(params.imei1);
  const imei2Clean = cleanSerialCode(params.imei2);
  if (imei1Clean) {
    const toks = extractIndividualImeis(imei1Clean);
    toks.forEach((tok, idx) => {
      if (/^\d{14,16}$/.test(canonicalCode(tok))) {
        addKey('IMEI', tok, idx === 0 ? 'IMEI1' : 'IMEI2');
      }
    });
  }
  if (imei2Clean) {
    extractIndividualImeis(imei2Clean).forEach((tok) => {
      if (/^\d{14,16}$/.test(canonicalCode(tok))) {
        addKey('IMEI', tok, 'IMEI2');
      }
    });
  }

  // Create SERIE lock for ANY valid physical serial code whenever no valid IMEI lock was produced,
  // independently of `tipoControl` (protecting NINGUNO units that carry real physical serial numbers too).
  if (rawKeys.length === 0) {
    const serieClean = cleanSerialCode(params.serie);
    if (serieClean) {
      addKey('SERIE', serieClean);
    }
  }

  return rawKeys.map((item) => ({
    ...item,
    peerLockKeys: rawKeys.filter((other) => other.key !== item.key).map((other) => other.key),
  }));
};

/**
 * Builds canonical `UnidadActivaLockDoc` records for a single physical unit (1 for single-IMEI/Serie, 2 linked docs for dual-IMEI).
 */
export const buildUnidadActivaLockDocsForUnit = (params: {
  ingresoId: string;
  unidadId?: string;
  sku: string;
  serie?: string;
  imei1?: string;
  imei2?: string;
  tipoControl?: TipoControlSerieImei;
  estado: 'DISPONIBLE' | 'SALIDA' | 'ANULADO';
  salidaId?: string;
  updatedAt: string;
  updatedBy: string;
}): UnidadActivaLockDoc[] => {
  const descriptors = buildUnitLockKeys({
    sku: params.sku,
    serie: params.serie,
    imei1: params.imei1,
    imei2: params.imei2,
    tipoControl: params.tipoControl,
  });

  const resolvedUnidadId = params.unidadId || `unit-${params.ingresoId}`;
  const skuUpper = (params.sku || '').trim().toUpperCase();

  return descriptors.map((lk) => {
    const docData: UnidadActivaLockDoc = {
      id: lk.key,
      unidadId: resolvedUnidadId,
      tipo: lk.tipo,
      codigoCanonico: lk.codigoCanonico,
      sku: skuUpper,
      ingresoId: params.ingresoId,
      estado: params.estado,
      updatedAt: params.updatedAt,
      updatedBy: params.updatedBy,
    };
    if (lk.imeiSlot) docData.imeiSlot = lk.imeiSlot;
    if (lk.peerLockKeys.length > 0) docData.peerLockKeys = lk.peerLockKeys;
    if (params.salidaId) docData.salidaId = params.salidaId;
    return docData;
  });
};

/**
 * Pure validator enforcing dual-IMEI / Serie single-physical-unit lock invariants before a sale commits.
 * Rejects the sale if ANY lock key of the physical unit (IMEI1, IMEI2, or peerLockKeys) is already sold/unavailable,
 * or belongs to a different physical unit (`ingresoId`).
 */
export const validateDualImeiLockStateForSale = (params: {
  lotIngresoId: string;
  lockSnapshots: Array<{ key: string; exists: boolean; data?: UnidadActivaLockDoc }>;
  requireActiveLockWhenInitialized?: boolean;
}): { ok: boolean; error?: string } => {
  const { lotIngresoId, lockSnapshots, requireActiveLockWhenInitialized = false } = params;

  if (lockSnapshots.length === 0) {
    return { ok: true };
  }

  let anyExisting = false;
  for (let i = 0; i < lockSnapshots.length; i++) {
    const snap = lockSnapshots[i];
    if (!snap.exists || !snap.data) {
      if (requireActiveLockWhenInitialized) {
        return {
          ok: false,
          error: `BLOQUEO DE SERIE/IMEI: El bloqueo ${snap.key} del lote ${lotIngresoId} no está activo en unidades_activas (posible registro histórico ya consumido).`,
        };
      }
      continue;
    }
    anyExisting = true;
    const lockData = snap.data;
    if (lockData.estado !== 'DISPONIBLE') {
      return {
        ok: false,
        error: `BLOQUEO DE SERIE/IMEI: La unidad física ${lockData.unidadId || lotIngresoId} (${lockData.imeiSlot || lockData.tipo} ${lockData.codigoCanonico}) ya fue despachada en la salida ${lockData.salidaId || '(reciente)'}.`,
      };
    }
    if (lockData.isDuplicateSerieConflict) {
      return {
        ok: false,
        error: `CONFLICTO_SERIE_DUPLICADA: La serie ${lockData.codigoCanonico} (${lockData.sku}) posee ${lockData.conflictIngresoIds?.length || 2} registros históricos duplicados (${(lockData.conflictIngresoIds || [lockData.ingresoId]).join(', ')}) y requiere revisión del Administrador antes de despacharse.`,
      };
    }
    if (lockData.ingresoId !== lotIngresoId) {
      return {
        ok: false,
        error: `BLOQUEO DE SERIE/IMEI: El identificador ${lockData.codigoCanonico} pertenece a otra unidad física (${lockData.ingresoId}) y no al lote ${lotIngresoId}.`,
      };
    }
  }

  if (requireActiveLockWhenInitialized && !anyExisting) {
    return {
      ok: false,
      error: `BLOQUEO DE SERIE/IMEI: El lote ${lotIngresoId} no tiene bloqueos activos disponibles en unidades_activas.`,
    };
  }

  return { ok: true };
};

const stripUndefinedFields = <T extends Record<string, any>>(obj: T): T => {
  const out: Record<string, any> = {};
  Object.keys(obj).forEach((k) => {
    const v = obj[k];
    if (v !== undefined) {
      out[k] = v;
    }
  });
  return out as T;
};

/**
 * Multi-user safe atomic Ingreso transaction (active when Etapa 2 is READY).
 * Guarantees:
 * - Server-side maintenanceWriteLock verification inside the transaction (offline sessions cannot commit)
 * - Idempotency (never duplicates the same ingresoId)
 * - Serial/IMEI lock check under `unidades_activas` (prevents duplicate active intake across IMEI1 & IMEI2)
 * - Atomic update of `skus/{skuId}` (`stockActual`, `valorStockPeps`, `unidadesSinCosto`)
 * - Contention-free distributed counter increment on `estadisticas/dashboard/shards/{0..9}`
 */
export async function executeSafeIngresoTransaction(
  db: Firestore,
  params: {
    ingreso: IngresoItem;
    skuDocId: string;
    actorName: string;
    shardCount?: number;
  }
): Promise<{ alreadyApplied: boolean; shardId: string | null }> {
  const { ingreso, skuDocId, actorName, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const qty = Math.max(1, Math.round(Number(ingreso.cantidad) || 1));
  const unitCost = Math.max(0, Number(ingreso.precioCompra) || 0);
  const lockDocs = buildUnidadActivaLockDocsForUnit({
    ingresoId: ingreso.id,
    sku: ingreso.sku,
    serie: ingreso.serie,
    imei1: ingreso.imei1,
    imei2: ingreso.imei2,
    tipoControl: ingreso.tipoControl,
    estado: 'DISPONIBLE',
    updatedAt: ingreso.createdAt || new Date().toISOString(),
    updatedBy: actorName,
  });

  const dashboardRef = getDashboardBaseDocRef(db);
  const ingRef = doc(db, 'ingresos', ingreso.id);
  const skuRef = doc(db, 'skus', skuDocId);
  const nowIso = ingreso.createdAt || new Date().toISOString();

  return runTransaction(db, async (tx) => {
    // 1. All reads MUST happen before any writes in a Firestore transaction
    const [dashSnap, ingSnap, skuSnap, ...lockSnaps] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(ingRef),
      tx.get(skuRef),
      ...lockDocs.map((lk) => tx.get(doc(db, UNIDADES_ACTIVAS_COLLECTION, lk.id))),
    ]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    // Idempotency guard: if this exact ingresoId already exists, abort silently without double-counting
    if (ingSnap.exists()) {
      return { alreadyApplied: true, shardId: null };
    }

    // Serial/IMEI concurrency lock guard (covers both IMEI1 and IMEI2 of the same device)
    for (let i = 0; i < lockSnaps.length; i++) {
      const snap = lockSnaps[i];
      if (snap.exists()) {
        const lockData = snap.data() as UnidadActivaLockDoc;
        if (lockData.estado === 'DISPONIBLE' && lockData.ingresoId !== ingreso.id) {
          throw new Error(
            `BLOQUEO DE CONCURRENCIA: El ${lockDocs[i].tipo} ${lockDocs[i].codigoCanonico} ya se encuentra DISPONIBLE en el ingreso ${lockData.ingresoId}.`
          );
        }
      }
    }

    const skuData = skuSnap.exists() ? (skuSnap.data() as SKUItem) : null;
    const prevStock = Math.max(0, Math.round(Number(skuData?.stockActual) || 0));
    const prevPeps = Math.max(0, Number(skuData?.valorStockPeps) || 0);
    const prevZeroUnits = Math.max(0, Math.round(Number(skuData?.unidadesSinCosto) || 0));

    const nextStock = prevStock + qty;
    const nextPeps = roundMoney(prevPeps + qty * unitCost);
    const nextZeroUnits = prevZeroUnits + (unitCost <= 0 ? qty : 0);

    // 2. Atomic writes
    tx.set(
      ingRef,
      stripUndefinedFields({
        ...ingreso,
        cantidad: qty,
        cantidadDisponible: qty,
        estadoUnidad: 'DISPONIBLE',
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    tx.set(
      skuRef,
      {
        stockActual: nextStock,
        valorStockPeps: nextPeps,
        unidadesSinCosto: nextZeroUnits,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    for (let i = 0; i < lockDocs.length; i++) {
      tx.set(doc(db, UNIDADES_ACTIVAS_COLLECTION, lockDocs[i].id), stripUndefinedFields(lockDocs[i]));
    }

    const shardId = stageShardDeltaInTransaction(
      tx,
      db,
      ingreso.id,
      {
        ingresosMonto: roundMoney(qty * unitCost),
        ingresosUnidades: qty,
      },
      shardCount
    );

    return { alreadyApplied: false, shardId };
  });
}

/**
 * Multi-user safe atomic Salida transaction (active when Etapa 2 is READY).
 * Guarantees:
 * - Server-side maintenanceWriteLock verification inside the transaction (offline sessions cannot commit)
 * - Idempotency on `salidas/{salidaId}` (never double-deducts)
 * - Strict server-side check against negative stock on `skus/{skuId}`
 * - Strict dual-IMEI & Serie lock check across BOTH IMEI1 and IMEI2 (plus peerLockKeys) so selling via IMEI1 blocks IMEI2 atomically
 * - FIFO candidate filtering against `unidades_activas` so stale historical `estadoUnidad: 'DISPONIBLE'` docs are never re-consumed
 * - Multi-unit lot safety: only sets `estadoUnidad: 'SALIDA'` when `cantidadDisponible === 0`
 * - Exact PEPS/FIFO or Specific-ID cost deduction on `skus/{skuId}.valorStockPeps`
 * - Contention-free distributed counter increment on `estadisticas/dashboard/shards/{0..9}`
 */
export async function executeSafeSalidaTransaction(
  db: Firestore,
  params: {
    salida: SalidaItem;
    skuDocId: string;
    targetIngresoIds: string[];
    actorName: string;
    shardCount?: number;
  }
): Promise<{
  alreadyApplied: boolean;
  resolvedTotalCost: number;
  consumedLots: Array<{ ingresoId: string; qtyConsumed: number; unitCost: number }>;
  shardId: string | null;
}> {
  const { salida, skuDocId, targetIngresoIds, actorName, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const requestedQty = Math.max(1, Math.round(Number(salida.cantidad) || 1));

  // If no explicit targetIngresoIds were supplied, query available lots of this SKU ordered FIFO
  const isFifoAutoSelection = targetIngresoIds.filter((id) => id && !id.startsWith('synth-dev-')).length === 0;
  let candidateIds = targetIngresoIds.filter((id) => id && !id.startsWith('synth-dev-'));
  if (candidateIds.length === 0 && salida.sku) {
    const skuUpper = salida.sku.trim().toUpperCase();
    const availSnap = await getDocs(
      query(
        collection(db, 'ingresos'),
        where('sku', '==', skuUpper),
        where('estadoUnidad', '==', 'DISPONIBLE')
      )
    );
    const sortedLots = availSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }) as IngresoItem)
      .sort((a, b) => {
        const fa = a.fechaIngreso || '';
        const fb = b.fechaIngreso || '';
        if (fa !== fb) return fa.localeCompare(fb);
        return a.id.localeCompare(b.id);
      });
    candidateIds = sortedLots.map((l) => l.id);
  }

  if (candidateIds.length === 0) {
    throw new Error(
      `No se encontraron lotes DISPONIBLES en servidor para el SKU ${salida.sku}.`
    );
  }

  const dashboardRef = getDashboardBaseDocRef(db);
  const salRef = doc(db, 'salidas', salida.id);
  const skuRef = doc(db, 'skus', skuDocId);
  const nowIso = salida.createdAt || new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, salSnap, skuSnap, ...lotSnaps] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(salRef),
      tx.get(skuRef),
      ...candidateIds.map((id) => tx.get(doc(db, 'ingresos', id))),
    ]);

    const dashData = dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null;
    const lockCheck = validateMaintenanceWriteLockState(dashData);
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (salSnap.exists()) {
      return {
        alreadyApplied: true,
        resolvedTotalCost: Number(salSnap.data()?.precioCompra) || 0,
        consumedLots: [],
        shardId: null,
      };
    }

    if (!skuSnap.exists()) {
      throw new Error(`El SKU ${salida.sku} no existe en el catálogo.`);
    }

    const skuData = skuSnap.data() as SKUItem;
    const currentSkuStock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
    if (currentSkuStock < requestedQty) {
      throw new Error(
        `STOCK INSUFICIENTE (Concurrencia): ${salida.sku} tiene ${currentSkuStock} und(s) disponibles y se solicitaron ${requestedQty}.`
      );
    }

    const isEtapa2Ready = Boolean(
      dashData?.migrationStatus === 'READY' && dashData?.transactionsEnabled === true
    );

    // Pre-read ALL serial/IMEI lock documents across candidate lots BEFORE deciding consumption.
    // This guarantees:
    // 1. Both IMEI1 and IMEI2 of a dual-SIM device are verified atomically.
    // 2. Stale historical `estadoUnidad: 'DISPONIBLE'` docs (whose lock does not exist or is SALIDA) are skipped on FIFO selection.
    const candidateLots: IngresoItem[] = [];
    const lotLockKeysMap = new Map<string, UnitLockKeyDescriptor[]>();
    const uniqueLockKeys = new Set<string>();

    for (let i = 0; i < lotSnaps.length; i++) {
      const snap = lotSnaps[i];
      if (!snap.exists()) continue;
      const lot = { id: snap.id, ...(snap.data() as Record<string, any>) } as IngresoItem;
      if (lot.estadoUnidad !== 'DISPONIBLE') continue;
      candidateLots.push(lot);
      const descriptors = buildUnitLockKeys({
        sku: lot.sku,
        serie: lot.serie,
        imei1: lot.imei1,
        imei2: lot.imei2,
        tipoControl: lot.tipoControl,
      });
      lotLockKeysMap.set(lot.id, descriptors);
      descriptors.forEach((d) => uniqueLockKeys.add(d.key));
    }

    // Also include any IMEI/Serie explicitly typed on the outgoing Salida (catches selling via IMEI2 even if only IMEI1 was stored or vice versa)
    const salidaLockDescriptors = buildUnitLockKeys({
      sku: salida.sku,
      serie: salida.serie,
      imei1: salida.imei1,
      imei2: salida.imei2,
    });
    salidaLockDescriptors.forEach((d) => uniqueLockKeys.add(d.key));

    const lockKeyList = Array.from(uniqueLockKeys);
    const lockSnapEntries = await Promise.all(
      lockKeyList.map(async (key) => {
        const snap = await tx.get(doc(db, UNIDADES_ACTIVAS_COLLECTION, key));
        return {
          key,
          exists: snap.exists(),
          data: snap.exists() ? (snap.data() as UnidadActivaLockDoc) : undefined,
        };
      })
    );
    const lockSnapByKey = new Map(lockSnapEntries.map((e) => [e.key, e]));

    // Discover and read any peerLockKeys linked on existing lock docs (handles IMEI1 <-> IMEI2 even if input only had one IMEI)
    const missingPeerKeys = new Set<string>();
    lockSnapEntries.forEach((entry) => {
      entry.data?.peerLockKeys?.forEach((peerKey) => {
        if (!lockSnapByKey.has(peerKey)) {
          missingPeerKeys.add(peerKey);
        }
      });
    });
    if (missingPeerKeys.size > 0) {
      const peerEntries = await Promise.all(
        Array.from(missingPeerKeys).map(async (key) => {
          const snap = await tx.get(doc(db, UNIDADES_ACTIVAS_COLLECTION, key));
          return {
            key,
            exists: snap.exists(),
            data: snap.exists() ? (snap.data() as UnidadActivaLockDoc) : undefined,
          };
        })
      );
      peerEntries.forEach((e) => lockSnapByKey.set(e.key, e));
    }

    // Consume across candidate lots respecting exact lot availability, lock status, & multi-unit protection
    let remaining = requestedQty;
    let totalCostDeducted = 0;
    let zeroCostUnitsDeducted = 0;
    const consumedLots: Array<{
      ingresoId: string;
      lot: IngresoItem;
      qtyConsumed: number;
      nextAvail: number;
      unitCost: number;
      lockKeysToMarkSalida: string[];
    }> = [];

    for (let i = 0; i < candidateLots.length && remaining > 0; i++) {
      const lot = candidateLots[i];
      const lotAvail =
        typeof lot.cantidadDisponible === 'number' && Number.isFinite(lot.cantidadDisponible)
          ? Math.max(0, Math.round(lot.cantidadDisponible))
          : Math.max(1, Math.round(Number(lot.cantidad) || 1));

      if (lotAvail <= 0) continue;

      const descriptors = lotLockKeysMap.get(lot.id) || [];
      // Expand with any discovered peerLockKeys belonging to the same physical unit
      const expandedKeys = new Set<string>(descriptors.map((d) => d.key));
      descriptors.forEach((d) => {
        const snap = lockSnapByKey.get(d.key);
        snap?.data?.peerLockKeys?.forEach((pk) => expandedKeys.add(pk));
      });

      const unitLockSnaps = Array.from(expandedKeys).map(
        (k) => lockSnapByKey.get(k) || { key: k, exists: false, data: undefined }
      );

      const lockValidation = validateDualImeiLockStateForSale({
        lotIngresoId: lot.id,
        lockSnapshots: unitLockSnaps,
        requireActiveLockWhenInitialized: isEtapa2Ready && descriptors.length > 0,
      });

      if (!lockValidation.ok) {
        if (isFifoAutoSelection) {
          // On FIFO auto-selection, skip stale historical lots or already-sold units and continue to next valid lot
          continue;
        }
        throw new Error(lockValidation.error);
      }

      const consume = Math.min(lotAvail, remaining);
      const nextAvail = lotAvail - consume;
      const unitCost = Math.max(0, Number(lot.precioCompra) || 0);

      consumedLots.push({
        ingresoId: lot.id,
        lot,
        qtyConsumed: consume,
        nextAvail,
        unitCost,
        lockKeysToMarkSalida: nextAvail === 0 ? Array.from(expandedKeys) : [],
      });

      totalCostDeducted += consume * unitCost;
      if (unitCost <= 0) zeroCostUnitsDeducted += consume;
      remaining -= consume;
    }

    if (remaining > 0) {
      throw new Error(
        `UNIDAD YA DESPACHADA POR OTRO USUARIO: No quedan suficientes unidades DISPONIBLES en los lotes seleccionados para ${salida.sku} (faltan ${remaining}).`
      );
    }

    // All validations passed -> perform atomic writes
    const primaryLot = consumedLots[0];
    const resolvedUnitCost =
      requestedQty > 0 ? roundMoney(totalCostDeducted / requestedQty) : primaryLot.unitCost;

    tx.set(
      salRef,
      stripUndefinedFields({
        ...salida,
        cantidad: requestedQty,
        ingresoId: primaryLot.ingresoId,
        unidadId: `unit-${primaryLot.ingresoId}`,
        precioCompra: resolvedUnitCost,
        costoUnitarioLote: primaryLot.unitCost,
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    for (let i = 0; i < consumedLots.length; i++) {
      const c = consumedLots[i];
      // Multi-unit protection: ONLY mark 'SALIDA' when cantidadDisponible reaches 0
      tx.set(
        doc(db, 'ingresos', c.ingresoId),
        {
          cantidadDisponible: c.nextAvail,
          estadoUnidad: c.nextAvail > 0 ? 'DISPONIBLE' : 'SALIDA',
          updatedAt: nowIso,
        },
        { merge: true }
      );

      for (let k = 0; k < c.lockKeysToMarkSalida.length; k++) {
        const lockKey = c.lockKeysToMarkSalida[k];
        tx.set(
          doc(db, UNIDADES_ACTIVAS_COLLECTION, lockKey),
          {
            estado: 'SALIDA',
            salidaId: salida.id,
            updatedAt: nowIso,
            updatedBy: actorName,
          },
          { merge: true }
        );
      }
    }

    const prevPeps = Math.max(0, Number(skuData.valorStockPeps) || 0);
    const prevZeroUnits = Math.max(0, Math.round(Number(skuData.unidadesSinCosto) || 0));

    tx.set(
      skuRef,
      {
        stockActual: Math.max(0, currentSkuStock - requestedQty),
        valorStockPeps: roundMoney(Math.max(0, prevPeps - totalCostDeducted)),
        unidadesSinCosto: Math.max(0, prevZeroUnits - zeroCostUnitsDeducted),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const shardId = stageShardDeltaInTransaction(
      tx,
      db,
      salida.id,
      {
        salidasMonto: roundMoney(totalCostDeducted),
        salidasUnidades: requestedQty,
      },
      shardCount
    );

    return {
      alreadyApplied: false,
      resolvedTotalCost: roundMoney(totalCostDeducted),
      consumedLots: consumedLots.map((c) => ({
        ingresoId: c.ingresoId,
        qtyConsumed: c.qtyConsumed,
        unitCost: c.unitCost,
      })),
      shardId,
    };
  });
}

/**
 * Atomic rollback transaction for deleting a Salida (restores exact origin lot, stock, PEPS, dual-IMEI locks & shard).
 */
export async function executeSafeDeleteSalidaTransaction(
  db: Firestore,
  params: {
    salida: SalidaItem;
    skuDocId: string;
    actorName: string;
    shardCount?: number;
  }
): Promise<{ restored: boolean; shardId: string | null }> {
  const { salida, skuDocId, actorName, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const salRef = doc(db, 'salidas', salida.id);
  const skuRef = doc(db, 'skus', skuDocId);
  const hasOriginLot = Boolean(salida.ingresoId && !salida.ingresoId.startsWith('synth-dev-'));
  const lotRef = hasOriginLot ? doc(db, 'ingresos', salida.ingresoId!) : null;
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, salSnap, skuSnap, lotSnap] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(salRef),
      tx.get(skuRef),
      lotRef ? tx.get(lotRef) : Promise.resolve(null),
    ]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (!salSnap.exists()) {
      return { restored: false, shardId: null };
    }

    const salData = salSnap.data() as SalidaItem;
    const qty = Math.max(1, Math.round(Number(salData.cantidad) || 1));
    const lotData = lotSnap && lotSnap.exists() ? (lotSnap.data() as IngresoItem) : null;
    const restoredUnitCost = Math.max(
      0,
      Number(lotData?.precioCompra ?? salData.costoUnitarioLote ?? salData.precioCompra) || 0
    );

    tx.delete(salRef);

    if (lotRef && lotData) {
      const prevAvail =
        typeof lotData.cantidadDisponible === 'number' && Number.isFinite(lotData.cantidadDisponible)
          ? Math.max(0, Math.round(lotData.cantidadDisponible))
          : lotData.estadoUnidad === 'DISPONIBLE'
          ? Math.max(1, Math.round(Number(lotData.cantidad) || 1))
          : 0;
      const maxCap = Math.max(1, Math.round(Number(lotData.cantidad) || 1));
      const nextAvail = Math.min(maxCap, prevAvail + qty);

      tx.set(
        lotRef,
        {
          cantidadDisponible: nextAvail,
          estadoUnidad: 'DISPONIBLE',
          updatedAt: nowIso,
        },
        { merge: true }
      );

      const restoredLocks = buildUnidadActivaLockDocsForUnit({
        ingresoId: lotRef.id,
        sku: lotData.sku,
        serie: lotData.serie,
        imei1: lotData.imei1,
        imei2: lotData.imei2,
        tipoControl: lotData.tipoControl,
        estado: 'DISPONIBLE',
        updatedAt: nowIso,
        updatedBy: actorName,
      });

      restoredLocks.forEach((lockDoc) => {
        tx.set(doc(db, UNIDADES_ACTIVAS_COLLECTION, lockDoc.id), stripUndefinedFields(lockDoc));
      });
    }

    if (skuSnap.exists()) {
      const skuData = skuSnap.data() as SKUItem;
      const prevStock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
      const prevPeps = Math.max(0, Number(skuData.valorStockPeps) || 0);
      const prevZeroUnits = Math.max(0, Math.round(Number(skuData.unidadesSinCosto) || 0));

      tx.set(
        skuRef,
        {
          stockActual: prevStock + qty,
          valorStockPeps: roundMoney(prevPeps + qty * restoredUnitCost),
          unidadesSinCosto: prevZeroUnits + (restoredUnitCost <= 0 ? qty : 0),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    const shardId = stageShardDeltaInTransaction(
      tx,
      db,
      salida.id,
      {
        salidasMonto: -roundMoney(qty * restoredUnitCost),
        salidasUnidades: -qty,
      },
      shardCount
    );

    return { restored: true, shardId };
  });
}

/**
 * Atomic transaction for accepting a return into stock (`ing-dev-{devId}`) at original purchase cost.
 */
export async function executeSafeDevolucionAStockTransaction(
  db: Firestore,
  params: {
    devolucion: DevolucionItem;
    ingresoFromDevolucion: IngresoItem;
    skuDocId: string;
    actorName: string;
    shardCount?: number;
  }
): Promise<{ alreadyApplied: boolean; shardId: string | null }> {
  const {
    devolucion,
    ingresoFromDevolucion,
    skuDocId,
    actorName,
    shardCount = DASHBOARD_SHARD_COUNT,
  } = params;

  if (devolucion.condicionProducto === 'DAÑADO') {
    throw new Error('Una devolución en condición DAÑADO no puede ingresar al stock disponible.');
  }

  const dashboardRef = getDashboardBaseDocRef(db);
  const ingRef = doc(db, 'ingresos', ingresoFromDevolucion.id);
  const devRef = doc(db, 'devoluciones', devolucion.id);
  const skuRef = doc(db, 'skus', skuDocId);
  const unitCost = Math.max(0, Number(ingresoFromDevolucion.precioCompra) || 0);
  const nowIso = new Date().toISOString();

  const lockDocs = buildUnidadActivaLockDocsForUnit({
    ingresoId: ingresoFromDevolucion.id,
    sku: ingresoFromDevolucion.sku,
    serie: ingresoFromDevolucion.serie,
    imei1: ingresoFromDevolucion.imei1,
    imei2: ingresoFromDevolucion.imei2,
    tipoControl: ingresoFromDevolucion.tipoControl,
    estado: 'DISPONIBLE',
    updatedAt: nowIso,
    updatedBy: actorName,
  });

  return runTransaction(db, async (tx) => {
    const [dashSnap, ingSnap, skuSnap] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(ingRef),
      tx.get(skuRef),
    ]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (ingSnap.exists()) {
      return { alreadyApplied: true, shardId: null };
    }

    tx.set(
      ingRef,
      stripUndefinedFields({
        ...ingresoFromDevolucion,
        cantidad: 1,
        cantidadDisponible: 1,
        estadoUnidad: 'DISPONIBLE',
        esDevolucion: true,
        devolucionId: devolucion.id,
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    tx.set(
      devRef,
      {
        estadoApelacion: 'ACEPTADO',
        dictamen: 'ACEPTADO',
        sumarStock: true,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (skuSnap.exists()) {
      const skuData = skuSnap.data() as SKUItem;
      const prevStock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
      const prevPeps = Math.max(0, Number(skuData.valorStockPeps) || 0);
      const prevZeroUnits = Math.max(0, Math.round(Number(skuData.unidadesSinCosto) || 0));
      tx.set(
        skuRef,
        {
          stockActual: prevStock + 1,
          valorStockPeps: roundMoney(prevPeps + unitCost),
          unidadesSinCosto: prevZeroUnits + (unitCost <= 0 ? 1 : 0),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    lockDocs.forEach((lockDoc) => {
      tx.set(doc(db, UNIDADES_ACTIVAS_COLLECTION, lockDoc.id), stripUndefinedFields(lockDoc));
    });

    const shardId = stageShardDeltaInTransaction(
      tx,
      db,
      ingresoFromDevolucion.id,
      {
        ingresosMonto: roundMoney(unitCost),
        ingresosUnidades: 1,
      },
      shardCount
    );

    return { alreadyApplied: false, shardId };
  });
}

/**
 * Atomic Ingreso edit transaction respecting historical PEPS rules:
 * - Verifies maintenanceWriteLock server-side inside transaction
 * - Blocks reducing `cantidad` below already-consumed units
 * - Revalues `valorStockPeps` ONLY on remaining `cantidadDisponible` units (never silently distorts closed historical sales)
 */
export async function executeSafeEditIngresoTransaction(
  db: Firestore,
  params: {
    ingresoId: string;
    updatedData: Partial<IngresoItem>;
    skuDocId: string;
    shardCount?: number;
  }
): Promise<{
  consumedUnitsAffected: number;
  requiresHistoricalCostReview: boolean;
  shardId: string | null;
}> {
  const { ingresoId, updatedData, skuDocId, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const ingRef = doc(db, 'ingresos', ingresoId);
  const skuRef = doc(db, 'skus', skuDocId);
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, ingSnap, skuSnap] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(ingRef),
      tx.get(skuRef),
    ]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (!ingSnap.exists()) {
      throw new Error(`El ingreso ${ingresoId} no existe.`);
    }

    const current = ingSnap.data() as IngresoItem;
    const prevQty = Math.max(1, Math.round(Number(current.cantidad) || 1));
    const prevAvail =
      typeof current.cantidadDisponible === 'number' && Number.isFinite(current.cantidadDisponible)
        ? Math.max(0, Math.round(current.cantidadDisponible))
        : current.estadoUnidad === 'DISPONIBLE'
        ? prevQty
        : 0;
    const consumedUnits = Math.max(0, prevQty - prevAvail);

    const nextQty =
      updatedData.cantidad !== undefined
        ? Math.max(1, Math.round(Number(updatedData.cantidad) || 1))
        : prevQty;

    if (nextQty < consumedUnits) {
      throw new Error(
        `No se puede reducir la cantidad a ${nextQty} porque ya se despacharon ${consumedUnits} unidad(es) de este lote.`
      );
    }

    const prevCost = Math.max(0, Number(current.precioCompra) || 0);
    const nextCost =
      updatedData.precioCompra !== undefined
        ? Math.max(0, Number(updatedData.precioCompra) || 0)
        : prevCost;

    const nextAvail = nextQty - consumedUnits;
    const qtyDelta = nextQty - prevQty;
    const pepsDelta = roundMoney(nextAvail * nextCost - prevAvail * prevCost);
    const prevZeroAvail = prevCost <= 0 ? prevAvail : 0;
    const nextZeroAvail = nextCost <= 0 ? nextAvail : 0;
    const zeroDelta = nextZeroAvail - prevZeroAvail;
    const historicalIngMontoDelta = roundMoney(nextQty * nextCost - prevQty * prevCost);

    const { ownerId: _ignoredOwnerId, ...safeIngresoUpdate } = updatedData as Record<string, any>;
    tx.set(
      ingRef,
      stripUndefinedFields({
        ...safeIngresoUpdate,
        cantidad: nextQty,
        cantidadDisponible: nextAvail,
        estadoUnidad: nextAvail > 0 ? 'DISPONIBLE' : 'SALIDA',
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    if (skuSnap.exists() && (qtyDelta !== 0 || Math.abs(pepsDelta) > 0.0001 || zeroDelta !== 0)) {
      const skuData = skuSnap.data() as SKUItem;
      const prevSkuStock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
      const prevSkuPeps = Math.max(0, Number(skuData.valorStockPeps) || 0);
      const prevSkuZero = Math.max(0, Math.round(Number(skuData.unidadesSinCosto) || 0));

      tx.set(
        skuRef,
        {
          stockActual: Math.max(0, prevSkuStock + qtyDelta),
          valorStockPeps: roundMoney(Math.max(0, prevSkuPeps + pepsDelta)),
          unidadesSinCosto: Math.max(0, prevSkuZero + zeroDelta),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    const shardId = stageShardDeltaInTransaction(
      tx,
      db,
      ingresoId,
      {
        ingresosMonto: historicalIngMontoDelta,
        ingresosUnidades: qtyDelta,
      },
      shardCount
    );

    return {
      consumedUnitsAffected: consumedUnits,
      requiresHistoricalCostReview: consumedUnits > 0 && Math.abs(nextCost - prevCost) > 0.0001,
      shardId,
    };
  });
}

/**
 * Pure validator that detects duplicate IMEI1/IMEI2, duplicate SERIE (independently of tipoControl),
 * and duplicate ingresoIds inside a bulk intake or bulk dispatch batch BEFORE committing any write.
 */
export const validateBulkBatchDuplicates = (
  items: Array<{
    sku?: string;
    serie?: string;
    imei1?: string;
    imei2?: string;
    ingresoId?: string;
    tipoControl?: TipoControlSerieImei;
  }>
): {
  ok: boolean;
  duplicateLockKeys: Array<{ key: string; firstRow: number; duplicateRow: number; tipo: 'IMEI' | 'SERIE' }>;
  duplicateIngresoIds: Array<{ ingresoId: string; firstRow: number; duplicateRow: number }>;
} => {
  const seenKeys = new Map<string, { row: number; tipo: 'IMEI' | 'SERIE' }>();
  const seenIngresos = new Map<string, number>();
  const duplicateLockKeys: Array<{ key: string; firstRow: number; duplicateRow: number; tipo: 'IMEI' | 'SERIE' }> = [];
  const duplicateIngresoIds: Array<{ ingresoId: string; firstRow: number; duplicateRow: number }> = [];

  items.forEach((item, idx) => {
    const row = idx + 1;
    if (item.ingresoId) {
      const prevRow = seenIngresos.get(item.ingresoId);
      if (prevRow !== undefined) {
        duplicateIngresoIds.push({ ingresoId: item.ingresoId, firstRow: prevRow, duplicateRow: row });
      } else {
        seenIngresos.set(item.ingresoId, row);
      }
    }
    const keys = buildUnitLockKeys({
      sku: item.sku,
      serie: item.serie,
      imei1: item.imei1,
      imei2: item.imei2,
      tipoControl: item.tipoControl,
    });
    for (const k of keys) {
      const prev = seenKeys.get(k.key);
      if (prev) {
        duplicateLockKeys.push({ key: k.key, firstRow: prev.row, duplicateRow: row, tipo: k.tipo });
      } else {
        seenKeys.set(k.key, { row, tipo: k.tipo });
      }
    }
  });

  return {
    ok: duplicateLockKeys.length === 0 && duplicateIngresoIds.length === 0,
    duplicateLockKeys,
    duplicateIngresoIds,
  };
};

/**
 * Atomic Delete Ingreso transaction (post-READY):
 * - Enforces maintenanceWriteLock server-side
 * - Rejects deleting lots that have already been sold / partially consumed
 * - Removes associated `unidades_activas` lock docs (IMEI1+IMEI2 or SERIE)
 * - Decrements `skus.stockActual`, `valorStockPeps`, `unidadesSinCosto`
 * - Updates distributed historical counters (`ingresosMonto`, `ingresosUnidades`)
 */
export async function executeSafeDeleteIngresoTransaction(
  db: Firestore,
  params: {
    ingresoId: string;
    skuDocId?: string;
    shardCount?: number;
  }
): Promise<{ deleted: boolean; shardId: string | null }> {
  const { ingresoId, skuDocId, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const ingRef = doc(db, 'ingresos', ingresoId);
  const skuRef = skuDocId ? doc(db, 'skus', skuDocId) : null;
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, ingSnap, skuSnap] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(ingRef),
      skuRef ? tx.get(skuRef) : Promise.resolve(null),
    ]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (!ingSnap.exists()) {
      return { deleted: false, shardId: null };
    }

    const current = ingSnap.data() as IngresoItem;
    const qty = Math.max(1, Math.round(Number(current.cantidad) || 1));
    const avail =
      typeof current.cantidadDisponible === 'number' && Number.isFinite(current.cantidadDisponible)
        ? Math.max(0, Math.round(current.cantidadDisponible))
        : current.estadoUnidad === 'DISPONIBLE'
        ? qty
        : 0;

    if (current.estadoUnidad === 'SALIDA' || avail < qty) {
      throw new Error(
        `No se puede eliminar el ingreso ${ingresoId} porque ya tiene unidades despachadas (${qty - avail}/${qty}). Anule primero la salida correspondiente.`
      );
    }

    const lockKeys = buildUnitLockKeys({
      sku: current.sku,
      serie: current.serie,
      imei1: current.imei1,
      imei2: current.imei2,
      tipoControl: current.tipoControl,
    });
    const lockSnaps = await Promise.all(
      lockKeys.map((lk) => tx.get(doc(db, UNIDADES_ACTIVAS_COLLECTION, lk.key)))
    );

    const unitCost = Math.max(0, Number(current.precioCompra) || 0);
    const totalCost = roundMoney(unitCost * qty);
    const zeroDelta = unitCost <= 0 ? qty : 0;

    tx.delete(ingRef);

    lockKeys.forEach((lk, idx) => {
      const snap = lockSnaps[idx];
      if (snap.exists()) {
        const data = snap.data() as UnidadActivaLockDoc;
        if (data.ingresoId === ingresoId && !data.isDuplicateSerieConflict) {
          tx.delete(doc(db, UNIDADES_ACTIVAS_COLLECTION, lk.key));
        }
      }
    });

    if (skuRef && skuSnap && skuSnap.exists()) {
      const skuData = skuSnap.data() as SKUItem;
      const prevStock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
      const prevPeps = Math.max(0, Number(skuData.valorStockPeps) || 0);
      const prevZero = Math.max(0, Math.round(Number(skuData.unidadesSinCosto) || 0));
      tx.set(
        skuRef,
        {
          stockActual: Math.max(0, prevStock - qty),
          valorStockPeps: roundMoney(Math.max(0, prevPeps - totalCost)),
          unidadesSinCosto: Math.max(0, prevZero - zeroDelta),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    const shardId = stageShardDeltaInTransaction(
      tx,
      db,
      ingresoId,
      {
        ingresosMonto: -totalCost,
        ingresosUnidades: -qty,
      },
      shardCount
    );

    return { deleted: true, shardId };
  });
}

/**
 * Atomic Update Salida transaction (post-READY):
 * - Enforces maintenanceWriteLock server-side
 * - Prevents changing `sku`, `ingresoId`, or `cantidad` directly (must delete & re-issue sale to preserve PEPS & locks)
 * - Adjusts historical `salidasMonto` shard delta if `precioCompra` is updated
 */
export async function executeSafeUpdateSalidaTransaction(
  db: Firestore,
  params: {
    salidaId: string;
    updatedData: Partial<SalidaItem>;
    ownerId: string;
    shardCount?: number;
  }
): Promise<{ updated: boolean; shardId: string | null }> {
  const { salidaId, updatedData, ownerId, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const salRef = doc(db, 'salidas', salidaId);
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, salSnap] = await Promise.all([tx.get(dashboardRef), tx.get(salRef)]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (!salSnap.exists()) {
      throw new Error(`La salida ${salidaId} no existe.`);
    }

    const current = salSnap.data() as SalidaItem;
    const normStr = (v?: string) => (v || '').trim().toUpperCase();
    if (
      (updatedData.sku !== undefined && normStr(updatedData.sku) !== normStr(current.sku)) ||
      (updatedData.ingresoId !== undefined && updatedData.ingresoId !== current.ingresoId) ||
      (updatedData.serie !== undefined && normStr(updatedData.serie) !== normStr(current.serie)) ||
      (updatedData.imei1 !== undefined && normStr(updatedData.imei1) !== normStr(current.imei1)) ||
      (updatedData.imei2 !== undefined && normStr(updatedData.imei2) !== normStr(current.imei2)) ||
      (updatedData.cantidad !== undefined &&
        Math.max(1, Math.round(Number(updatedData.cantidad) || 1)) !==
          Math.max(1, Math.round(Number(current.cantidad) || 1)))
    ) {
      throw new Error(
        'No se puede alterar SKU, lote vinculado, serie/IMEI o cantidad de una salida cerrada. Anule la salida y registre una nueva para preservar el método PEPS y los bloqueos.'
      );
    }

    const qty = Math.max(1, Math.round(Number(current.cantidad) || 1));
    const prevCost = Math.max(0, Number(current.precioCompra) || 0);
    const nextCost =
      updatedData.precioCompra !== undefined
        ? Math.max(0, Number(updatedData.precioCompra) || 0)
        : prevCost;
    const costDelta = roundMoney((nextCost - prevCost) * qty);

    const { ownerId: _ignoredSalidaOwnerId, ...safeSalidaUpdate } = updatedData as Record<string, any>;
    tx.set(
      salRef,
      stripUndefinedFields({
        ...safeSalidaUpdate,
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    let shardId: string | null = null;
    if (Math.abs(costDelta) > 0.0001) {
      shardId = stageShardDeltaInTransaction(
        tx,
        db,
        salidaId,
        { salidasMonto: costDelta },
        shardCount
      );
    }

    return { updated: true, shardId };
  });
}

/**
 * Atomic Create SKU transaction (post-READY):
 * - Enforces maintenanceWriteLock server-side
 * - Initializes `stockActual: 0`, `valorStockPeps: 0`, `unidadesSinCosto: 0` cleanly
 */
export async function executeSafeCreateSkuTransaction(
  db: Firestore,
  params: { skuItem: SKUItem; ownerId: string }
): Promise<{ created: boolean }> {
  const { skuItem, ownerId } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const skuRef = doc(db, 'skus', skuItem.id);
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, existingSnap] = await Promise.all([tx.get(dashboardRef), tx.get(skuRef)]);
    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }
    if (existingSnap.exists()) {
      return { created: false };
    }
    tx.set(
      skuRef,
      stripUndefinedFields({
        ...skuItem,
        ownerId,
        stockActual: 0,
        valorStockPeps: 0,
        unidadesSinCosto: 0,
        stockReconciledAt: nowIso,
        updatedAt: nowIso,
      })
    );
    return { created: true };
  });
}

/**
 * Atomic Update SKU metadata transaction (post-READY):
 * - Enforces maintenanceWriteLock server-side
 * - Strips direct overrides to denormalized PEPS fields (`stockActual`, `valorStockPeps`, `unidadesSinCosto`)
 */
export async function executeSafeUpdateSkuTransaction(
  db: Firestore,
  params: { skuDocId: string; patch: Partial<SKUItem>; ownerId: string }
): Promise<{ updated: boolean }> {
  const { skuDocId, patch, ownerId } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const skuRef = doc(db, 'skus', skuDocId);
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, existingSnap] = await Promise.all([tx.get(dashboardRef), tx.get(skuRef)]);
    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }
    if (!existingSnap.exists()) {
      throw new Error(`El SKU ${skuDocId} no existe.`);
    }
    const { ownerId: _ignoredSkuOwnerId, ...cleanSkuPatch } = patch as Record<string, any>;
    const safePatch: Record<string, any> = { ...cleanSkuPatch, updatedAt: nowIso };
    delete safePatch.stockActual;
    delete safePatch.valorStockPeps;
    delete safePatch.unidadesSinCosto;
    delete safePatch.stockReconciledAt;

    tx.set(skuRef, stripUndefinedFields(safePatch), { merge: true });
    return { updated: true };
  });
}

/**
 * Atomic Delete SKU transaction (post-READY):
 * - Enforces maintenanceWriteLock server-side
 * - Blocks deleting any SKU that still holds stock (`stockActual > 0` or `valorStockPeps > 0`)
 */
export async function executeSafeDeleteSkuTransaction(
  db: Firestore,
  params: { skuDocId: string }
): Promise<{ deleted: boolean }> {
  const { skuDocId } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const skuRef = doc(db, 'skus', skuDocId);

  return runTransaction(db, async (tx) => {
    const [dashSnap, existingSnap] = await Promise.all([tx.get(dashboardRef), tx.get(skuRef)]);
    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }
    if (!existingSnap.exists()) {
      return { deleted: false };
    }
    const skuData = existingSnap.data() as SKUItem;
    const stock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
    const peps = Math.max(0, Number(skuData.valorStockPeps) || 0);
    if (stock > 0 || peps > 0) {
      throw new Error(
        `No se puede eliminar el SKU ${skuData.sku} porque aún tiene ${stock} unidad(es) en stock (PEPS S/ ${peps.toFixed(2)}).`
      );
    }
    tx.delete(skuRef);
    return { deleted: true };
  });
}

/**
 * Atomic Delete Devolucion transaction (post-READY):
 * - Enforces maintenanceWriteLock server-side
 * - If a linked `ing-{devId}` exists, verifies it was not already sold, removes its lock(s),
 *   decrements `skus` stock/PEPS, and updates distributed historical counters atomically.
 */
export async function executeSafeDeleteDevolucionTransaction(
  db: Firestore,
  params: {
    devolucionId: string;
    skuDocId?: string;
    shardCount?: number;
  }
): Promise<{ deleted: boolean; deletedLinkedIngreso: boolean; shardId: string | null }> {
  const { devolucionId, skuDocId, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dashboardRef = getDashboardBaseDocRef(db);
  const devRef = doc(db, 'devoluciones', devolucionId);
  const linkedIngId = `ing-${devolucionId}`;
  const linkedIngRef = doc(db, 'ingresos', linkedIngId);
  const skuRef = skuDocId ? doc(db, 'skus', skuDocId) : null;
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const [dashSnap, devSnap, ingSnap, skuSnap] = await Promise.all([
      tx.get(dashboardRef),
      tx.get(devRef),
      tx.get(linkedIngRef),
      skuRef ? tx.get(skuRef) : Promise.resolve(null),
    ]);

    const lockCheck = validateMaintenanceWriteLockState(
      dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
    );
    if (!lockCheck.allowed) {
      throw new Error(lockCheck.reason);
    }

    if (!devSnap.exists()) {
      return { deleted: false, deletedLinkedIngreso: false, shardId: null };
    }

    let deletedLinkedIngreso = false;
    let shardId: string | null = null;

    if (ingSnap.exists()) {
      const ingData = ingSnap.data() as IngresoItem;
      const qty = Math.max(1, Math.round(Number(ingData.cantidad) || 1));
      const avail =
        typeof ingData.cantidadDisponible === 'number' && Number.isFinite(ingData.cantidadDisponible)
          ? Math.max(0, Math.round(ingData.cantidadDisponible))
          : ingData.estadoUnidad === 'DISPONIBLE'
          ? qty
          : 0;
      if (ingData.estadoUnidad === 'SALIDA' || avail < qty) {
        throw new Error(
          `No se puede eliminar la devolución ${devolucionId} porque su ingreso vinculado (${linkedIngId}) ya fue despachado.`
        );
      }

      const lockKeys = buildUnitLockKeys({
        sku: ingData.sku,
        serie: ingData.serie,
        imei1: ingData.imei1,
        imei2: ingData.imei2,
        tipoControl: ingData.tipoControl,
      });
      const lockSnaps = await Promise.all(
        lockKeys.map((lk) => tx.get(doc(db, UNIDADES_ACTIVAS_COLLECTION, lk.key)))
      );

      const unitCost = Math.max(0, Number(ingData.precioCompra) || 0);
      const totalCost = roundMoney(unitCost * qty);
      const zeroDelta = unitCost <= 0 ? qty : 0;

      tx.delete(linkedIngRef);
      deletedLinkedIngreso = true;

      lockKeys.forEach((lk, idx) => {
        const snap = lockSnaps[idx];
        if (snap.exists()) {
          const data = snap.data() as UnidadActivaLockDoc;
          if (data.ingresoId === linkedIngId && !data.isDuplicateSerieConflict) {
            tx.delete(doc(db, UNIDADES_ACTIVAS_COLLECTION, lk.key));
          }
        }
      });

      if (skuRef && skuSnap && skuSnap.exists()) {
        const skuData = skuSnap.data() as SKUItem;
        const prevStock = Math.max(0, Math.round(Number(skuData.stockActual) || 0));
        const prevPeps = Math.max(0, Number(skuData.valorStockPeps) || 0);
        const prevZero = Math.max(0, Math.round(Number(skuData.unidadesSinCosto) || 0));
        tx.set(
          skuRef,
          {
            stockActual: Math.max(0, prevStock - qty),
            valorStockPeps: roundMoney(Math.max(0, prevPeps - totalCost)),
            unidadesSinCosto: Math.max(0, prevZero - zeroDelta),
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      shardId = stageShardDeltaInTransaction(
        tx,
        db,
        linkedIngId,
        { ingresosMonto: -totalCost, ingresosUnidades: -qty },
        shardCount
      );
    }

    tx.delete(devRef);
    return { deleted: true, deletedLinkedIngreso, shardId };
  });
}

/**
 * Atomic Bulk Ingresos orchestrator (post-READY):
 * - Rejects intra-batch duplicate IMEIs/series before any write
 * - Creates any missing SKUs atomically (`executeSafeCreateSkuTransaction`)
 * - Commits every intake item via `executeSafeIngresoTransaction` (enforcing `maintenanceWriteLock`,
 *   creating `unidades_activas` locks, updating `skus` PEPS fields, and updating shards).
 */
export async function executeSafeBulkIngresosTransaction(
  db: Firestore,
  params: {
    items: Array<{ ingreso: IngresoItem; skuDocId: string }>;
    newSkus?: SKUItem[];
    ownerId: string;
    actorName: string;
    shardCount?: number;
  }
): Promise<{
  committedItems: IngresoItem[];
  errors: string[];
}> {
  const { items, newSkus = [], ownerId, actorName, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dupCheck = validateBulkBatchDuplicates(items.map((x) => x.ingreso));
  if (!dupCheck.ok) {
    const msgs = dupCheck.duplicateLockKeys.map(
      (d) => `Fila ${d.duplicateRow}: ${d.tipo} duplicado dentro del mismo lote (ya aparece en fila ${d.firstRow}, clave ${d.key}).`
    );
    return { committedItems: [], errors: msgs };
  }

  const errors: string[] = [];
  const committedItems: IngresoItem[] = [];

  for (const newSku of newSkus) {
    try {
      await executeSafeCreateSkuTransaction(db, { skuItem: newSku, ownerId });
    } catch (err: any) {
      errors.push(`Error creando SKU ${newSku.sku}: ${err?.message || String(err)}`);
      if (String(err?.message || '').includes('MANTENIMIENTO_ACTIVO')) {
        return { committedItems, errors };
      }
    }
  }

  for (let i = 0; i < items.length; i++) {
    const { ingreso, skuDocId } = items[i];
    try {
      await executeSafeIngresoTransaction(db, {
        ingreso,
        skuDocId,
        actorName,
        shardCount,
      });
      committedItems.push(ingreso);
    } catch (err: any) {
      const msg = err?.message || String(err);
      errors.push(`Fila ${i + 1} (${ingreso.sku}): ${msg}`);
      if (msg.includes('MANTENIMIENTO_ACTIVO')) {
        break;
      }
    }
  }

  return { committedItems, errors };
}

/**
 * Atomic Bulk Salidas orchestrator (post-READY):
 * - Rejects intra-batch duplicate IMEIs/series/ingresoIds before any write
 * - Commits every sale via `executeSafeSalidaTransaction` (enforcing `maintenanceWriteLock`,
 *   locking dual-IMEI / SERIE atomically, consuming PEPS lots, updating `skus` and shards)
 * - Writes `despachos_masivos` summary inside a `maintenanceWriteLock`-checked transaction only for committed sales
 */
export async function executeSafeBulkSalidasTransaction(
  db: Firestore,
  params: {
    items: Array<{ salida: SalidaItem; skuDocId: string; targetIngresoIds: string[] }>;
    masterDoc?: DespachoMasivoRecord | null;
    ownerId: string;
    actorName: string;
    shardCount?: number;
  }
): Promise<{
  committedSalidas: SalidaItem[];
  committedIngresoIds: string[];
  errors: string[];
}> {
  const { items, masterDoc, ownerId, actorName, shardCount = DASHBOARD_SHARD_COUNT } = params;
  const dupCheck = validateBulkBatchDuplicates(items.map((x) => x.salida));
  if (!dupCheck.ok) {
    const msgs = [
      ...dupCheck.duplicateLockKeys.map(
        (d) => `Fila ${d.duplicateRow}: ${d.tipo} duplicado dentro del despacho (ya aparece en fila ${d.firstRow}, clave ${d.key}).`
      ),
      ...dupCheck.duplicateIngresoIds.map(
        (d) => `Fila ${d.duplicateRow}: Unidad ${d.ingresoId} seleccionada dos veces (ya aparece en fila ${d.firstRow}).`
      ),
    ];
    return { committedSalidas: [], committedIngresoIds: [], errors: msgs };
  }

  const errors: string[] = [];
  const committedSalidas: SalidaItem[] = [];
  const committedIngresoIds: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const { salida, skuDocId, targetIngresoIds } = items[i];
    try {
      const res = await executeSafeSalidaTransaction(db, {
        salida,
        skuDocId,
        targetIngresoIds,
        actorName,
        shardCount,
      });
      committedSalidas.push({
        ...salida,
        precioCompra: res.consumedLots[0]?.unitCost ?? res.resolvedTotalCost,
        ingresoId: res.consumedLots[0]?.ingresoId || salida.ingresoId,
      });
      res.consumedLots.forEach((l) => committedIngresoIds.push(l.ingresoId));
    } catch (err: any) {
      const msg = err?.message || String(err);
      errors.push(`Fila ${i + 1} (${salida.sku}): ${msg}`);
      if (msg.includes('MANTENIMIENTO_ACTIVO')) {
        break;
      }
    }
  }

  if (masterDoc && committedSalidas.length > 0) {
    const dashboardRef = getDashboardBaseDocRef(db);
    const masterRef = doc(db, 'despachos_masivos', masterDoc.id);
    await runTransaction(db, async (tx) => {
      const dashSnap = await tx.get(dashboardRef);
      const lockCheck = validateMaintenanceWriteLockState(
        dashSnap.exists() ? (dashSnap.data() as DashboardBaseDoc) : null
      );
      if (!lockCheck.allowed) {
        throw new Error(lockCheck.reason);
      }
      tx.set(
        masterRef,
        stripUndefinedFields({
          ...masterDoc,
          ownerId,
          totalUnidades: committedSalidas.length,
        }),
        { merge: true }
      );
    });
  }

  return { committedSalidas, committedIngresoIds, errors };
}

