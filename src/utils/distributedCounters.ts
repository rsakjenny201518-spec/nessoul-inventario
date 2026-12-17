import {
  collection,
  doc,
  increment,
  Firestore,
  Transaction,
  WriteBatch,
} from 'firebase/firestore';
import {
  DashboardBaseDoc,
  DashboardFinancialSummary,
  DashboardShardDoc,
  SKUItem,
} from '../types';

export const DASHBOARD_STATS_COLLECTION = 'estadisticas';
export const DASHBOARD_BASE_DOC_ID = 'dashboard';
export const ETAPA2_CHECKPOINT_DOC_ID = 'migracion_etapa2';
export const DASHBOARD_SHARDS_SUBCOLLECTION = 'shards';
export const DASHBOARD_SHARD_COUNT = 10;
export const DASHBOARD_SCHEMA_VERSION = 2;

export const roundMoney = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
};

/**
 * Deterministic shard selector (FNV-1a 32-bit hash modulo shardCount)
 * Distributes writes evenly across 10 shards to support 10+ ops/sec without contention.
 */
export const pickDashboardShardId = (
  seed: string,
  shardCount: number = DASHBOARD_SHARD_COUNT
): string => {
  const safeCount = Math.max(1, Math.floor(shardCount));
  let hash = 0x811c9dc5;
  const input = seed || `${Date.now()}-${Math.random()}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const index = (hash >>> 0) % safeCount;
  return String(index);
};

export const getDashboardBaseDocRef = (db: Firestore) =>
  doc(db, DASHBOARD_STATS_COLLECTION, DASHBOARD_BASE_DOC_ID);

export const getEtapa2CheckpointDocRef = (db: Firestore) =>
  doc(db, DASHBOARD_STATS_COLLECTION, ETAPA2_CHECKPOINT_DOC_ID);

export const getDashboardShardsCollectionRef = (db: Firestore) =>
  collection(db, DASHBOARD_STATS_COLLECTION, DASHBOARD_BASE_DOC_ID, DASHBOARD_SHARDS_SUBCOLLECTION);

export const getDashboardShardDocRef = (db: Firestore, shardId: string) =>
  doc(
    db,
    DASHBOARD_STATS_COLLECTION,
    DASHBOARD_BASE_DOC_ID,
    DASHBOARD_SHARDS_SUBCOLLECTION,
    shardId
  );

export interface HistoricalCounterDelta {
  ingresosMonto?: number;
  ingresosUnidades?: number;
  salidasMonto?: number;
  salidasUnidades?: number;
}

const buildShardIncrementPayload = (delta: HistoricalCounterDelta): Record<string, any> | null => {
  const payload: Record<string, any> = {};
  let hasChange = false;

  if (delta.ingresosMonto && Math.abs(delta.ingresosMonto) > 0.0001) {
    payload.deltaIngresosMonto = increment(roundMoney(delta.ingresosMonto));
    hasChange = true;
  }
  if (delta.ingresosUnidades && delta.ingresosUnidades !== 0) {
    payload.deltaIngresosUnidades = increment(Math.trunc(delta.ingresosUnidades));
    hasChange = true;
  }
  if (delta.salidasMonto && Math.abs(delta.salidasMonto) > 0.0001) {
    payload.deltaSalidasMonto = increment(roundMoney(delta.salidasMonto));
    hasChange = true;
  }
  if (delta.salidasUnidades && delta.salidasUnidades !== 0) {
    payload.deltaSalidasUnidades = increment(Math.trunc(delta.salidasUnidades));
    hasChange = true;
  }

  if (!hasChange) return null;
  payload.updatedAt = new Date().toISOString();
  return payload;
};

/**
 * Stages an atomic distributed counter increment inside an active Firestore Transaction.
 * Caller MUST ensure dashboardStatsInitialized === true before calling (no-op if delta is empty).
 */
export const stageShardDeltaInTransaction = (
  tx: Transaction,
  db: Firestore,
  seedId: string,
  delta: HistoricalCounterDelta,
  shardCount: number = DASHBOARD_SHARD_COUNT
): string | null => {
  const payload = buildShardIncrementPayload(delta);
  if (!payload) return null;
  const shardId = pickDashboardShardId(seedId, shardCount);
  tx.set(getDashboardShardDocRef(db, shardId), payload, { merge: true });
  return shardId;
};

/**
 * Stages an atomic distributed counter increment inside a Firestore WriteBatch.
 * Caller MUST ensure dashboardStatsInitialized === true before calling.
 */
export const stageShardDeltaInBatch = (
  batch: WriteBatch,
  db: Firestore,
  seedId: string,
  delta: HistoricalCounterDelta,
  shardCount: number = DASHBOARD_SHARD_COUNT
): string | null => {
  const payload = buildShardIncrementPayload(delta);
  if (!payload) return null;
  const shardId = pickDashboardShardId(seedId, shardCount);
  batch.set(getDashboardShardDocRef(db, shardId), payload, { merge: true });
  return shardId;
};

/**
 * Checks whether all distributed counter shards are strictly zero (required before pre-READY rollback).
 */
export const areAllShardsZero = (shards: DashboardShardDoc[]): boolean => {
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    if (
      Math.abs(Number(s.deltaIngresosMonto) || 0) > 0.0001 ||
      Math.abs(Number(s.deltaIngresosUnidades) || 0) > 0 ||
      Math.abs(Number(s.deltaSalidasMonto) || 0) > 0.0001 ||
      Math.abs(Number(s.deltaSalidasUnidades) || 0) > 0
    ) {
      return false;
    }
  }
  return true;
};

/**
 * Aggregates historical totals from estadisticas/dashboard + shards[0..9]
 */
export const aggregateHistoricalCounters = (
  baseDoc: DashboardBaseDoc | null,
  shards: DashboardShardDoc[]
): {
  totalHistoricoIngresosMonto: number;
  totalHistoricoIngresosUnidades: number;
  totalHistoricoSalidasMonto: number;
  totalHistoricoSalidasUnidades: number;
} => {
  let ingMonto = Number(baseDoc?.baseHistoricoIngresosMonto) || 0;
  let ingUnidades = Number(baseDoc?.baseHistoricoIngresosUnidades) || 0;
  let salMonto = Number(baseDoc?.baseHistoricoSalidasMonto) || 0;
  let salUnidades = Number(baseDoc?.baseHistoricoSalidasUnidades) || 0;

  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    ingMonto += Number(s.deltaIngresosMonto) || 0;
    ingUnidades += Number(s.deltaIngresosUnidades) || 0;
    salMonto += Number(s.deltaSalidasMonto) || 0;
    salUnidades += Number(s.deltaSalidasUnidades) || 0;
  }

  return {
    totalHistoricoIngresosMonto: roundMoney(Math.max(0, ingMonto)),
    totalHistoricoIngresosUnidades: Math.max(0, Math.round(ingUnidades)),
    totalHistoricoSalidasMonto: roundMoney(Math.max(0, salMonto)),
    totalHistoricoSalidasUnidades: Math.max(0, Math.round(salUnidades)),
  };
};

/**
 * Derives live inventory KPIs directly from the loaded SKU catalog (zero global write contention).
 * Counts physical units (never document counts) for zero-cost stock.
 * Requires migrationStatus === 'READY', transactionsEnabled === true, and 100% of SKUs populated.
 */
export const computeLiveSkuInventorySummary = (
  skus: SKUItem[],
  baseDoc: DashboardBaseDoc | null,
  shards: DashboardShardDoc[]
): DashboardFinancialSummary => {
  const migrationStatus = baseDoc?.migrationStatus || 'UNINITIALIZED';
  const transactionsEnabled = Boolean(baseDoc?.transactionsEnabled === true);
  const maintenanceWriteLock = Boolean(baseDoc?.maintenanceWriteLock === true);

  const isBaseReady =
    Boolean(baseDoc) &&
    Number(baseDoc?.schemaVersion || 0) >= DASHBOARD_SCHEMA_VERSION &&
    migrationStatus === 'READY' &&
    transactionsEnabled;

  let skusWithDenormalizedFields = 0;
  let totalUnidadesDisponibles = 0;
  let skusStockNormal = 0;
  let skusStockBajo = 0;
  let skusAgotados = 0;
  let valorInventarioPeps = 0;
  let unidadesSinCostoTotal = 0;
  let skusSinCostoCount = 0;

  for (let i = 0; i < skus.length; i++) {
    const s = skus[i];
    const hasStockField = typeof s.stockActual === 'number' && Number.isFinite(s.stockActual);
    const hasPepsField = typeof s.valorStockPeps === 'number' && Number.isFinite(s.valorStockPeps);
    if (hasStockField && hasPepsField) {
      skusWithDenormalizedFields++;
    }

    const stock = hasStockField ? Math.max(0, Math.round(s.stockActual!)) : 0;
    const minStock = Math.max(0, Number(s.stockMinimo) || 0);
    const peps = hasPepsField ? Math.max(0, Number(s.valorStockPeps) || 0) : 0;
    const zeroUnits =
      typeof s.unidadesSinCosto === 'number' && Number.isFinite(s.unidadesSinCosto)
        ? Math.max(0, Math.round(s.unidadesSinCosto))
        : 0;

    totalUnidadesDisponibles += stock;
    valorInventarioPeps += peps;
    if (zeroUnits > 0) {
      unidadesSinCostoTotal += zeroUnits;
      skusSinCostoCount++;
    }

    if (stock === 0) {
      skusAgotados++;
    } else if (stock <= minStock) {
      skusStockBajo++;
    } else {
      skusStockNormal++;
    }
  }

  const initialized =
    isBaseReady && skus.length > 0 && skusWithDenormalizedFields === skus.length;
  const historical = aggregateHistoricalCounters(baseDoc, shards);

  return {
    initialized,
    migrationStatus,
    transactionsEnabled,
    maintenanceWriteLock,
    valuationMethod: initialized ? 'PEPS_ESPECIFICO' : 'LEGACY_FALLBACK',
    totalSkus: skus.length,
    totalUnidadesDisponibles,
    skusStockNormal,
    skusStockBajo,
    skusAgotados,
    valorInventarioPeps: roundMoney(valorInventarioPeps),
    unidadesSinCostoTotal,
    skusSinCostoCount,
    totalHistoricoIngresosMonto: historical.totalHistoricoIngresosMonto,
    totalHistoricoIngresosUnidades: historical.totalHistoricoIngresosUnidades,
    ajusteDevolucionesSinCantidadMonto: roundMoney(
      Math.max(0, Number(baseDoc?.ajusteDevolucionesSinCantidadMonto) || 0)
    ),
    ajusteDevolucionesSinCantidadCount: Math.max(
      0,
      Math.round(Number(baseDoc?.ajusteDevolucionesSinCantidadCount) || 0)
    ),
    totalHistoricoSalidasMonto: historical.totalHistoricoSalidasMonto,
    totalHistoricoSalidasUnidades: historical.totalHistoricoSalidasUnidades,
    salidasHistoricasSinCostoCount: Math.max(
      0,
      Math.round(Number(baseDoc?.salidasHistoricasSinCostoCount) || 0)
    ),
    lastReconciledAt: baseDoc?.lastReconciledAt || null,
    lastReconciledBy: baseDoc?.lastReconciledBy || null,
  };
};
