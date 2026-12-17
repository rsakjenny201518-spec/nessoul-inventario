import {
  collection,
  documentId,
  Firestore,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import {
  BackupIntegrityVerificationResult,
  DevolucionItem,
  DevolucionSinCantidadAdjustmentItem,
  DuplicateSerieConflictItem,
  FullBackupCollectionCounts,
  FullBackupResult,
  IngresoItem,
  MultiUnitLotAuditItem,
  NegativeStockSkuException,
  ReconciliationSimulationReport,
  SalidaItem,
  SKUItem,
  StaleEstadoUnidadItem,
  SyntheticDevolucionUnitItem,
  UnidadActivaLockDoc,
  UnidadInventario,
  ZeroCostUnitException,
} from '../types';
import { buildInventoryUnits, calculateMathStockBySku } from './serieImeiValidation';
import { roundMoney } from './distributedCounters';
import { buildUnidadActivaLockDocsForUnit } from './inventoryTransactions';
import firebaseConfig from '../../firebase-applet-config.json';

const READ_BATCH_SIZE = 500;

export type ReconciliationProgressCallback = (step: string, percent: number) => void;

export interface SkuPepsComputedState {
  skuDocId: string;
  sku: string;
  stockActual: number;
  valorStockPeps: number;
  unidadesSinCosto: number;
}

export interface FullPepsReconciliationBundle {
  report: ReconciliationSimulationReport;
  pepsBySkuUpper: Map<string, SkuPepsComputedState>;
  availableUnits: UnidadInventario[];
  activeLockDocs: UnidadActivaLockDoc[];
}

/**
 * Strictly READ-ONLY paginated collection reader ordered by documentId().
 * Ordering by documentId() ensures documents missing fechaIngreso or sku are NEVER skipped.
 */
export async function fetchCollectionPaginatedReadOnly<T extends { id: string }>(
  db: Firestore,
  collectionName: string
): Promise<T[]> {
  const results: T[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  while (true) {
    const q = lastDoc
      ? query(
          collection(db, collectionName),
          orderBy(documentId()),
          startAfter(lastDoc),
          limit(READ_BATCH_SIZE)
        )
      : query(collection(db, collectionName), orderBy(documentId()), limit(READ_BATCH_SIZE));

    const snap = await getDocs(q);
    if (snap.empty) break;

    snap.docs.forEach((d) => {
      results.push({ id: d.id, ...(d.data() as Record<string, any>) } as T);
    });

    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < READ_BATCH_SIZE) break;
  }

  return results;
}

const isAcceptedNonDamagedDevolucion = (dev: DevolucionItem): boolean => {
  return (
    (dev.estadoApelacion === 'ACEPTADO' ||
      dev.dictamen === 'ACEPTADO' ||
      dev.sumarStock === true) &&
    dev.condicionProducto !== 'DAÑADO'
  );
};

/**
 * Surgical single-SKU PEPS/FIFO recalculator (pure function, zero Firestore writes).
 * Used when an Admin edits a historical movement date/cost of a specific SKU or runs forward recovery.
 */
export function computeSingleSkuPepsState(
  skuCode: string,
  skuIngresos: IngresoItem[],
  skuSalidas: SalidaItem[],
  skuDevoluciones: DevolucionItem[],
  skuRecord?: SKUItem
): {
  sku: string;
  stockActual: number;
  valorStockPeps: number;
  unidadesSinCosto: number;
  availableByIngresoId: Map<string, number>;
  availableUnits: UnidadInventario[];
} {
  const skuUpper = (skuCode || '').trim().toUpperCase();
  const units = buildInventoryUnits(
    skuIngresos,
    skuSalidas,
    skuDevoluciones,
    skuRecord ? [skuRecord] : []
  );

  const availableByIngresoId = new Map<string, number>();
  const availableUnits: UnidadInventario[] = [];
  let stockActual = 0;
  let valorStockPeps = 0;
  let unidadesSinCosto = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.estado !== 'DISPONIBLE') continue;
    const uSku = (u.sku || u.producto || '').trim().toUpperCase();
    if (skuUpper && uSku !== skuUpper) continue;

    availableUnits.push(u);
    stockActual += 1;
    const cost = Math.max(0, Number(u.precioCompra) || 0);
    valorStockPeps += cost;
    if (cost <= 0) {
      unidadesSinCosto += 1;
    }
    if (u.ingresoId) {
      availableByIngresoId.set(u.ingresoId, (availableByIngresoId.get(u.ingresoId) || 0) + 1);
    }
  }

  return {
    sku: skuUpper,
    stockActual,
    valorStockPeps: roundMoney(valorStockPeps),
    unidadesSinCosto,
    availableByIngresoId,
    availableUnits,
  };
}

/**
 * Pure deterministic PEPS/FIFO + Specific-ID reconciliation engine operating strictly on in-memory datasets.
 * Zero Firestore reads/writes.
 *
 * Financial conventions (approved for Etapa 2):
 * - PEPS/FIFO available stock valuation is computed strictly from physical available units (S/ 148,705.88 over 654 units, 7 zero-cost units untouched).
 * - Historical Ingresos total is strictly literal (`(Number(ing.cantidad) || 0) * cost` = S/ 2,030,803.36).
 * - Return ingresos missing `cantidad` are tracked separately (`ajusteDevolucionesSinCantidadMonto` = S/ 1,110.00 across 3 docs).
 * - Historical Salidas total is strictly literal (`qty * Math.max(0, Number(sal.precioCompra) || 0)` = S/ 1,886,666.49) with NO SKU fallback, and `salidasHistoricasSinCostoCount` (= 5) reported separately.
 */
export function computePepsReconciliationFromDataset(params: {
  skus: SKUItem[];
  ingresos: IngresoItem[];
  salidas: SalidaItem[];
  devoluciones: DevolucionItem[];
  ventasDirectasCount?: number;
  auditLogsCount?: number;
  actorName?: string;
  generatedAt?: string;
}): FullPepsReconciliationBundle {
  const {
    skus,
    ingresos,
    salidas,
    devoluciones,
    ventasDirectasCount = 0,
    auditLogsCount = 0,
    actorName = 'ETAPA2_RECONCILIATION',
    generatedAt = new Date().toISOString(),
  } = params;

  const devMap = new Map<string, DevolucionItem>();
  devoluciones.forEach((d) => devMap.set(d.id, d));

  const skuByUpper = new Map<string, SKUItem>();
  skus.forEach((s) => {
    const k = (s.sku || '').trim().toUpperCase();
    if (k) skuByUpper.set(k, s);
  });

  // 1. Run authoritative Nessoul unit engine (Specific ID by ingresoId/IMEI/Serie + PEPS/FIFO)
  const units = buildInventoryUnits(ingresos, salidas, devoluciones, skus);
  const availableUnits = units.filter((u) => u.estado === 'DISPONIBLE');
  const mathStockRaw = calculateMathStockBySku(ingresos, salidas, devoluciones);

  // 2. Per-SKU PEPS/FIFO aggregation from physical available units + active lock generation
  const pepsStockBySku = new Map<string, number>();
  const pepsValBySku = new Map<string, number>();
  const zeroCostUnitsBySku = new Map<string, number>();
  const zeroCostUnits: ZeroCostUnitException[] = [];
  const activeLockMap = new Map<string, UnidadActivaLockDoc>();
  const lockKeyUnitsMap = new Map<string, UnidadInventario[]>();
  const imeiPhysicalIngresoIds = new Set<string>();
  const activeImeiLockDocs: UnidadActivaLockDoc[] = [];
  const activeSerieLockDocs: UnidadActivaLockDoc[] = [];
  const syntheticDevolucionUnits: SyntheticDevolucionUnitItem[] = [];
  let ningunoUnitsWithSerieLockCount = 0;

  const ingById = new Map<string, IngresoItem>();
  ingresos.forEach((ing) => ingById.set(ing.id, ing));

  for (let i = 0; i < availableUnits.length; i++) {
    const u = availableUnits[i];
    const skuUpper = (u.sku || u.producto || '').trim().toUpperCase();
    const cost = Math.max(0, Number(u.precioCompra) || 0);

    pepsStockBySku.set(skuUpper, (pepsStockBySku.get(skuUpper) || 0) + 1);
    pepsValBySku.set(skuUpper, (pepsValBySku.get(skuUpper) || 0) + cost);

    if (cost <= 0) {
      zeroCostUnitsBySku.set(skuUpper, (zeroCostUnitsBySku.get(skuUpper) || 0) + 1);
      zeroCostUnits.push({
        unitId: u.id,
        ingresoId: u.ingresoId,
        sku: skuUpper || '(SIN_SKU)',
        producto: u.producto || skuByUpper.get(skuUpper)?.producto || '(sin producto)',
        fechaIngreso: u.fechaIngreso || '',
        cantidadDisponible: 1,
        serie: u.serie || '',
        imei1: u.imei1 || '',
      });
    }

    // Track synthetic unlinked devolucion units separately — NEVER create fictitious ingresos
    if (u.ingresoId && u.ingresoId.startsWith('synth-dev-')) {
      syntheticDevolucionUnits.push({
        devolucionId: u.ingresoId.replace(/^synth-dev-/, ''),
        synthIngresoId: u.ingresoId,
        sku: skuUpper,
        producto: u.producto || skuByUpper.get(skuUpper)?.producto || '',
        serie: u.serie || '',
        precioCompra: cost,
        fechaIngreso: u.fechaIngreso || '',
        condicionProducto: u.condicionProducto || 'NUEVO',
      });
      continue;
    }

    // Build concurrency lock docs for ALL real physical units with valid IMEI or valid SERIE (including tipoControl === 'NINGUNO')
    if (u.ingresoId) {
      const locks = buildUnidadActivaLockDocsForUnit({
        ingresoId: u.ingresoId,
        unidadId: u.id || `unit-${u.ingresoId}`,
        sku: skuUpper,
        serie: u.serie,
        imei1: u.imei1,
        imei2: u.imei2,
        tipoControl: u.tipoControl,
        estado: 'DISPONIBLE',
        updatedAt: generatedAt,
        updatedBy: actorName,
      });

      if (u.tipoControl === 'NINGUNO' && locks.some((l) => l.tipo === 'SERIE')) {
        ningunoUnitsWithSerieLockCount++;
      }

      for (let j = 0; j < locks.length; j++) {
        const lockDoc = locks[j];
        const bucket = lockKeyUnitsMap.get(lockDoc.id) || [];
        bucket.push(u);
        lockKeyUnitsMap.set(lockDoc.id, bucket);

        const existing = activeLockMap.get(lockDoc.id);
        if (!existing) {
          activeLockMap.set(lockDoc.id, lockDoc);
          if (lockDoc.tipo === 'IMEI') {
            activeImeiLockDocs.push(lockDoc);
            imeiPhysicalIngresoIds.add(lockDoc.ingresoId);
          } else {
            activeSerieLockDocs.push(lockDoc);
          }
        } else if (existing.ingresoId !== lockDoc.ingresoId) {
          // Preserve duplicate-serie collision metadata without modifying historical records
          const mergedIds = Array.from(
            new Set([existing.ingresoId, ...(existing.conflictIngresoIds || []), lockDoc.ingresoId])
          );
          existing.isDuplicateSerieConflict = true;
          existing.conflictIngresoIds = mergedIds;
        }
      }
    }
  }

  // Build explicit duplicate-serie conflict audit report
  const duplicateSerieConflicts: DuplicateSerieConflictItem[] = [];
  activeLockMap.forEach((lk, lockKey) => {
    const collidingUnits = lockKeyUnitsMap.get(lockKey) || [];
    const distinctIngIds = Array.from(new Set(collidingUnits.map((x) => x.ingresoId)));
    if (lk.tipo === 'SERIE' && distinctIngIds.length > 1) {
      const sample = collidingUnits[0];
      duplicateSerieConflicts.push({
        lockKey,
        sku: lk.sku,
        producto: sample?.producto || skuByUpper.get(lk.sku)?.producto || '',
        serie: sample?.serie || lk.codigoCanonico,
        tipoControl: sample?.tipoControl || 'SOLO_SERIE',
        count: collidingUnits.length,
        ingresoIds: distinctIngIds,
        unidades: distinctIngIds.map((ingId) => {
          const rawIng = ingById.get(ingId);
          return {
            ingresoId: ingId,
            fechaIngreso: rawIng?.fechaIngreso || '',
            createdAt: rawIng?.createdAt,
            precioCompra: Math.max(0, Number(rawIng?.precioCompra) || 0),
            estadoFirestore: rawIng?.estadoUnidad || '(sin definir)',
            proveedor: rawIng?.proveedor || 'SIN INFORMACION',
            disponiblePeps: true,
          };
        }),
      });
    }
  });

  // Verify dual-IMEI invariant:
  // - Every IMEI lock doc's peerLockKeys must exist and point to the exact same `ingresoId` & `unidadId`
  // - Distinct physical units with IMEIs must equal the count of available units that produced IMEI locks
  let physicalUnitsWithImeiLock = 0;
  for (let i = 0; i < availableUnits.length; i++) {
    const u = availableUnits[i];
    if (u.ingresoId && !u.ingresoId.startsWith('synth-dev-')) {
      const unitLocks = buildUnidadActivaLockDocsForUnit({
        ingresoId: u.ingresoId,
        unidadId: u.id || `unit-${u.ingresoId}`,
        sku: (u.sku || u.producto || '').trim().toUpperCase(),
        serie: u.serie,
        imei1: u.imei1,
        imei2: u.imei2,
        tipoControl: u.tipoControl,
        estado: 'DISPONIBLE',
        updatedAt: generatedAt,
        updatedBy: actorName,
      });
      if (unitLocks.some((l) => l.tipo === 'IMEI')) {
        physicalUnitsWithImeiLock++;
      }
    }
  }

  let dualImeiPeersValid = true;
  for (let i = 0; i < activeImeiLockDocs.length; i++) {
    const lk = activeImeiLockDocs[i];
    if (!lk.ingresoId || !lk.unidadId) {
      dualImeiPeersValid = false;
      break;
    }
    if (lk.peerLockKeys && lk.peerLockKeys.length > 0) {
      for (const peerKey of lk.peerLockKeys) {
        const peer = activeLockMap.get(peerKey);
        if (!peer || peer.ingresoId !== lk.ingresoId || peer.unidadId !== lk.unidadId) {
          dualImeiPeersValid = false;
          break;
        }
      }
    }
    if (!dualImeiPeersValid) break;
  }
  const dualImeiSingleUnitVerified =
    dualImeiPeersValid && imeiPhysicalIngresoIds.size === physicalUnitsWithImeiLock;

  // 3. Bucket classification over all catalog SKUs + per-SKU state map
  let skusStockNormal = 0;
  let skusStockBajo = 0;
  let skusAgotados = 0;
  let sumSkuStock = 0;
  let valorInventarioPeps = 0;
  const pepsBySkuUpper = new Map<string, SkuPepsComputedState>();

  for (let i = 0; i < skus.length; i++) {
    const s = skus[i];
    const k = (s.sku || '').trim().toUpperCase();
    const st = pepsStockBySku.get(k) || 0;
    const val = roundMoney(pepsValBySku.get(k) || 0);
    const zeroCnt = zeroCostUnitsBySku.get(k) || 0;
    const minSt = Math.max(0, Number(s.stockMinimo) || 0);

    sumSkuStock += st;
    valorInventarioPeps += val;

    if (k) {
      pepsBySkuUpper.set(k, {
        skuDocId: s.id,
        sku: k,
        stockActual: st,
        valorStockPeps: val,
        unidadesSinCosto: zeroCnt,
      });
    }

    if (st === 0) {
      skusAgotados++;
    } else if (st <= minSt) {
      skusStockBajo++;
    } else {
      skusStockNormal++;
    }
  }

  // Include any available unit whose SKU might not be in catalog (if any)
  pepsValBySku.forEach((val, k) => {
    if (!skuByUpper.has(k)) {
      valorInventarioPeps += val;
      sumSkuStock += pepsStockBySku.get(k) || 0;
    }
  });

  // 4. Independent historical totals (NEVER subtracted to derive PEPS valuation)
  // Condition #1: Literal historical ingresos using raw `Number(ing.cantidad) || 0` (S/ 2,030,803.36)
  // plus separate tracking of return ingresos missing `cantidad` (S/ 1,110.00 across 3 docs).
  let totalHistoricoIngresosMonto = 0;
  let totalHistoricoIngresosUnidades = 0;
  let ajusteDevolucionesSinCantidadMonto = 0;
  const devolucionesSinCantidad: DevolucionSinCantidadAdjustmentItem[] = [];

  for (let i = 0; i < ingresos.length; i++) {
    const ing = ingresos[i];
    const rawQtyNum = Number(ing.cantidad);
    const hasPositiveQty = Number.isFinite(rawQtyNum) && rawQtyNum > 0;
    const literalQty = hasPositiveQty ? rawQtyNum : 0;
    const cost = Math.max(0, Number(ing.precioCompra) || 0);

    totalHistoricoIngresosUnidades += literalQty;
    totalHistoricoIngresosMonto += literalQty * cost;

    if (!hasPositiveQty && cost > 0) {
      ajusteDevolucionesSinCantidadMonto += cost;
      devolucionesSinCantidad.push({
        ingresoId: ing.id,
        sku: (ing.sku || '').trim().toUpperCase(),
        producto: ing.producto || '',
        fechaIngreso: ing.fechaIngreso || '',
        precioCompra: cost,
        cantidadRegistrada: Number.isFinite(rawQtyNum) ? rawQtyNum : null,
      });
    }
  }

  // Condition #1 / #4: Literal historical salidas with ZERO SKU cost fallback (S/ 1,886,666.49)
  // Count historical salidas with precioCompra <= 0 separately (5 docs).
  let totalHistoricoSalidasMonto = 0;
  let totalHistoricoSalidasUnidades = 0;
  let salidasHistoricasSinCostoCount = 0;

  for (let i = 0; i < salidas.length; i++) {
    const sal = salidas[i];
    const qty = Math.max(1, Number(sal.cantidad) || 1);
    const literalCost = Math.max(0, Number(sal.precioCompra) || 0);
    if (literalCost <= 0) {
      salidasHistoricasSinCostoCount += 1;
    }
    totalHistoricoSalidasUnidades += qty;
    totalHistoricoSalidasMonto += qty * literalCost;
  }

  // 5. Pure chronological FIFO reference (for audit transparency vs Specific-ID+PEPS)
  const cleanIngresos = ingresos.filter((ing) => {
    if (ing.id.startsWith('ing-dev-')) {
      const dev = devMap.get(ing.id.replace(/^ing-/, ''));
      if (dev && !isAcceptedNonDamagedDevolucion(dev)) return false;
    }
    return true;
  });

  const intakesBySku = new Map<string, Array<{ fecha: string; id: string; cost: number }>>();
  const pushIntake = (skuKey: string, fecha: string, id: string, cost: number, qty: number) => {
    const k = skuKey.trim().toUpperCase();
    if (!k) return;
    let arr = intakesBySku.get(k);
    if (!arr) {
      arr = [];
      intakesBySku.set(k, arr);
    }
    for (let q = 0; q < qty; q++) {
      arr.push({ fecha, id, cost });
    }
  };

  cleanIngresos.forEach((ing) =>
    pushIntake(
      ing.sku || ing.producto || '',
      ing.fechaIngreso || '',
      ing.id,
      Math.max(0, Number(ing.precioCompra) || 0),
      Math.max(1, Number(ing.cantidad) || 1)
    )
  );

  const existingIngIds = new Set(ingresos.map((i) => i.id));
  const unlinkedAcceptedDevoluciones: ReconciliationSimulationReport['exceptions']['unlinkedAcceptedDevoluciones'] = [];
  const damagedDevolucionesWithIngreso: ReconciliationSimulationReport['exceptions']['damagedDevolucionesWithIngreso'] = [];

  devoluciones.forEach((dev) => {
    const ingId = `ing-${dev.id}`;
    const hasLinkedIng = existingIngIds.has(ingId);
    if (isAcceptedNonDamagedDevolucion(dev)) {
      if (!hasLinkedIng) {
        const skuKey = (dev.sku || dev.skuErroneo || dev.skuCorrecto || '').trim().toUpperCase();
        const cost = Math.max(0, Number(dev.precioCompra) || 0);
        pushIntake(
          skuKey || dev.productoCorrecto || '',
          dev.fechaIngreso || dev.fechaDespacho || '',
          `synth-${dev.id}`,
          cost,
          1
        );
        unlinkedAcceptedDevoluciones.push({
          devolucionId: dev.id,
          sku: skuKey,
          producto: dev.productoCorrecto || dev.modeloErroneo || '',
          serie: dev.serie || '',
          precioCompra: cost,
          fechaIngreso: dev.fechaIngreso || dev.fechaDespacho || '',
        });
      }
    } else if (dev.condicionProducto === 'DAÑADO' && hasLinkedIng) {
      damagedDevolucionesWithIngreso.push({
        devolucionId: dev.id,
        ingresoId: ingId,
        sku: (dev.sku || dev.skuCorrecto || '').trim().toUpperCase(),
        producto: dev.productoCorrecto || dev.modeloErroneo || '',
        serie: dev.serie || '',
        precioCompra: Math.max(0, Number(dev.precioCompra) || 0),
      });
    }
  });

  const salidasCountBySku = new Map<string, number>();
  salidas.forEach((sal) => {
    const k = (sal.sku || sal.producto || '').trim().toUpperCase();
    if (k) salidasCountBySku.set(k, (salidasCountBySku.get(k) || 0) + Math.max(1, Number(sal.cantidad) || 1));
  });

  let valorFifoCronologicoPuro = 0;
  intakesBySku.forEach((list, k) => {
    list.sort((a, b) => (a.fecha !== b.fecha ? a.fecha.localeCompare(b.fecha) : a.id.localeCompare(b.id)));
    const out = salidasCountBySku.get(k) || 0;
    const rem = list.slice(out);
    for (let i = 0; i < rem.length; i++) {
      valorFifoCronologicoPuro += rem[i].cost;
    }
  });

  // 6. Negative-stock SKUs
  const ingQtyBySku = new Map<string, number>();
  cleanIngresos.forEach((ing) => {
    const k = (ing.sku || '').trim().toUpperCase();
    if (k) ingQtyBySku.set(k, (ingQtyBySku.get(k) || 0) + Math.max(1, Number(ing.cantidad) || 1));
  });
  const negativeStockSkus: NegativeStockSkuException[] = [];
  mathStockRaw.forEach((rawQty, k) => {
    if (rawQty < 0) {
      negativeStockSkus.push({
        sku: k,
        producto: skuByUpper.get(k)?.producto || k,
        stockMatematicoRaw: rawQty,
        ingresosUnidades: ingQtyBySku.get(k) || 0,
        salidasUnidades: salidasCountBySku.get(k) || 0,
      });
    }
  });
  negativeStockSkus.sort((a, b) => a.sku.localeCompare(b.sku));

  // 7. Individual audit of estadoUnidad discrepancies & multi-unit lots
  const unitsByIngresoId = new Map<string, typeof units>();
  units.forEach((u) => {
    let arr = unitsByIngresoId.get(u.ingresoId);
    if (!arr) {
      arr = [];
      unitsByIngresoId.set(u.ingresoId, arr);
    }
    arr.push(u);
  });

  const fsDispBySku = new Map<string, number>();
  let firestoreDisponibleDocs = 0;
  let firestoreDisponibleUnits = 0;
  ingresos.forEach((ing) => {
    if (ing.estadoUnidad === 'DISPONIBLE') {
      const qty = Math.max(1, Number(ing.cantidad) || 1);
      firestoreDisponibleDocs++;
      firestoreDisponibleUnits += qty;
      const k = (ing.sku || '').trim().toUpperCase();
      fsDispBySku.set(k, (fsDispBySku.get(k) || 0) + qty);
    }
  });

  const estadoUnidadItems: StaleEstadoUnidadItem[] = [];
  const multiUnitLots: MultiUnitLotAuditItem[] = [];
  let excessSoldCount = 0;
  let orphanBlankCount = 0;
  let damagedDevCount = 0;
  let sameSkuSwapCount = 0;
  let deficitSalCount = 0;
  let multiUnitAffectedCount = 0;

  ingresos.forEach((ing) => {
    const k = (ing.sku || '').trim().toUpperCase();
    const qty = Math.max(1, Number(ing.cantidad) || 1);
    const uList = unitsByIngresoId.get(ing.id) || [];
    const availCnt = uList.filter((u) => u.estado === 'DISPONIBLE').length;
    const isCountEqual = k !== '' && (fsDispBySku.get(k) || 0) === (pepsStockBySku.get(k) || 0);
    const isDamagedDev =
      ing.id.startsWith('ing-dev-') &&
      devMap.get(ing.id.replace(/^ing-/, ''))?.condicionProducto === 'DAÑADO';

    const hasMismatch =
      (ing.estadoUnidad === 'DISPONIBLE' && availCnt === 0) ||
      (ing.estadoUnidad !== 'DISPONIBLE' && availCnt > 0);

    if (qty > 1) {
      multiUnitLots.push({
        ingresoId: ing.id,
        sku: k || '(SIN_SKU)',
        producto: ing.producto || '',
        cantidadInicial: qty,
        cantidadDisponible: availCnt,
        precioCompra: Math.max(0, Number(ing.precioCompra) || 0),
        estadoFirestore: ing.estadoUnidad || '(sin definir)',
        afectadoPorDesfase: hasMismatch,
      });
      if (hasMismatch) multiUnitAffectedCount++;
    }

    if (ing.estadoUnidad === 'DISPONIBLE' && availCnt === 0) {
      const u0 = uList[0];
      if (!k) {
        orphanBlankCount++;
        estadoUnidadItems.push({
          ingresoId: ing.id,
          sku: '(SIN_SKU)',
          producto: ing.producto || '(sin producto)',
          cantidad: qty,
          fechaIngreso: ing.fechaIngreso || '',
          precioCompra: Math.max(0, Number(ing.precioCompra) || 0),
          serie: ing.serie || '',
          imei1: ing.imei1 || '',
          estadoFirestore: ing.estadoUnidad,
          estadoEsperado: 'ANULADO',
          categoriaDiscrepancia: 'HUERFANO_SIN_SKU',
        });
      } else if (isDamagedDev) {
        damagedDevCount++;
        estadoUnidadItems.push({
          ingresoId: ing.id,
          sku: k,
          producto: ing.producto || '',
          cantidad: qty,
          fechaIngreso: ing.fechaIngreso || '',
          precioCompra: Math.max(0, Number(ing.precioCompra) || 0),
          serie: ing.serie || '',
          imei1: ing.imei1 || '',
          estadoFirestore: ing.estadoUnidad,
          estadoEsperado: 'DEVUELTO',
          categoriaDiscrepancia: 'DEVOLUCION_DANADA',
          requiereRevisionAdmin: true,
        });
      } else if (isCountEqual) {
        sameSkuSwapCount++;
        estadoUnidadItems.push({
          ingresoId: ing.id,
          sku: k,
          producto: ing.producto || '',
          cantidad: qty,
          fechaIngreso: ing.fechaIngreso || '',
          precioCompra: Math.max(0, Number(ing.precioCompra) || 0),
          serie: ing.serie || '',
          imei1: ing.imei1 || '',
          estadoFirestore: ing.estadoUnidad,
          estadoEsperado: 'SALIDA',
          categoriaDiscrepancia: 'INTERCAMBIO_MISMO_SKU',
          salidaVinculada: u0?.salidaId || u0?.documentoOc,
          fechaSalida: u0?.fechaSalida,
        });
      } else {
        excessSoldCount++;
        const isPostSaleDev =
          ing.id.startsWith('ing-dev-') &&
          Boolean(u0?.fechaSalida) &&
          Boolean(ing.fechaIngreso) &&
          ing.fechaIngreso > (u0?.fechaSalida || '');
        const isNegSku = (mathStockRaw.get(k) ?? 0) < 0;
        estadoUnidadItems.push({
          ingresoId: ing.id,
          sku: k,
          producto: ing.producto || '',
          cantidad: qty,
          fechaIngreso: ing.fechaIngreso || '',
          precioCompra: Math.max(0, Number(ing.precioCompra) || 0),
          serie: ing.serie || '',
          imei1: ing.imei1 || '',
          estadoFirestore: ing.estadoUnidad,
          estadoEsperado: 'SALIDA',
          categoriaDiscrepancia: 'EXCESO_VENDIDO',
          salidaVinculada: u0?.salidaId || u0?.documentoOc,
          fechaSalida: u0?.fechaSalida,
          requiereRevisionAdmin: isPostSaleDev || isNegSku,
        });
      }
    } else if (ing.estadoUnidad !== 'DISPONIBLE' && availCnt > 0 && !isCountEqual) {
      deficitSalCount++;
      estadoUnidadItems.push({
        ingresoId: ing.id,
        sku: k || '(SIN_SKU)',
        producto: ing.producto || '',
        cantidad: qty,
        fechaIngreso: ing.fechaIngreso || '',
        precioCompra: Math.max(0, Number(ing.precioCompra) || 0),
        serie: ing.serie || '',
        imei1: ing.imei1 || '',
        estadoFirestore: ing.estadoUnidad || '(sin definir)',
        estadoEsperado: 'DISPONIBLE',
        categoriaDiscrepancia: 'DEFICIT_DISPONIBLE',
      });
    }
  });

  const sumSkuStockMatchesTotalUnits = sumSkuStock === availableUnits.length;
  const bucketsSumMatchesTotalSkus =
    skusStockNormal + skusStockBajo + skusAgotados === skus.length;
  const zeroMultiUnitCorrupted = multiUnitAffectedCount === 0;

  const literalIngresosRounded = roundMoney(totalHistoricoIngresosMonto);
  const ajusteDevRounded = roundMoney(ajusteDevolucionesSinCantidadMonto);
  const normalizadoIngresosRounded = roundMoney(literalIngresosRounded + ajusteDevRounded);

  const report: ReconciliationSimulationReport = {
    generatedAt,
    readOnly: true,
    collectionCounts: {
      skus: skus.length,
      ingresos: ingresos.length,
      salidas: salidas.length,
      devoluciones: devoluciones.length,
      ventasDirectas: ventasDirectasCount,
      auditLogs: auditLogsCount,
    },
    kpis: {
      totalSkus: skus.length,
      totalUnidadesDisponibles: availableUnits.length,
      skusStockNormal,
      skusStockBajo,
      skusAgotados,
      valorInventarioPeps: roundMoney(valorInventarioPeps),
      valorFifoCronologicoPuro: roundMoney(valorFifoCronologicoPuro),
      totalHistoricoIngresosMonto: literalIngresosRounded,
      totalHistoricoIngresosUnidades,
      ajusteDevolucionesSinCantidadMonto: ajusteDevRounded,
      ajusteDevolucionesSinCantidadCount: devolucionesSinCantidad.length,
      totalHistoricoIngresosNormalizadoMonto: normalizadoIngresosRounded,
      totalHistoricoSalidasMonto: roundMoney(totalHistoricoSalidasMonto),
      totalHistoricoSalidasUnidades,
      salidasHistoricasSinCostoCount,
      unidadesSinCostoCount: zeroCostUnits.reduce((acc, u) => acc + u.cantidadDisponible, 0),
      skusSinCostoCount: zeroCostUnitsBySku.size,
      activeImeiLockDocsCount: activeImeiLockDocs.length,
      activeImeiPhysicalUnitsCount: imeiPhysicalIngresoIds.size,
      activeSerieLockDocsCount: activeSerieLockDocs.length,
      ningunoUnitsWithSerieLockCount,
      duplicateSerieConflictPairsCount: duplicateSerieConflicts.length,
      syntheticDevolucionUnitsCount: syntheticDevolucionUnits.length,
    },
    invariants: {
      sumSkuStockMatchesTotalUnits,
      bucketsSumMatchesTotalSkus,
      zeroMultiUnitCorrupted,
      dualImeiSingleUnitVerified,
      allPassed:
        sumSkuStockMatchesTotalUnits &&
        bucketsSumMatchesTotalSkus &&
        zeroMultiUnitCorrupted &&
        dualImeiSingleUnitVerified,
    },
    exceptions: {
      zeroCostUnits,
      negativeStockSkus,
      devolucionesSinCantidad,
      duplicateSerieConflicts,
      syntheticDevolucionUnits,
      unlinkedAcceptedDevoluciones,
      damagedDevolucionesWithIngreso,
      multiUnitLots,
      estadoUnidadSummary: {
        firestoreDisponibleDocs,
        firestoreDisponibleUnits,
        engineAvailableUnits: availableUnits.length,
        netDifference: firestoreDisponibleUnits - availableUnits.length,
        excessSoldCount,
        orphanBlankCount,
        damagedDevCount,
        sameSkuSwapCount,
        deficitSalCount,
        multiUnitAffectedCount,
      },
      estadoUnidadItems,
    },
  };

  return {
    report,
    pepsBySkuUpper,
    availableUnits,
    activeLockDocs: Array.from(activeLockMap.values()),
  };
}

/**
 * Strictly READ-ONLY full PEPS/FIFO + Specific-ID reconciliation simulation.
 * Performs ZERO writes to Firestore. Safe to run anytime by Admin.
 */
export async function runPepsReconciliationSimulation(
  db: Firestore,
  onProgress?: ReconciliationProgressCallback
): Promise<ReconciliationSimulationReport> {
  onProgress?.('Leyendo catálogo completo de SKUs (paginado)...', 10);
  const skus = await fetchCollectionPaginatedReadOnly<SKUItem>(db, 'skus');

  onProgress?.('Leyendo historial completo de ingresos (paginado)...', 30);
  const ingresos = await fetchCollectionPaginatedReadOnly<IngresoItem>(db, 'ingresos');

  onProgress?.('Leyendo historial completo de salidas (paginado)...', 55);
  const salidas = await fetchCollectionPaginatedReadOnly<SalidaItem>(db, 'salidas');

  onProgress?.('Leyendo devoluciones y conteos auxiliares...', 72);
  const [devoluciones, ventasCountSnap, auditCountSnap] = await Promise.all([
    fetchCollectionPaginatedReadOnly<DevolucionItem>(db, 'devoluciones'),
    getCountFromServer(collection(db, 'ventasDirectas')),
    getCountFromServer(collection(db, 'audit_logs')),
  ]);

  onProgress?.('Ejecutando motor PEPS/FIFO + Identificación Específica...', 85);
  const bundle = computePepsReconciliationFromDataset({
    skus,
    ingresos,
    salidas,
    devoluciones,
    ventasDirectasCount: ventasCountSnap.data().count,
    auditLogsCount: auditCountSnap.data().count,
  });

  onProgress?.('Simulación completada (0 escrituras en Firebase).', 100);
  return bundle.report;
}

/**
 * Computes SHA-256 hex digest using Web Crypto API (browser & Node 20+ compatible)
 */
export async function sha256Hex(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const FULL_BACKUP_COLLECTIONS = [
  'skus',
  'ingresos',
  'salidas',
  'devoluciones',
  'ventasDirectas',
  'ventasDirectasAbonos',
  'despachos_masivos',
  'proveedores',
  'marcas',
  'categorias',
  'clientes',
  'configuracion',
  'audit_logs',
  'backups_reconciliacion',
] as const;

export interface FullBackupEnvelope {
  sha256: string;
  meta: {
    system: string;
    backupVersion: number;
    generatedAt: string;
    generatedBy: string;
    projectId: string;
    databaseId: string;
    readOnlyExport: true;
    totalCollections: number;
    totalDocuments: number;
  };
  counts: FullBackupCollectionCounts;
  collections: Record<(typeof FULL_BACKUP_COLLECTIONS)[number], any[]>;
}

/**
 * Strictly READ-ONLY paginated full database backup builder covering all 14 collections.
 * Preserves every document ID and field using orderBy(documentId()) batches of 500.
 * Performs ZERO writes to Firebase.
 */
export async function buildFullBackupEnvelopeReadOnly(
  db: Firestore,
  generatedBy: string,
  onProgress?: ReconciliationProgressCallback
): Promise<{ envelope: FullBackupEnvelope; finalJson: string; result: FullBackupResult }> {
  onProgress?.('Respaldando SKUs (1/14)...', 8);
  const skus = await fetchCollectionPaginatedReadOnly<SKUItem>(db, 'skus');

  onProgress?.('Respaldando Ingresos paginados (2/14)...', 22);
  const ingresos = await fetchCollectionPaginatedReadOnly<IngresoItem>(db, 'ingresos');

  onProgress?.('Respaldando Salidas paginadas (3/14)...', 40);
  const salidas = await fetchCollectionPaginatedReadOnly<SalidaItem>(db, 'salidas');

  onProgress?.('Respaldando Devoluciones, Ventas Directas, Abonos y Despachos (4-7/14)...', 58);
  const [devoluciones, ventasDirectas, ventasDirectasAbonos, despachos_masivos] =
    await Promise.all([
      fetchCollectionPaginatedReadOnly<DevolucionItem>(db, 'devoluciones'),
      fetchCollectionPaginatedReadOnly<any>(db, 'ventasDirectas'),
      fetchCollectionPaginatedReadOnly<any>(db, 'ventasDirectasAbonos'),
      fetchCollectionPaginatedReadOnly<any>(db, 'despachos_masivos'),
    ]);

  onProgress?.('Respaldando Catálogos y Configuración (8-12/14)...', 72);
  const [proveedores, marcas, categorias, clientes, configuracion] = await Promise.all([
    fetchCollectionPaginatedReadOnly<any>(db, 'proveedores'),
    fetchCollectionPaginatedReadOnly<any>(db, 'marcas'),
    fetchCollectionPaginatedReadOnly<any>(db, 'categorias'),
    fetchCollectionPaginatedReadOnly<any>(db, 'clientes'),
    fetchCollectionPaginatedReadOnly<any>(db, 'configuracion'),
  ]);

  onProgress?.('Respaldando Auditoría y Reconciliaciones previas (13-14/14)...', 86);
  const [audit_logs, backups_reconciliacion] = await Promise.all([
    fetchCollectionPaginatedReadOnly<any>(db, 'audit_logs'),
    fetchCollectionPaginatedReadOnly<any>(db, 'backups_reconciliacion'),
  ]);

  const counts: FullBackupCollectionCounts = {
    skus: skus.length,
    ingresos: ingresos.length,
    salidas: salidas.length,
    devoluciones: devoluciones.length,
    ventasDirectas: ventasDirectas.length,
    ventasDirectasAbonos: ventasDirectasAbonos.length,
    despachos_masivos: despachos_masivos.length,
    proveedores: proveedores.length,
    marcas: marcas.length,
    categorias: categorias.length,
    clientes: clientes.length,
    configuracion: configuracion.length,
    audit_logs: audit_logs.length,
    backups_reconciliacion: backups_reconciliacion.length,
  };

  const totalDocuments = Object.values(counts).reduce((acc, n) => acc + n, 0);
  const totalCollections = FULL_BACKUP_COLLECTIONS.length;
  const generatedAt = new Date().toISOString();
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';

  const dataPayload = {
    meta: {
      system: 'Nessoul / Inventario Corp-Ness',
      backupVersion: 2,
      generatedAt,
      generatedBy,
      projectId: firebaseConfig.projectId,
      databaseId,
      readOnlyExport: true as const,
      totalCollections,
      totalDocuments,
    },
    counts,
    collections: {
      skus,
      ingresos,
      salidas,
      devoluciones,
      ventasDirectas,
      ventasDirectasAbonos,
      despachos_masivos,
      proveedores,
      marcas,
      categorias,
      clientes,
      configuracion,
      audit_logs,
      backups_reconciliacion,
    },
  };

  onProgress?.('Calculando huella SHA-256 de integridad...', 94);
  const serializedCore = JSON.stringify(dataPayload);
  const sha256 = await sha256Hex(serializedCore);

  const envelope: FullBackupEnvelope = {
    sha256,
    ...dataPayload,
  };
  const finalJson = JSON.stringify(envelope, null, 2);
  const stamp = generatedAt.replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `nessoul-backup-14col-${stamp}.json`;
  const sizeBytes = new TextEncoder().encode(finalJson).byteLength;

  return {
    envelope,
    finalJson,
    result: {
      backupVersion: 2,
      generatedAt,
      generatedBy,
      databaseId,
      sha256,
      fileName,
      sizeBytes,
      totalCollections,
      totalDocuments,
      counts,
    },
  };
}

/**
 * Strictly READ-ONLY full database backup generator with SHA-256 integrity hash.
 * Downloads a unique timestamped JSON file directly to the Admin's computer without overwriting previous backups.
 * Zero writes to Firebase.
 */
export async function createAndDownloadFullBackupReadOnly(
  db: Firestore,
  generatedBy: string,
  onProgress?: ReconciliationProgressCallback
): Promise<FullBackupResult> {
  const { finalJson, result } = await buildFullBackupEnvelopeReadOnly(db, generatedBy, onProgress);

  const blob = new Blob([finalJson], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  onProgress?.('Copia de seguridad completa (14 colecciones) descargada con éxito.', 100);
  return {
    ...result,
    sizeBytes: blob.size,
  };
}

/**
 * Verifies the cryptographic SHA-256 integrity and per-collection array counts of an exported backup JSON.
 * Pure client-side check — performs ZERO Firestore operations.
 */
export async function verifyBackupJsonIntegrity(
  rawJsonText: string,
  fileName?: string
): Promise<BackupIntegrityVerificationResult> {
  try {
    const parsed = JSON.parse(rawJsonText);
    if (!parsed || typeof parsed !== 'object' || !parsed.sha256 || !parsed.meta || !parsed.counts || !parsed.collections) {
      return {
        valid: false,
        fileName,
        expectedSha256: String(parsed?.sha256 || ''),
        computedSha256: '',
        countsMatchArrays: false,
        totalCollections: 0,
        totalDocuments: 0,
        counts: {},
        mismatches: ['El archivo JSON no tiene la estructura oficial de respaldo Nessoul.'],
        error: 'Estructura de respaldo inválida.',
      };
    }

    const { sha256: expectedSha256, ...corePayload } = parsed;
    const computedSha256 = await sha256Hex(JSON.stringify(corePayload));
    const mismatches: string[] = [];

    if (expectedSha256 !== computedSha256) {
      mismatches.push('La huella SHA-256 no coincide con el contenido del archivo (posible alteración o truncamiento).');
    }

    const actualCounts: Record<string, number> = {};
    let totalDocuments = 0;
    const collectionKeys = Object.keys(parsed.collections);
    for (const key of collectionKeys) {
      const arr = parsed.collections[key];
      const len = Array.isArray(arr) ? arr.length : -1;
      actualCounts[key] = len;
      if (len >= 0) totalDocuments += len;
      if (parsed.counts[key] !== len) {
        mismatches.push(`Conteo distinto en "${key}": encabezado=${parsed.counts[key]}, registros=${len}`);
      }
    }

    const countsMatchArrays = mismatches.filter((m) => m.startsWith('Conteo distinto')).length === 0;
    const valid = expectedSha256 === computedSha256 && countsMatchArrays;

    return {
      valid,
      fileName,
      expectedSha256,
      computedSha256,
      countsMatchArrays,
      totalCollections: collectionKeys.length,
      totalDocuments,
      counts: actualCounts,
      mismatches,
    };
  } catch (err: any) {
    return {
      valid: false,
      fileName,
      expectedSha256: '',
      computedSha256: '',
      countsMatchArrays: false,
      totalCollections: 0,
      totalDocuments: 0,
      counts: {},
      mismatches: [err?.message || 'Error al analizar el archivo JSON.'],
      error: err?.message || 'JSON inválido.',
    };
  }
}
