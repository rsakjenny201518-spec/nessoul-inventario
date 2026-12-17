export type EmpresaFacturacion =
  | 'CORPORACION M&P'
  | 'NESSOUL'
  | 'NESSA SHOP'
  | 'KANGSAN SHOP';

export type EmpresaVentaDirecta =
  | 'NESSOUL E.I.R.L'
  | 'CORPORACION MYP S.A.C'
  | 'NESSA SHOP E.I.R.L'
  | 'KANGSAN SHOP PERU E.I.R.L';

export type TipoEmision = 'FACTURADO' | 'LIBRE';

export type TipoVentaSalida = 'FACTURADO' | 'LIBRE' | 'BOLETA' | 'BOLETA FAKE';

export type TipoDocumentoVentaDirecta = 'BOLETA' | 'PASE' | 'FACTURADO' | 'LIBRE';

export type EstadoPagoDirecta = 'PENDIENTE' | 'PAGO PARCIAL' | 'CANCELADO';

export type EstadoPago =
  | 'PENDIENTE'
  | 'PAGO PARCIAL'
  | 'CANCELADO'
  | 'PAGADO'
  | 'PARCIAL';

export type MetodoPagoVentaDirecta =
  | 'YAPE'
  | 'PLIN'
  | 'TRANSFERENCIA'
  | 'EFECTIVO'
  | 'TARJETA'
  | 'OTRO';

export type PlataformaDevolucion =
  | 'SAGA NESSOUL'
  | 'SAGA CORPORACION MYP'
  | 'SAGA NESSA SHOP'
  | 'SAGA KANGASAN SHOP'
  | 'MERCADO LIBRE NESSOUL'
  | 'MERCADO LIBRE CORPORACION MYP'
  | 'MERCADO LIBRE NESSA SHOP'
  | 'MERCADO LIBRE KANGSAN SHOP';

export type EstadoApelacion = 'ACEPTADO' | 'RECHAZADO' | 'PENDIENTE';

export type EstadoCondicionProducto = 'NUEVO' | 'OPEN BOX' | 'GARANTIA' | 'DAÑADO';

export type TipoControlSerieImei = 'IMEI_SERIE' | 'SOLO_SERIE' | 'NINGUNO';

export type EstadoUnidad =
  | 'DISPONIBLE'
  | 'RESERVADO'
  | 'VENDIDO'
  | 'SALIDA'
  | 'DEVUELTO'
  | 'ANULADO';

export type EstadoListaBlanca = 'REGISTRADO' | 'LIBRE';

export interface UnidadInventario {
  id: string; // usually ing-<id> or unique unit ID
  sku: string;
  producto: string;
  categoria: string;
  marca: string;
  tipoControl: TipoControlSerieImei;
  serie: string;
  imei1: string;
  imei2: string;
  estado: EstadoUnidad;
  precioCompra: number;
  ingresoId: string;
  fechaIngreso: string;
  salidaId?: string;
  fechaSalida?: string;
  documentoOc?: string;
  proveedor?: string;
  updatedAt?: string;
  esDevolucion?: boolean;
  condicionProducto?: EstadoCondicionProducto;
  estadoListaBlanca?: EstadoListaBlanca;
}

export interface SKUItem {
  id: string;
  ownerId?: string;
  sku: string;
  producto: string;
  categoria: string;
  marca: string;
  precioVenta: number;
  precioPase: number;
  stockMinimo: number;
  tipoControl?: TipoControlSerieImei;
  // Dynamic or stored initial stock
  stockInicial?: number;
  // Denormalized available stock counter maintained atomically on inventory writes
  stockActual?: number;
  // Denormalized PEPS/FIFO available stock valuation (S/) maintained atomically after Etapa 2
  valorStockPeps?: number;
  // Physical available units with precioCompra <= 0 for this SKU (counts units, never docs)
  unidadesSinCosto?: number;
  stockReconciledAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface IngresoItem {
  id: string;
  ownerId?: string;
  fechaIngreso: string;
  sku: string;
  categoria: string;
  marca: string;
  proveedor: string;
  emision: TipoEmision;
  empresaFacturado?: EmpresaFacturacion;
  producto: string;
  cantidad: number;
  // Remaining available physical units in this acquisition lot (supports multi-unit lots)
  cantidadDisponible?: number;
  precioCompra: number;
  serie: string;
  imei1: string;
  imei2: string;
  tipoControl?: TipoControlSerieImei;
  estadoUnidad?: EstadoUnidad;
  esDevolucion?: boolean;
  devolucionId?: string;
  condicionProducto?: EstadoCondicionProducto;
  nroOrdenDevolucion?: string;
  estadoListaBlanca?: EstadoListaBlanca;
  observaciones?: string;
  operationId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SalidaItem {
  id: string;
  ownerId?: string;
  fechaSalida: string;
  sku: string;
  marca: string;
  plataformaVenta: string;
  documentoOc: string;
  tipoVenta: TipoVentaSalida;
  empresaFacturacion: EmpresaFacturacion;
  categoria: string;
  producto: string;
  precioVenta: number;
  precioCompra: number;
  imei1: string;
  imei2: string;
  serie: string;
  cantidad?: number;
  cliente?: string;
  observaciones?: string;
  usuario?: string;
  vendedor?: string;
  ingresoId?: string;
  unidadId?: string;
  despachoLoteId?: string;
  despachoGrupoId?: string;
  despachoGrupoNombre?: string;
  operationId?: string;
  costoUnitarioLote?: number;
  createdAt: string;
}

export interface DespachoGrupoUnidadResumen {
  salidaId?: string;
  ingresoId: string;
  serie: string;
  imei1: string;
  imei2: string;
  precioCompra: number;
  precioVenta: number;
}

export interface DespachoGrupoResumen {
  grupoId: string;
  nombreGrupo: string;
  sku: string;
  producto: string;
  categoria: string;
  marca: string;
  fechaSalida: string;
  documentoOc: string;
  plataformaVenta: string;
  tipoVenta: TipoVentaSalida;
  empresaFacturacion: EmpresaFacturacion;
  cliente: string;
  observaciones: string;
  cantidad: number;
  precioVentaUnitario: number;
  subtotalVenta: number;
  costoTotal: number;
  utilidadGrupo: number;
  unidades: DespachoGrupoUnidadResumen[];
}

export interface DespachoMasivoRecord {
  id: string;
  ownerId?: string;
  codigoLote: string;
  fechaCreacion: string;
  usuario: string;
  totalGrupos: number;
  totalUnidades: number;
  totalVentaGeneral: number;
  totalCostoGeneral: number;
  utilidadTotalGeneral: number;
  grupos: DespachoGrupoResumen[];
  createdAt: string;
}

export interface DevolucionItem {
  id: string;
  ownerId?: string;
  skuErroneo?: string;
  productoErroneo?: string;
  modeloErroneo: string;
  skuCorrecto?: string;
  sku: string;
  productoCorrecto: string;
  categoria: string;
  marca: string;
  proveedor: string;
  plataformaVenta: PlataformaDevolucion;
  nroOrden: string;
  serie: string;
  imei1: string;
  imei2: string;
  fechaDespacho: string;
  fechaIngreso: string;
  nroCasoApelacion: string;
  estadoApelacion: EstadoApelacion;
  condicionProducto?: EstadoCondicionProducto;
  estadoListaBlanca?: EstadoListaBlanca;
  observaciones: string;
  precioCompra?: number;
  montoPagado?: number;
  tipoDocumento?: string;
  tipoDocumentoCompra?: string;
  nroDocumentoCompra?: string;
  empresaFacturacion?: EmpresaFacturacion;
  estadoPago?: string;
  dictamen?: 'ACEPTADO' | 'RECHAZADO' | 'PENDIENTE';
  sumarStock?: boolean;
  createdAt: string;
}

export interface AbonoVentaDirecta {
  id: string;
  ownerId?: string;
  ventaId: string;
  fechaHora: string;
  monto: number;
  metodoPago: MetodoPagoVentaDirecta;
  nroOperacion?: string;
  observaciones?: string;
  usuario: string;
  usuarioRol?: string;
  tipoMovimiento?: 'ADELANTO_INICIAL' | 'ABONO';
  createdAt: string;
}

export interface VentaDirectaDetalleItem {
  producto: string;
  modelo: string;
  categoria?: string;
  proveedor?: string;
  serie?: string;
  imei1?: string;
  imei2?: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  precioCompra?: number;
}

export interface VentaDirectaItem {
  id: string;
  ownerId?: string;
  codigoVenta?: string;
  fechaPedido: string;
  proveedor: string;
  categoria: string;
  producto?: string;
  modelo: string;
  cantidad?: number;
  precioUnitario?: number;
  itemsDetalle?: VentaDirectaDetalleItem[];
  serie: string;
  imei1: string;
  imei2: string;
  documento: TipoDocumentoVentaDirecta;
  nroDocumento: string;
  estadoPago: EstadoPago;
  ventaEmpresa: EmpresaVentaDirecta;
  precioVenta: number;
  precioCompra: number;
  metodoPago?: MetodoPagoVentaDirecta;
  montoInicial?: number;
  montoPagado?: number;
  saldoPendiente?: number;
  fechaUltimoAbono?: string;
  cantidadAbonos?: number;
  usaControlAbonos?: boolean;
  vendedor: string;
  cliente: string;
  rucDni: string;
  celularCliente?: string;
  usuarioRegistro?: string;
  despachado?: boolean;
  fechaDespacho?: string;
  despachadoPor?: string;
  observaciones: string;
  createdAt: string;
}

export interface ClienteItem {
  id: string;
  ownerId?: string;
  nombre: string;
  rucDni: string;
  celular?: string;
  email?: string;
  direccion?: string;
  createdAt: string;
}

export interface ProveedorItem {
  id: string;
  ownerId?: string;
  empresa: string;
  rucDni: string;
  celular: string;
  direccion: string;
  createdAt: string;
}

export interface MarcaItem {
  id: string;
  ownerId?: string;
  nombre: string;
}

export interface CategoriaItem {
  id: string;
  ownerId?: string;
  nombre: string;
}

export interface UserSession {
  uid?: string;
  username: string;
  nombre: string;
  role: 'Administrador' | 'Operador' | 'Supervisión' | 'Vendedor';
  email?: string;
  avatarUrl?: string;
  activo?: boolean;
}

export interface PendingAuthUserState {
  uid: string;
  email: string;
  username?: string;
  nombre: string;
  reason: 'PENDING_APPROVAL' | 'SUSPENDED' | 'UNVERIFIED_ADMIN_EMAIL';
}

export interface AuthUsernameDoc {
  username: string;
  loginEmail: string;
  uid: string;
  updatedAt: string;
}

export interface SystemUserItem {
  uid: string;
  ownerId?: string;
  username?: string;
  nombre: string;
  email?: string;
  role: 'Administrador' | 'Vendedor' | 'Operador' | 'Supervisión';
  activo?: boolean;
  createdBy?: string;
  lastLoginAt?: string;
  createdAt?: string;
  passwordResetRequestedAt?: string;
}

export interface EmpresaConfig {
  ownerId?: string;
  nombreEmpresa: string;
  ruc: string;
  direccion: string;
  telefono: string;
  email: string;
  moneda: string;
}

export type TipoAccionAuditoria =
  | 'CREAR'
  | 'EDITAR'
  | 'ELIMINAR'
  | 'INGRESO_STOCK'
  | 'SALIDA_STOCK'
  | 'DEVOLUCION'
  | 'VENTA_DIRECTA'
  | 'LOGIN'
  | 'CONFIGURACION'
  | 'RESTAURAR';

export interface AuditLogItem {
  id: string;
  ownerId?: string;
  timestamp: string;
  fechaHora: string;
  usuario: string;
  email?: string;
  uid?: string;
  rol: string;
  accion: TipoAccionAuditoria;
  modulo: string;
  registroAfectado: string;
  detalles: string;
  datosAnteriores?: any;
  datosNuevos?: any;
}

export type ModuleTab =
  | 'panel'
  | 'inventario'
  | 'catalogos'
  | 'productos'
  | 'ventas_directas'
  | 'ingresos'
  | 'salidas'
  | 'devoluciones'
  | 'clientes'
  | 'proveedores'
  | 'reportes'
  | 'auditoria'
  | 'configuracion'
  | 'diagnostico_ia';

export type AppRoute =
  | '/dashboard'
  | '/inventario'
  | '/productos'
  | '/ventas'
  | '/compras'
  | '/clientes'
  | '/proveedores'
  | '/reportes'
  | '/configuracion'
  | '/salidas'
  | '/devoluciones'
  | '/auditoria'
  | '/diagnostico_ia'
  | '/catalogos'
  | '/login';

export type LazyModuleKey =
  | 'ingresos'
  | 'salidas'
  | 'devoluciones'
  | 'ventasDirectas'
  | 'proveedores'
  | 'clientes'
  | 'marcasCategorias'
  | 'auditLogs';

export type Etapa2MigrationStatus =
  | 'UNINITIALIZED'
  | 'MIGRATING'
  | 'VERIFYING'
  | 'READY'
  | 'ROLLED_BACK';

export type Etapa2MigrationPhase =
  | 'IDLE'
  | 'LOCK_MAINTENANCE'
  | 'CAPTURE_T0'
  | 'INIT_SHARDS'
  | 'POPULATE_SKUS'
  | 'POPULATE_LOCKS'
  | 'WRITE_BASE_VERIFYING'
  | 'DELTA_CATCHUP'
  | 'VERIFY_INVARIANTS'
  | 'ACTIVATE_READY'
  | 'COMPLETED'
  | 'ABORTED_VERIFYING'
  | 'ROLLED_BACK';

/**
 * Base reconciled document stored at estadisticas/dashboard (created only when Etapa 2 is authorized)
 */
export interface DashboardBaseDoc {
  schemaVersion: number;
  shardCount: number;
  migrationStatus?: Exclude<Etapa2MigrationStatus, 'UNINITIALIZED'>;
  transactionsEnabled?: boolean;
  maintenanceWriteLock?: boolean;
  maintenanceLockedBy?: string | null;
  maintenanceLockedAt?: string | null;
  activatedAt?: string | null;
  backupSha256Ref?: string;
  backupFileNameRef?: string;
  baseHistoricoIngresosMonto: number;
  baseHistoricoIngresosUnidades: number;
  ajusteDevolucionesSinCantidadMonto?: number;
  ajusteDevolucionesSinCantidadCount?: number;
  baseHistoricoSalidasMonto: number;
  baseHistoricoSalidasUnidades: number;
  salidasHistoricasSinCostoCount?: number;
  lastReconciledAt: string;
  lastReconciledBy: string;
}

/**
 * Distributed counter shard stored at estadisticas/dashboard/shards/{0..9}
 */
export interface DashboardShardDoc {
  id?: string;
  deltaIngresosMonto: number;
  deltaIngresosUnidades: number;
  deltaSalidasMonto: number;
  deltaSalidasUnidades: number;
  updatedAt?: string;
}

/**
 * Combined live financial summary derived from 679 SKUs (zero write contention)
 * plus distributed historical counters (base + sum(shards))
 */
export interface DashboardFinancialSummary {
  initialized: boolean;
  migrationStatus: Etapa2MigrationStatus;
  transactionsEnabled: boolean;
  maintenanceWriteLock: boolean;
  valuationMethod: 'PEPS_ESPECIFICO' | 'LEGACY_FALLBACK';
  totalSkus: number;
  totalUnidadesDisponibles: number;
  skusStockNormal: number;
  skusStockBajo: number;
  skusAgotados: number;
  valorInventarioPeps: number;
  unidadesSinCostoTotal: number;
  skusSinCostoCount: number;
  totalHistoricoIngresosMonto: number;
  totalHistoricoIngresosUnidades: number;
  ajusteDevolucionesSinCantidadMonto: number;
  ajusteDevolucionesSinCantidadCount: number;
  totalHistoricoSalidasMonto: number;
  totalHistoricoSalidasUnidades: number;
  salidasHistoricasSinCostoCount: number;
  lastReconciledAt: string | null;
  lastReconciledBy: string | null;
}

/**
 * Concurrency lock document for unique physical units (unidades_activas/{tipo}_{codigo})
 * Dual-IMEI devices produce two sibling lock docs linked via `unidadId`, `ingresoId`, `imeiSlot`, and `peerLockKeys`.
 */
export interface UnidadActivaLockDoc {
  id: string;
  unidadId: string;
  tipo: 'IMEI' | 'SERIE';
  codigoCanonico: string;
  imeiSlot?: 'IMEI1' | 'IMEI2';
  peerLockKeys?: string[];
  sku: string;
  ingresoId: string;
  /** When historical duplicate series collide on the same (SKU, serie), preserves all colliding ingresoIds without altering historical data. */
  conflictIngresoIds?: string[];
  isDuplicateSerieConflict?: boolean;
  estado: 'DISPONIBLE' | 'SALIDA' | 'ANULADO';
  salidaId?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ZeroCostUnitException {
  unitId: string;
  ingresoId: string;
  sku: string;
  producto: string;
  fechaIngreso: string;
  cantidadDisponible: number;
  serie: string;
  imei1: string;
}

export interface NegativeStockSkuException {
  sku: string;
  producto: string;
  stockMatematicoRaw: number;
  ingresosUnidades: number;
  salidasUnidades: number;
}

export interface StaleEstadoUnidadItem {
  ingresoId: string;
  sku: string;
  producto: string;
  cantidad: number;
  fechaIngreso: string;
  precioCompra: number;
  serie: string;
  imei1: string;
  estadoFirestore: string;
  estadoEsperado: 'DISPONIBLE' | 'SALIDA' | 'ANULADO' | 'DEVUELTO';
  categoriaDiscrepancia:
    | 'EXCESO_VENDIDO'
    | 'HUERFANO_SIN_SKU'
    | 'DEVOLUCION_DANADA'
    | 'INTERCAMBIO_MISMO_SKU'
    | 'DEFICIT_DISPONIBLE';
  salidaVinculada?: string;
  fechaSalida?: string;
  requiereRevisionAdmin?: boolean;
}

export interface MultiUnitLotAuditItem {
  ingresoId: string;
  sku: string;
  producto: string;
  cantidadInicial: number;
  cantidadDisponible: number;
  precioCompra: number;
  estadoFirestore: string;
  afectadoPorDesfase: boolean;
}

export interface DevolucionSinCantidadAdjustmentItem {
  ingresoId: string;
  sku: string;
  producto: string;
  fechaIngreso: string;
  precioCompra: number;
  cantidadRegistrada: number | null;
}

export interface DuplicateSerieConflictUnitDetail {
  ingresoId: string;
  fechaIngreso: string;
  createdAt?: string;
  precioCompra: number;
  estadoFirestore: string;
  proveedor: string;
  disponiblePeps: boolean;
}

export interface DuplicateSerieConflictItem {
  lockKey: string;
  sku: string;
  producto: string;
  serie: string;
  tipoControl: TipoControlSerieImei;
  count: number;
  ingresoIds: string[];
  unidades: DuplicateSerieConflictUnitDetail[];
}

export interface SyntheticDevolucionUnitItem {
  devolucionId: string;
  synthIngresoId: string;
  sku: string;
  producto: string;
  serie: string;
  precioCompra: number;
  fechaIngreso: string;
  condicionProducto: string;
}

export interface ReconciliationSimulationReport {
  generatedAt: string;
  readOnly: true;
  collectionCounts: {
    skus: number;
    ingresos: number;
    salidas: number;
    devoluciones: number;
    ventasDirectas: number;
    auditLogs: number;
  };
  kpis: {
    totalSkus: number;
    totalUnidadesDisponibles: number;
    skusStockNormal: number;
    skusStockBajo: number;
    skusAgotados: number;
    valorInventarioPeps: number;
    valorFifoCronologicoPuro: number;
    /** Literal historical ingresos sum using raw `Number(ing.cantidad) || 0` (S/ 2,030,803.36) */
    totalHistoricoIngresosMonto: number;
    totalHistoricoIngresosUnidades: number;
    /** Separate adjustment for return ingresos missing `cantidad` (S/ 1,110.00 across 3 docs) */
    ajusteDevolucionesSinCantidadMonto: number;
    ajusteDevolucionesSinCantidadCount: number;
    /** Normalized historical ingresos reference (literal + adjustment = S/ 2,031,913.36) */
    totalHistoricoIngresosNormalizadoMonto: number;
    /** Literal historical salidas sum with NO SKU cost fallback (S/ 1,886,666.49) */
    totalHistoricoSalidasMonto: number;
    totalHistoricoSalidasUnidades: number;
    salidasHistoricasSinCostoCount: number;
    unidadesSinCostoCount: number;
    skusSinCostoCount: number;
    activeImeiLockDocsCount: number;
    activeImeiPhysicalUnitsCount: number;
    activeSerieLockDocsCount: number;
    ningunoUnitsWithSerieLockCount: number;
    duplicateSerieConflictPairsCount: number;
    syntheticDevolucionUnitsCount: number;
  };
  invariants: {
    sumSkuStockMatchesTotalUnits: boolean;
    bucketsSumMatchesTotalSkus: boolean;
    zeroMultiUnitCorrupted: boolean;
    dualImeiSingleUnitVerified: boolean;
    allPassed: boolean;
  };
  exceptions: {
    zeroCostUnits: ZeroCostUnitException[];
    negativeStockSkus: NegativeStockSkuException[];
    devolucionesSinCantidad: DevolucionSinCantidadAdjustmentItem[];
    duplicateSerieConflicts: DuplicateSerieConflictItem[];
    syntheticDevolucionUnits: SyntheticDevolucionUnitItem[];
    unlinkedAcceptedDevoluciones: Array<{
      devolucionId: string;
      sku: string;
      producto: string;
      serie: string;
      precioCompra: number;
      fechaIngreso: string;
    }>;
    damagedDevolucionesWithIngreso: Array<{
      devolucionId: string;
      ingresoId: string;
      sku: string;
      producto: string;
      serie: string;
      precioCompra: number;
    }>;
    multiUnitLots: MultiUnitLotAuditItem[];
    estadoUnidadSummary: {
      firestoreDisponibleDocs: number;
      firestoreDisponibleUnits: number;
      engineAvailableUnits: number;
      netDifference: number;
      excessSoldCount: number;
      orphanBlankCount: number;
      damagedDevCount: number;
      sameSkuSwapCount: number;
      deficitSalCount: number;
      multiUnitAffectedCount: number;
    };
    estadoUnidadItems: StaleEstadoUnidadItem[];
  };
}

export interface Etapa2CheckpointDoc {
  migrationId: string;
  phase: Etapa2MigrationPhase;
  startedAt: string;
  updatedAt: string;
  startedBy: string;
  backupSha256Ref: string;
  backupFileNameRef: string;
  batchSize: number;
  shardsCompleted: boolean;
  skusProcessedCount: number;
  skusTotalCount: number;
  lastSkuDocId?: string | null;
  locksProcessedCount: number;
  locksTotalCount: number;
  deltaPassesExecuted: number;
  lastDeltaCount: number;
  abortedReason?: string | null;
  completedAt?: string | null;
}

export interface CollectionDeltaReport {
  collection: 'skus' | 'ingresos' | 'salidas' | 'devoluciones';
  addedIds: string[];
  modifiedIds: string[];
  deletedIds: string[];
  totalChanges: number;
}

export interface Etapa2DeltaAuditResult {
  hasChanges: boolean;
  totalChanges: number;
  totalAdded: number;
  totalModified: number;
  totalDeleted: number;
  collections: {
    skus: CollectionDeltaReport;
    ingresos: CollectionDeltaReport;
    salidas: CollectionDeltaReport;
    devoluciones: CollectionDeltaReport;
  };
  affectedSkus: string[];
}

export interface Etapa2MigrationDryRunPlan {
  dryRun: true;
  generatedAt: string;
  batchSize: number;
  backupSha256Ref: string;
  backupFileNameRef: string;
  report: ReconciliationSimulationReport;
  plannedWrites: {
    shardsCount: number;
    skusUpdateCount: number;
    skuBatchesCount: number;
    locksWriteCount: number;
    lockBatchesCount: number;
    imeiLockDocsCount: number;
    imeiPhysicalUnitsCount: number;
    serieLockDocsCount: number;
    baseDocPayload: DashboardBaseDoc;
  };
  historicalCollectionsTouched: 0;
}

export interface Etapa2ExecutionResult {
  success: boolean;
  status: 'READY' | 'VERIFYING_ABORTED' | 'FAILED';
  migrationId: string;
  startedAt: string;
  finishedAt: string;
  deltaPassesExecuted: number;
  finalDelta: Etapa2DeltaAuditResult;
  report: ReconciliationSimulationReport;
  batchesCommitted: number;
  locksWritten: number;
  skusUpdated: number;
  abortedReason?: string;
}

export interface Etapa2RollbackResult {
  rolledBack: boolean;
  blockedReason?: string;
  deletedShards: number;
  deletedLocks: number;
  clearedSkus: number;
  deletedBaseDoc: boolean;
  deletedCheckpointDoc: boolean;
}

export interface Etapa2ForwardRecoveryResult {
  recovered: boolean;
  scope: 'SINGLE_SKU' | 'FULL_FORWARD';
  skusReconciled: number;
  locksUpserted: number;
  locksDeactivated: number;
  reconciledAt: string;
  valorInventarioPeps?: number;
  totalUnidadesDisponibles?: number;
}

export interface FullBackupCollectionCounts {
  skus: number;
  ingresos: number;
  salidas: number;
  devoluciones: number;
  ventasDirectas: number;
  ventasDirectasAbonos: number;
  despachos_masivos: number;
  proveedores: number;
  marcas: number;
  categorias: number;
  clientes: number;
  configuracion: number;
  audit_logs: number;
  backups_reconciliacion: number;
}

export interface FullBackupResult {
  backupVersion: number;
  generatedAt: string;
  generatedBy: string;
  databaseId: string;
  sha256: string;
  fileName: string;
  sizeBytes: number;
  totalCollections: number;
  totalDocuments: number;
  counts: FullBackupCollectionCounts;
}

export interface BackupIntegrityVerificationResult {
  valid: boolean;
  fileName?: string;
  expectedSha256: string;
  computedSha256: string;
  countsMatchArrays: boolean;
  totalCollections: number;
  totalDocuments: number;
  counts: Record<string, number>;
  mismatches: string[];
  error?: string;
}

