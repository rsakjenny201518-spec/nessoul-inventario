import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  writeBatch,
  getDoc,
  getDocs,
  getCountFromServer,
  enableNetwork,
  waitForPendingWrites,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  documentId,
  increment,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import {
  db,
  auth,
  testFirestoreConnection,
  normalizeUsername,
  isValidUsername,
  isInternalUsernameEmail,
  isValidRealEmail,
  resolveLoginIdentifierWithLookup,
  provisionEmailPasswordAccount,
} from '../lib/firebase';
import { OperationType, reportFirestoreErrorContext } from '../lib/firestoreError';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  SKUItem,
  IngresoItem,
  SalidaItem,
  DevolucionItem,
  VentaDirectaItem,
  AbonoVentaDirecta,
  EstadoPagoDirecta,
  MetodoPagoVentaDirecta,
  ProveedorItem,
  MarcaItem,
  CategoriaItem,
  EstadoApelacion,
  EstadoCondicionProducto,
  UserSession,
  TipoControlSerieImei,
  EstadoUnidad,
  UnidadInventario,
  ClienteItem,
  AuditLogItem,
  SystemUserItem,
  AuthUsernameDoc,
  PendingAuthUserState,
  EmpresaConfig,
  DespachoMasivoRecord,
  ModuleTab,
  LazyModuleKey,
  DashboardBaseDoc,
  DashboardShardDoc,
  DashboardFinancialSummary,
  ReconciliationSimulationReport,
  FullBackupResult,
} from '../types';
import { logActivity } from '../utils/auditLogger';
import { computeVentaPaymentSummary, roundCurrency } from '../utils/ventasDirectasPagos';
import {
  computeLiveSkuInventorySummary,
  DASHBOARD_SCHEMA_VERSION,
  getDashboardBaseDocRef,
  getDashboardShardsCollectionRef,
} from '../utils/distributedCounters';
import {
  createAndDownloadFullBackupReadOnly,
  ReconciliationProgressCallback,
  runPepsReconciliationSimulation,
} from '../utils/inventoryReconciliation';
import {
  createOperationId,
  executeSafeBulkIngresosTransaction,
  executeSafeBulkSalidasTransaction,
  executeSafeCreateSkuTransaction,
  executeSafeDeleteDevolucionTransaction,
  executeSafeDeleteIngresoTransaction,
  executeSafeDeleteSalidaTransaction,
  executeSafeDeleteSkuTransaction,
  executeSafeDevolucionAStockTransaction,
  executeSafeEditIngresoTransaction,
  executeSafeIngresoTransaction,
  executeSafeSalidaTransaction,
  executeSafeUpdateSalidaTransaction,
  executeSafeUpdateSkuTransaction,
  validateBulkBatchDuplicates,
  validateMaintenanceWriteLockState,
} from '../utils/inventoryTransactions';
import {
  detectTipoControl,
  isStrictCelularCategoria,
  resolveRealCategoria,
  validateIngresoUnidad,
  validateSalidaUnidad,
  buildInventoryUnits,
  calculateMathStockBySku,
  cleanSerialCode,
  canonicalCode,
  matchImei,
  reconcileHistoricalInventoryStates,
} from '../utils/serieImeiValidation';
import {
  initialCategorias,
  initialMarcas,
  initialProveedores,
  initialClientes,
  initialSKUs,
  initialIngresos,
  initialSalidas,
  initialDevoluciones,
  initialVentasDirectas,
} from '../data/initialData';

export type SyncStatus =
  | 'live'
  | 'syncing'
  | 'pending_writes'
  | 'offline_cache'
  | 'quota_exceeded'
  | 'error';

interface InventoryContextType {
  // State lists
  skus: SKUItem[];
  ingresos: IngresoItem[];
  salidas: SalidaItem[];
  devoluciones: DevolucionItem[];
  ventasDirectas: VentaDirectaItem[];
  ventasDirectasAbonos: AbonoVentaDirecta[];
  proveedores: ProveedorItem[];
  marcas: MarcaItem[];
  categorias: CategoriaItem[];
  clientes: ClienteItem[];
  auditLogs: AuditLogItem[];
  systemUsers: SystemUserItem[];
  empresaConfig: EmpresaConfig;

  // Unidades físicas e inventario individualizado
  inventoryUnits: UnidadInventario[];
  getAvailableUnits: (skuCode?: string) => UnidadInventario[];
  validateIngresoRealTime: (params: {
    sku?: string;
    producto?: string;
    categoria?: string;
    serie?: string;
    imei1?: string;
    imei2?: string;
    tipoControl?: TipoControlSerieImei;
    editingIngresoId?: string | null;
    esDevolucion?: boolean;
    devolucionId?: string | null;
  }) => {
    isValid: boolean;
    errorMessage: string | null;
    duplicateField?: 'imei1' | 'imei2' | 'serie';
    isReturnEntry?: boolean;
    isPreviouslySold?: boolean;
  };
  validateSalidaRealTime: (params: {
    sku: string;
    producto: string;
    categoria?: string;
    serie?: string;
    imei1?: string;
    imei2?: string;
    cantidad?: number;
    tipoControl?: TipoControlSerieImei;
    editingSalidaId?: string | null;
    ingresoId?: string | null;
  }) => {
    isValid: boolean;
    errorMessage: string | null;
    matchedIngreso?: IngresoItem;
    tipoControl: TipoControlSerieImei;
  };

  // Global search
  searchTerm: string;
  setSearchTerm: (term: string) => void;

  // Stock calculator helper
  getCalculatedStock: (skuCode: string) => number;

  // SKU Actions
  addSku: (sku: Omit<SKUItem, 'id' | 'createdAt'>) => void;
  updateSku: (id: string, sku: Partial<SKUItem>) => void;
  updateSkuPrices: (id: string, precioVenta: number, precioPase: number) => void;
  deleteSkuDefinitive: (id: string) => void;

  // Ingresos Actions
  addIngreso: (ingreso: Omit<IngresoItem, 'id' | 'createdAt'>) => void;
  addBulkIngresos: (items: Omit<IngresoItem, 'id' | 'createdAt'>[]) => Promise<{ successCount: number; errors: string[] }>;
  updateIngreso: (id: string, ingreso: Partial<IngresoItem>) => void;
  deleteIngreso: (id: string) => void;
  restablecerIngresoADisponible: (id: string) => Promise<void>;
  reconciliarEstadosSalidas: () => Promise<number>;

  // Salidas Actions
  addSalida: (salida: Omit<SalidaItem, 'id' | 'createdAt'>) => void;
  addBulkSalidas: (
    items: Omit<SalidaItem, 'id' | 'createdAt'>[],
    batchSummary?: Omit<DespachoMasivoRecord, 'id' | 'createdAt'>
  ) => Promise<{ successCount: number; errors: string[]; loteId?: string }>;
  updateSalida: (id: string, salida: Partial<SalidaItem>) => void;
  deleteSalida: (id: string) => void;

  // Devoluciones Actions
  addDevolucion: (devolucion: Omit<DevolucionItem, 'id' | 'createdAt'>) => void;
  updateDevolucion: (id: string, devolucion: Partial<DevolucionItem>) => void;
  updateDevolucionEstado: (id: string, estadoApelacion: EstadoApelacion) => void;
  updateDevolucionCondicion: (id: string, condicionProducto: EstadoCondicionProducto) => void;
  deleteDevolucion: (id: string) => void;
  ingresarDevolucionAStock: (devolucionId: string) => Promise<{ success: boolean; message: string; ingresoId?: string }>;

  // Ventas Directas Actions
  addVentaDirecta: (
    venta: Omit<VentaDirectaItem, 'id' | 'createdAt'>,
    initialPayment?: {
      montoInicial?: number;
      metodoPago?: MetodoPagoVentaDirecta;
      nroOperacion?: string;
      observaciones?: string;
      fechaHora?: string;
    }
  ) => Promise<{ success: boolean; venta?: VentaDirectaItem; abonoInicial?: AbonoVentaDirecta }>;
  addBulkVentasDirectas: (
    items: Array<{
      venta: Omit<VentaDirectaItem, 'id' | 'createdAt'>;
      initialPayment?: {
        montoInicial?: number;
        metodoPago?: MetodoPagoVentaDirecta;
        nroOperacion?: string;
        observaciones?: string;
        fechaHora?: string;
      };
    }>
  ) => Promise<{ successCount: number; abonosCount: number; errors: string[] }>;
  updateVentaDirecta: (id: string, venta: Partial<VentaDirectaItem>) => Promise<void>;
  deleteVentaDirecta: (id: string) => Promise<void>;
  addAbonoVentaDirecta: (params: {
    ventaId: string;
    monto: number;
    metodoPago: MetodoPagoVentaDirecta;
    fechaHora?: string;
    nroOperacion?: string;
    observaciones?: string;
  }) => Promise<{
    success: boolean;
    error?: string;
    abono?: AbonoVentaDirecta;
    newStatus?: EstadoPagoDirecta;
  }>;

  // Proveedores Actions
  addProveedor: (proveedor: Omit<ProveedorItem, 'id' | 'createdAt'>) => void;
  updateProveedor: (id: string, proveedor: Partial<ProveedorItem>) => void;
  deleteProveedor: (id: string) => void;

  // Clientes Actions
  addCliente: (cliente: Omit<ClienteItem, 'id' | 'createdAt'>) => void;
  updateCliente: (id: string, cliente: Partial<ClienteItem>) => void;
  deleteCliente: (id: string) => void;

  // System Users & Config Actions (Admin-only)
  updateUserRole: (uid: string, newRole: 'Administrador' | 'Vendedor') => Promise<void>;
  toggleUserStatus: (uid: string, makeActive: boolean) => Promise<void>;
  createSystemUser: (params: {
    nombre: string;
    username: string;
    email: string;
    password: string;
    role: 'Administrador' | 'Vendedor';
  }) => Promise<{ success: boolean; error?: string; loginEmail?: string; username?: string }>;
  sendAdminPasswordReset: (uid: string) => Promise<{ success: boolean; error?: string }>;
  updateEmpresaConfig: (config: EmpresaConfig) => Promise<void>;

  // Firebase Auth Integration (Exclusively Email/Password + Username)
  loginWithEmailOrUsername: (
    identifier: string,
    password: string
  ) => Promise<{ success: boolean; pending?: boolean; error?: string }>;
  registerFirstAccessAccount: (params: {
    email: string;
    password: string;
    nombre: string;
  }) => Promise<{ success: boolean; pending?: boolean; needsVerification?: boolean; error?: string; info?: string }>;
  requestPasswordReset: (identifier: string) => Promise<{ success: boolean; error?: string; info?: string }>;
  changeOwnPassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  resendVerificationEmail: () => Promise<{ success: boolean; error?: string; info?: string }>;
  recheckPendingApproval: () => Promise<void>;

  // Marcas & Categorias Actions
  addMarca: (nombre: string) => void;
  updateMarca: (id: string, nombre: string) => void;
  deleteMarca: (id: string) => void;
  addCategoria: (nombre: string) => void;
  updateCategoria: (id: string, nombre: string) => void;
  deleteCategoria: (id: string) => void;

  // Pagination & on-demand sub-queries
  collectionCounts: {
    skus: number;
    ingresos: number;
    salidas: number;
    devoluciones: number;
    ventasDirectas: number;
    auditLogs: number;
  };
  paginationState: {
    skus: { hasMore: boolean; isLoadingMore: boolean };
    ingresos: { hasMore: boolean; isLoadingMore: boolean };
    salidas: { hasMore: boolean; isLoadingMore: boolean };
    devoluciones: { hasMore: boolean; isLoadingMore: boolean };
    ventasDirectas: { hasMore: boolean; isLoadingMore: boolean };
    auditLogs: { hasMore: boolean; isLoadingMore: boolean };
  };
  loadMoreSkus: () => Promise<void>;
  loadMoreIngresos: () => Promise<void>;
  loadMoreSalidas: () => Promise<void>;
  loadMoreDevoluciones: () => Promise<void>;
  loadMoreVentasDirectas: () => Promise<void>;
  loadMoreAuditLogs: () => Promise<void>;
  loadAbonosForVenta: (ventaId: string) => Promise<AbonoVentaDirecta[]>;
  loadAvailableUnitsForSku: (skuCode: string) => Promise<IngresoItem[]>;

  // Etapa 1: Module lazy-loading, distributed dashboard summary, and Admin read-only simulation/backup
  loadedModules: Record<LazyModuleKey, boolean>;
  activateModule: (tab: ModuleTab) => void;
  dashboardBaseDoc: DashboardBaseDoc | null;
  dashboardShards: DashboardShardDoc[];
  dashboardStatsInitialized: boolean;
  maintenanceWriteLock: boolean;
  dashboardFinancialSummary: DashboardFinancialSummary;
  runAdminPepsSimulation: (
    onProgress?: ReconciliationProgressCallback
  ) => Promise<ReconciliationSimulationReport>;
  createAdminFullBackup: (
    onProgress?: ReconciliationProgressCallback
  ) => Promise<FullBackupResult>;

  // Real-time synchronization
  isSyncing: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  hasPendingWrites: boolean;
  isFromCache: boolean;
  isOnline: boolean;
  lastSyncTime: Date;
  refreshData: () => Promise<void>;

  // Utilities
  resetToDefaultData: () => Promise<void>;
  exportDataToCSV: (customSkus?: SKUItem[]) => void;

  // Auth User Session
  authReady: boolean;
  currentUser: UserSession | null;
  pendingAuthUser: PendingAuthUserState | null;
  loginUser: (username: string, password?: string) => Promise<{ success: boolean; error?: string }>;
  logoutUser: () => void;

  // Inactivity & Session Expiration Security
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  inactivityMinutes: number;
  setInactivityMinutes: (mins: number) => void;
  secondsRemaining: number;
  resetInactivityTimer: () => void;
}

const InventoryContext = createContext<InventoryContextType | undefined>(undefined);

const STORAGE_KEY = 'MP_INVENTORY_SYSTEM_DATA_V1';

const safeLocalGet = (key: string): string | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

const safeLocalSet = (key: string, value: string): void => {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage restriction errors in sandboxed iframes or private mode
  }
};

const safeLocalRemove = (key: string): void => {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restriction errors
  }
};

const safeSessionClear = (): void => {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.clear();
    }
  } catch {
    // Ignore storage restriction errors
  }
};

export const InventoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [searchTerm, setSearchTerm] = useState('');

  // Inactivity timeout configuration (default 15 minutes)
  const [inactivityMinutes, setInactivityMinutesState] = useState<number>(() => {
    const savedMins = safeLocalGet(`${STORAGE_KEY}_inactivity_mins`);
    const parsed = savedMins ? parseInt(savedMins, 10) : 15;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 15;
  });

  const setInactivityMinutes = (mins: number) => {
    setInactivityMinutesState(mins);
    safeLocalSet(`${STORAGE_KEY}_inactivity_mins`, mins.toString());
  };

  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(() => {
    const savedUser = safeLocalGet(`${STORAGE_KEY}_user`);
    const lastActiveStr = safeLocalGet(`${STORAGE_KEY}_last_active`);
    const savedMins = safeLocalGet(`${STORAGE_KEY}_inactivity_mins`);
    const parsedMins = savedMins ? parseInt(savedMins, 10) : 15;
    const limitMins = Number.isFinite(parsedMins) && parsedMins > 0 ? parsedMins : 15;

    if (savedUser && lastActiveStr) {
      const elapsedMs = Date.now() - Number(lastActiveStr);
      if (elapsedMs > limitMins * 60 * 1000) {
        safeLocalRemove(`${STORAGE_KEY}_user`);
        safeLocalRemove(`${STORAGE_KEY}_last_active`);
        return 'Su sesión ha expirado por inactividad. Por favor, vuelva a iniciar sesión.';
      }
    }
    return null;
  });

  const BOOTSTRAPPED_ADMIN_EMAIL = 'r.s.a.k.jenny201518@gmail.com';
  const PAGE_SIZE_TRANSACTIONS = 10000;
  // Load full SKU catalog & reference catalogs so all ingresos, salidas, and inventory totals are exact
  const PAGE_SIZE_SKUS = 5000;
  const PAGE_SIZE_REFERENCE = 1000;
  const PAGE_SIZE_AUDIT = 200;

  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [pendingAuthUser, setPendingAuthUser] = useState<PendingAuthUserState | null>(null);
  const [currentUser, setCurrentUser] = useState<UserSession | null>(null);

  const isBootstrappedAdmin = useMemo(
    () =>
      Boolean(
        currentUser?.role === 'Administrador' &&
          currentUser?.activo !== false &&
          firebaseUser !== null
      ) ||
      Boolean(
        firebaseUser?.email &&
          firebaseUser.emailVerified &&
          firebaseUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
      ),
    [currentUser, firebaseUser]
  );

  const isPasswordProviderUser = (fbUser: FirebaseUser | null): boolean => {
    if (!fbUser || !Array.isArray(fbUser.providerData)) return false;
    return fbUser.providerData.some((p) => p?.providerId === 'password');
  };

  // Helper: evaluate & provision an Email/Password-authenticated user's profile in users/{uid}
  const resolveAndProvisionPasswordProfile = useCallback(
    async (
      fbUser: FirebaseUser
    ): Promise<{
      session: UserSession | null;
      pending: PendingAuthUserState | null;
    }> => {
      const email = (fbUser.email || '').trim().toLowerCase();
      const displayName = fbUser.displayName?.trim() || email.split('@')[0] || 'Usuario';

      // Strictly enforce Email/Password provider only (reject Google OAuth / anonymous sessions)
      if (!email || !isPasswordProviderUser(fbUser)) {
        await signOut(auth).catch(() => {});
        return { session: null, pending: null };
      }

      const isBootstrapEmail = email === BOOTSTRAPPED_ADMIN_EMAIL;
      if (isBootstrapEmail && !fbUser.emailVerified) {
        return {
          session: null,
          pending: {
            uid: fbUser.uid,
            email,
            username: 'admi',
            nombre: displayName,
            reason: 'UNVERIFIED_ADMIN_EMAIL',
          },
        };
      }

      const isBootstrap = isBootstrapEmail && fbUser.emailVerified;
      const userRef = doc(db, 'users', fbUser.uid);
      const nowIso = new Date().toISOString();
      const nowDisplay = new Date().toLocaleString('es-PE');

      const ensureBootstrapUsernameAlias = async () => {
        if (!isBootstrap) return;
        try {
          const aliasDoc: AuthUsernameDoc = {
            username: 'admi',
            loginEmail: email,
            uid: fbUser.uid,
            updatedAt: nowIso,
          };
          await setDoc(doc(db, 'auth_usernames', 'admi'), aliasDoc, { merge: true });
        } catch (aliasErr) {
          reportFirestoreErrorContext(aliasErr, OperationType.WRITE, 'auth_usernames/admi');
        }
      };

      try {
        const existingSnap = await getDoc(userRef);

        if (existingSnap.exists()) {
          const data = existingSnap.data() as Partial<SystemUserItem>;
          const resolvedName = (data.nombre && data.nombre.trim()) || displayName;
          const resolvedUsername =
            (data.username && data.username.trim()) ||
            (isBootstrap ? 'admi' : normalizeUsername(email.split('@')[0] || 'usuario'));
          const resolvedRole: UserSession['role'] = isBootstrap
            ? 'Administrador'
            : data.role === 'Administrador'
              ? 'Administrador'
              : 'Vendedor';
          const isActive = isBootstrap ? true : data.activo === true;

          // Update safe profile metadata ONLY for Administrador (Vendedor is strictly read-only in Firestore)
          if (isBootstrap || resolvedRole === 'Administrador') {
            try {
              if (isBootstrap && (data.role !== 'Administrador' || data.activo !== true || !data.username)) {
                await setDoc(
                  userRef,
                  {
                    nombre: resolvedName,
                    username: resolvedUsername,
                    email,
                    role: 'Administrador',
                    activo: true,
                    lastLoginAt: nowDisplay,
                  },
                  { merge: true }
                );
                await ensureBootstrapUsernameAlias();
              } else {
                await setDoc(
                  userRef,
                  {
                    nombre: resolvedName,
                    lastLoginAt: nowDisplay,
                  },
                  { merge: true }
                );
                if (isBootstrap) {
                  await ensureBootstrapUsernameAlias();
                }
              }
            } catch (writeErr) {
              reportFirestoreErrorContext(writeErr, OperationType.UPDATE, `users/${fbUser.uid}`);
            }
          }

          if (!isActive) {
            return {
              session: null,
              pending: {
                uid: fbUser.uid,
                email,
                username: resolvedUsername,
                nombre: resolvedName,
                reason: data.createdBy ? 'SUSPENDED' : 'PENDING_APPROVAL',
              },
            };
          }

          return {
            session: {
              uid: fbUser.uid,
              username: resolvedUsername,
              nombre: resolvedName,
              email,
              role: resolvedRole,
              activo: true,
            },
            pending: null,
          };
        }

        // First-time sign-in: Bootstrap Admin activates immediately; self-registered users start pending (Vendedor, activo: false)
        const initialUsername = isBootstrap
          ? 'admi'
          : normalizeUsername(email.split('@')[0] || 'usuario').slice(0, 32);
        const newProfile: SystemUserItem = {
          uid: fbUser.uid,
          ownerId: fbUser.uid,
          ...(isValidUsername(initialUsername) ? { username: initialUsername } : {}),
          email,
          nombre: displayName,
          role: isBootstrap ? 'Administrador' : 'Vendedor',
          activo: isBootstrap,
          lastLoginAt: nowDisplay,
          createdAt: nowIso,
        };

        try {
          await setDoc(userRef, cleanFirestoreData(newProfile));
          if (isBootstrap) {
            await ensureBootstrapUsernameAlias();
          }
        } catch (createErr) {
          reportFirestoreErrorContext(createErr, OperationType.CREATE, `users/${fbUser.uid}`);
        }

        if (!isBootstrap) {
          return {
            session: null,
            pending: {
              uid: fbUser.uid,
              email,
              username: initialUsername,
              nombre: displayName,
              reason: 'PENDING_APPROVAL',
            },
          };
        }

        return {
          session: {
            uid: fbUser.uid,
            username: 'admi',
            nombre: displayName,
            email,
            role: 'Administrador',
            activo: true,
          },
          pending: null,
        };
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.GET, `users/${fbUser.uid}`);
        if (isBootstrap) {
          return {
            session: {
              uid: fbUser.uid,
              username: 'admi',
              nombre: displayName,
              email,
              role: 'Administrador',
              activo: true,
            },
            pending: null,
          };
        }
        return {
          session: null,
          pending: {
            uid: fbUser.uid,
            email,
            nombre: displayName,
            reason: 'PENDING_APPROVAL',
          },
        };
      }
    },
    []
  );

  // Sync Firebase Auth state (exclusively Firebase Auth Email/Password; rejects Google OAuth & local bypasses)
  useEffect(() => {
    let active = true;
    // Safety fallback so restricted iframe/IndexedDB delays never leave authReady stuck at false
    const authReadyTimeout = window.setTimeout(() => {
      if (active) {
        setAuthReady(true);
      }
    }, 6000);

    const unsubscribe = onAuthStateChanged(
      auth,
      async (fbUser) => {
        if (!active) return;
        try {
          if (fbUser && !isPasswordProviderUser(fbUser)) {
            await signOut(auth).catch(() => {});
            if (!active) return;
            setFirebaseUser(null);
            setCurrentUser(null);
            setPendingAuthUser(null);
            safeLocalRemove(`${STORAGE_KEY}_user`);
            return;
          }

          setFirebaseUser(fbUser);
          if (!fbUser) {
            setCurrentUser(null);
            setPendingAuthUser(null);
            safeLocalRemove(`${STORAGE_KEY}_user`);
            return;
          }

          const { session, pending } = await resolveAndProvisionPasswordProfile(fbUser);
          if (!active) return;

          if (session) {
            setPendingAuthUser(null);
            setCurrentUser(session);
            safeLocalSet(`${STORAGE_KEY}_user`, JSON.stringify(session));
            safeLocalSet(`${STORAGE_KEY}_last_active`, Date.now().toString());
            lastActivityRef.current = Date.now();
          } else {
            setCurrentUser(null);
            setPendingAuthUser(pending);
            safeLocalRemove(`${STORAGE_KEY}_user`);
          }
        } catch (err) {
          console.error('Error resolviendo estado de autenticación:', err);
          if (!active) return;
          setCurrentUser(null);
          setPendingAuthUser(null);
          safeLocalRemove(`${STORAGE_KEY}_user`);
        } finally {
          if (active) {
            window.clearTimeout(authReadyTimeout);
            setAuthReady(true);
          }
        }
      },
      (authErr) => {
        console.error('Error en Firebase onAuthStateChanged:', authErr);
        if (!active) return;
        window.clearTimeout(authReadyTimeout);
        setFirebaseUser(null);
        setCurrentUser(null);
        setPendingAuthUser(null);
        setAuthReady(true);
      }
    );
    return () => {
      active = false;
      window.clearTimeout(authReadyTimeout);
      unsubscribe();
    };
  }, [resolveAndProvisionPasswordProfile]);

  // Real-time listener on own users/{uid} doc: immediately reflects Admin approval, blocking, or role changes
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const email = (firebaseUser.email || '').trim().toLowerCase();
    const isBootstrapEmail = email === BOOTSTRAPPED_ADMIN_EMAIL;
    if (isBootstrapEmail && !firebaseUser.emailVerified) return;
    const isBootstrap = isBootstrapEmail && firebaseUser.emailVerified;

    const unsubSelf = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<SystemUserItem>;
        const resolvedName =
          (data.nombre && data.nombre.trim()) ||
          firebaseUser.displayName?.trim() ||
          email.split('@')[0] ||
          'Usuario';
        const resolvedUsername =
          (data.username && data.username.trim()) ||
          (isBootstrap ? 'admi' : normalizeUsername(email.split('@')[0] || 'usuario'));
        const resolvedRole: UserSession['role'] = isBootstrap
          ? 'Administrador'
          : data.role === 'Administrador'
            ? 'Administrador'
            : 'Vendedor';
        const isActive = isBootstrap ? true : data.activo === true;

        if (isActive) {
          const nextSession: UserSession = {
            uid: firebaseUser.uid,
            username: resolvedUsername,
            nombre: resolvedName,
            email,
            role: resolvedRole,
            activo: true,
          };
          setPendingAuthUser(null);
          setCurrentUser((prev) => {
            if (
              prev &&
              prev.uid === nextSession.uid &&
              prev.role === nextSession.role &&
              prev.nombre === nextSession.nombre &&
              prev.username === nextSession.username &&
              prev.activo === true
            ) {
              return prev;
            }
            safeLocalSet(`${STORAGE_KEY}_user`, JSON.stringify(nextSession));
            return nextSession;
          });
        } else {
          setCurrentUser(null);
          safeLocalRemove(`${STORAGE_KEY}_user`);
          setPendingAuthUser({
            uid: firebaseUser.uid,
            email,
            username: resolvedUsername,
            nombre: resolvedName,
            reason: data.createdBy ? 'SUSPENDED' : 'PENDING_APPROVAL',
          });
        }
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.GET, `users/${firebaseUser.uid}`);
      }
    );
    return () => unsubSelf();
  }, [authReady, firebaseUser]);

  const lastActivityRef = useRef<number>(Date.now());
  const [secondsRemaining, setSecondsRemaining] = useState<number>(inactivityMinutes * 60);

  const resetInactivityTimer = () => {
    const now = Date.now();
    lastActivityRef.current = now;
    if (currentUser) {
      safeLocalSet(`${STORAGE_KEY}_last_active`, now.toString());
    }
    setSecondsRemaining(inactivityMinutes * 60);
  };

  const clearSessionExpiredMessage = () => {
    setSessionExpiredMessage(null);
  };

  // Activity event listeners to detect active user usage
  useEffect(() => {
    if (!currentUser) return;

    lastActivityRef.current = Date.now();
    safeLocalSet(`${STORAGE_KEY}_last_active`, Date.now().toString());

    let throttleTimer: number | null = null;
    const handleUserActivity = () => {
      if (throttleTimer) return;
      throttleTimer = window.setTimeout(() => {
        throttleTimer = null;
      }, 1000);

      const now = Date.now();
      lastActivityRef.current = now;
      safeLocalSet(`${STORAGE_KEY}_last_active`, now.toString());
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach((ev) => window.addEventListener(ev, handleUserActivity, { passive: true }));

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleUserActivity));
      if (throttleTimer) window.clearTimeout(throttleTimer);
    };
  }, [currentUser]);

  // Periodic check (every 10s) to expire session when inactive duration reached
  useEffect(() => {
    if (!currentUser) return;

    const interval = setInterval(() => {
      const now = Date.now();
      const elapsedMs = now - lastActivityRef.current;
      const totalAllowedMs = inactivityMinutes * 60 * 1000;

      if (elapsedMs >= totalAllowedMs) {
        signOut(auth).catch(() => {});
        setCurrentUser(null);
        safeLocalRemove(`${STORAGE_KEY}_user`);
        safeLocalRemove(`${STORAGE_KEY}_last_active`);
        safeSessionClear();
        setSessionExpiredMessage(
          'Su sesión ha expirado por inactividad. Por favor, vuelva a iniciar sesión.'
        );
      }
    }, 10000);

    return () => clearInterval(interval);
  }, [currentUser, inactivityMinutes]);

  const resolveIdentifierToLoginEmail = async (
    rawIdentifier: string
  ): Promise<{ email: string; username: string | null }> => {
    return resolveLoginIdentifierWithLookup({
      rawIdentifier,
      bootstrapAdminEmail: BOOTSTRAPPED_ADMIN_EMAIL,
      lookupUsernameEmail: async (cleanUsername) => {
        try {
          const aliasSnap = await getDoc(doc(db, 'auth_usernames', cleanUsername));
          if (aliasSnap.exists()) {
            const aliasData = aliasSnap.data() as Partial<AuthUsernameDoc>;
            if (aliasData.loginEmail && isValidRealEmail(aliasData.loginEmail)) {
              return aliasData.loginEmail.trim().toLowerCase();
            }
          }
        } catch {
          // Let helper fall back cleanly for bootstrap alias or raise user-friendly error
        }
        return null;
      },
    });
  };

  const loginUser = async (
    identifier: string,
    password = ''
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await loginWithEmailOrUsername(identifier, password);
    return { success: res.success, error: res.error };
  };

  const resendVerificationEmail = async (): Promise<{
    success: boolean;
    error?: string;
    info?: string;
  }> => {
    if (!auth.currentUser) {
      return { success: false, error: 'No hay una sesión activa para verificar.' };
    }
    try {
      await sendEmailVerification(auth.currentUser);
      return {
        success: true,
        info: `Se envió un nuevo correo de verificación a ${auth.currentUser.email}. Revisa tu bandeja de entrada o spam.`,
      };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/too-many-requests') {
        return {
          success: false,
          error: 'Ya enviamos un correo recientemente. Espera unos minutos antes de solicitar otro.',
        };
      }
      return {
        success: false,
        error: err?.message || 'No se pudo reenviar el correo de verificación.',
      };
    }
  };

  const recheckPendingApproval = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload().catch(() => {});
    await auth.currentUser.getIdToken(true).catch(() => {});
    const { session, pending } = await resolveAndProvisionPasswordProfile(auth.currentUser);
    if (session) {
      setPendingAuthUser(null);
      setCurrentUser(session);
      safeLocalSet(`${STORAGE_KEY}_user`, JSON.stringify(session));
      safeLocalSet(`${STORAGE_KEY}_last_active`, Date.now().toString());
      lastActivityRef.current = Date.now();
    } else {
      setPendingAuthUser(pending);
    }
  };

  const logoutUser = () => {
    signOut(auth).catch(() => {});
    setCurrentUser(null);
    setPendingAuthUser(null);
    setSkus([]);
    setIngresos([]);
    setSalidas([]);
    setDevoluciones([]);
    setVentasDirectas([]);
    setVentasDirectasAbonos([]);
    setProveedores([]);
    setMarcas([]);
    setCategorias([]);
    setClientes([]);
    setAuditLogs([]);
    setSystemUsers([]);
    safeLocalRemove(`${STORAGE_KEY}_user`);
    safeLocalRemove(`${STORAGE_KEY}_last_active`);
    safeSessionClear();
    setSessionExpiredMessage(null);
  };

  // Clear legacy bloated localStorage collection caches (prevent 5MB QuotaExceeded stale desync between PCs)
  useEffect(() => {
    try {
      localStorage.removeItem(`${STORAGE_KEY}_deleted_ids`);
      const legacyCollectionKeys = [
        'skus',
        'ingresos',
        'salidas',
        'devoluciones',
        'ventasDirectas',
        'ventasDirectasAbonos',
        'proveedores',
        'marcas',
        'categorias',
        'clientes',
      ];
      legacyCollectionKeys.forEach((k) => {
        localStorage.removeItem(`${STORAGE_KEY}_${k}`);
      });
    } catch {}
  }, []);

  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('syncing');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [hasPendingWrites, setHasPendingWrites] = useState<boolean>(false);
  const [isFromCache, setIsFromCache] = useState<boolean>(true);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [lastSyncTime, setLastSyncTime] = useState<Date>(new Date());
  const [listenerEpoch, setListenerEpoch] = useState<number>(0);

  const collectionSyncMetaRef = useRef<
    Record<string, { fromCache: boolean; hasPendingWrites: boolean; error: string | null }>
  >({});

  const quotaExceededRef = useRef<boolean>(false);

  const isQuotaError = useCallback((err: any): boolean => {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || err || '').toLowerCase();
    return (
      code === 'resource-exhausted' ||
      msg.includes('quota') ||
      msg.includes('resource-exhausted')
    );
  }, []);

  const formatFirestoreSyncError = useCallback((err: any): string => {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || err || '');
    const lower = msg.toLowerCase();
    if (code === 'resource-exhausted' || lower.includes('quota')) {
      return 'Se alcanzó el límite diario gratuito de lecturas de Firestore (se reinicia a la medianoche hora del Pacífico). Puedes seguir consultando los datos en caché local o ampliar el plan en Firebase.';
    }
    if (code === 'permission-denied' || lower.includes('insufficient permissions')) {
      return 'Sin permisos suficientes en Firestore para sincronizar los datos.';
    }
    if (code === 'unavailable' || lower.includes('offline') || lower.includes('network')) {
      return 'Sin conexión en tiempo real con el servidor. Mostrando datos en caché local.';
    }
    return `Error de sincronización con Firestore: ${msg || code || 'desconocido'}`;
  }, []);

  const recomputeSyncStatus = useCallback(() => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const entries = Object.values(collectionSyncMetaRef.current) as Array<{
      fromCache: boolean;
      hasPendingWrites: boolean;
      error: string | null;
    }>;
    const anyError = entries.find((e) => e.error)?.error || null;
    const anyPending = entries.some((e) => e.hasPendingWrites);
    const coreKeys = ['skus', 'ingresos', 'salidas', 'ventasDirectas'];
    const coreEntries = coreKeys
      .map((k) => collectionSyncMetaRef.current[k])
      .filter((e): e is { fromCache: boolean; hasPendingWrites: boolean; error: string | null } => Boolean(e));
    const coreHasLiveServer = coreEntries.length > 0 && coreEntries.every((e) => !e.fromCache);
    const anyFromCache = coreEntries.length === 0 || coreEntries.some((e) => e.fromCache);

    setHasPendingWrites(anyPending);
    setIsFromCache(anyFromCache);

    if (!online) {
      setSyncStatus('offline_cache');
      setSyncError('Sin conexión a internet. Los cambios se guardarán localmente hasta reconectar.');
      return;
    }
    if (quotaExceededRef.current) {
      setSyncStatus('quota_exceeded');
      setSyncError(
        anyError ||
          'Se alcanzó el límite diario gratuito de lecturas de Firestore (se reinicia a la medianoche hora del Pacífico).'
      );
      return;
    }
    if (anyError) {
      setSyncStatus('error');
      setSyncError(anyError);
      return;
    }
    if (anyPending) {
      setSyncStatus('pending_writes');
      setSyncError(null);
      return;
    }
    if (coreHasLiveServer) {
      setSyncStatus('live');
      setSyncError(null);
      return;
    }
    setSyncStatus('offline_cache');
  }, []);

  const reportFirestoreWriteError = useCallback(
    (colName: string, err: any) => {
      const formatted = formatFirestoreSyncError(err);
      const quotaHit = isQuotaError(err);
      if (quotaHit) {
        quotaExceededRef.current = true;
        console.warn(`Firestore quota reached (${colName}):`, formatted);
      } else {
        console.error(`Error writing to Firestore (${colName}):`, err);
      }
      collectionSyncMetaRef.current[colName] = {
        fromCache: true,
        hasPendingWrites: true,
        error: formatted,
      };
      setSyncError(formatted);
      setSyncStatus(quotaHit ? 'quota_exceeded' : 'error');
    },
    [formatFirestoreSyncError, isQuotaError]
  );

  // Helper to sort ingresos by fechaIngreso descending
  const sortIngresosByDate = (items: IngresoItem[]): IngresoItem[] => {
    return [...items].sort((a, b) => {
      const dateA = a.fechaIngreso || '';
      const dateB = b.fechaIngreso || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const createdA = a.createdAt || '';
      const createdB = b.createdAt || '';
      if (createdA !== createdB) return createdB.localeCompare(createdA);
      return (b.id || '').localeCompare(a.id || '');
    });
  };

  // Helper to sort salidas by fechaSalida descending
  const sortSalidasByDate = (items: SalidaItem[]): SalidaItem[] => {
    return [...items].sort((a, b) => {
      const dateA = a.fechaSalida || '';
      const dateB = b.fechaSalida || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const createdA = a.createdAt || '';
      const createdB = b.createdAt || '';
      if (createdA !== createdB) return createdB.localeCompare(createdA);
      return (b.id || '').localeCompare(a.id || '');
    });
  };

  // Helper to sort devoluciones by fechaIngreso/fechaDespacho descending
  const sortDevolucionesByDate = (items: DevolucionItem[]): DevolucionItem[] => {
    return [...items].sort((a, b) => {
      const dateA = a.fechaIngreso || a.fechaDespacho || '';
      const dateB = b.fechaIngreso || b.fechaDespacho || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const createdA = a.createdAt || '';
      const createdB = b.createdAt || '';
      if (createdA !== createdB) return createdB.localeCompare(createdA);
      return (b.id || '').localeCompare(a.id || '');
    });
  };

  // Rely on Firestore IndexedDB persistentLocalCache + real-time server snapshots as single source of truth
  // (never load stale 5MB-capped localStorage copies or old static seed JSON on boot)
  const getInitialCollection = <T,>(_key: string, _initialFallback: T[]): T[] => {
    return [];
  };

  const lastSyncUpdateRef = useRef<number>(0);
  const markSynced = useCallback(() => {
    const now = Date.now();
    if (now - lastSyncUpdateRef.current > 2000) {
      lastSyncUpdateRef.current = now;
      setLastSyncTime(new Date(now));
    }
  }, []);

  // No-op: Firestore persistentLocalCache (IndexedDB) handles local caching safely without 5MB localStorage limits
  const cacheTimersRef = useRef<Map<string, number>>(new Map());
  const saveToLocalCache = useCallback((_key: string, _data: any) => {}, []);

  const [skus, setSkus] = useState<SKUItem[]>(() => getInitialCollection('skus', initialSKUs));
  const [ingresos, setIngresos] = useState<IngresoItem[]>(() =>
    sortIngresosByDate(getInitialCollection('ingresos', initialIngresos))
  );
  const [salidas, setSalidas] = useState<SalidaItem[]>(() =>
    sortSalidasByDate(getInitialCollection('salidas', initialSalidas))
  );
  const [devoluciones, setDevoluciones] = useState<DevolucionItem[]>(() =>
    sortDevolucionesByDate(getInitialCollection('devoluciones', initialDevoluciones))
  );
  const [ventasDirectas, setVentasDirectas] = useState<VentaDirectaItem[]>(() =>
    getInitialCollection('ventasDirectas', initialVentasDirectas)
  );
  const [ventasDirectasAbonos, setVentasDirectasAbonos] = useState<AbonoVentaDirecta[]>(() =>
    getInitialCollection<AbonoVentaDirecta>('ventasDirectasAbonos', [])
  );
  const [proveedores, setProveedores] = useState<ProveedorItem[]>(() =>
    getInitialCollection('proveedores', initialProveedores)
  );
  const [marcas, setMarcas] = useState<MarcaItem[]>(() =>
    getInitialCollection('marcas', initialMarcas)
  );
  const [categorias, setCategorias] = useState<CategoriaItem[]>(() =>
    getInitialCollection('categorias', initialCategorias)
  );
  const [clientes, setClientes] = useState<ClienteItem[]>(() =>
    getInitialCollection('clientes', initialClientes)
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [systemUsers, setSystemUsers] = useState<SystemUserItem[]>([]);
  const [empresaConfig, setEmpresaConfig] = useState<EmpresaConfig>(() => {
    const saved = safeLocalGet(`${STORAGE_KEY}_empresa_config`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      } catch {}
    }
    return {
      nombreEmpresa: 'CORPORACIÓN M&P S.A.C',
      ruc: '20601234567',
      direccion: 'Av. Garcilaso de la Vega 1348, Lima',
      telefono: '01-423-8899 / 999-888-777',
      email: 'contacto@corporacionmyp.com',
      moneda: 'PEN (S/)',
    };
  });

  // Helper to remove any undefined fields before saving to Firestore (prevents Firestore rejection errors)
  const cleanFirestoreData = <T extends Record<string, any>>(obj: T): T => {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
      return obj.map((item) =>
        item && typeof item === 'object' ? cleanFirestoreData(item) : item ?? ''
      ) as unknown as T;
    }
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value === undefined) {
        cleaned[key] = '';
      } else if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
        cleaned[key] = cleanFirestoreData(value);
      } else {
        cleaned[key] = value;
      }
    }
    return cleaned as T;
  };

  const requireOwnerUid = useCallback((): string => {
    const uid = auth.currentUser?.uid || firebaseUser?.uid || currentUser?.uid || null;
    if (!uid) {
      throw new Error('Debe iniciar sesión con su usuario y contraseña para realizar esta operación.');
    }
    return uid;
  }, [firebaseUser, currentUser]);

  const assertAdminRole = useCallback(
    (actionLabel: string) => {
      if (!isBootstrappedAdmin && currentUser?.role !== 'Administrador') {
        throw new Error(
          `PERMISO_DENEGADO: Solo un Administrador autorizado puede ${actionLabel}.`
        );
      }
    },
    [isBootstrappedAdmin, currentUser]
  );

  const withOwner = useCallback(
    <T extends Record<string, any>>(obj: T, uid?: string): T & { ownerId: string } => {
      const resolvedUid = uid || requireOwnerUid();
      return cleanFirestoreData({
        ...obj,
        ownerId: resolvedUid,
      });
    },
    [requireOwnerUid]
  );

  const activeUid = firebaseUser?.uid || currentUser?.uid || null;
  const isAuthenticated = Boolean(
    authReady && firebaseUser && currentUser && currentUser.activo !== false
  );
  const isAdminSession = Boolean(
    isAuthenticated && (currentUser?.role === 'Administrador' || isBootstrappedAdmin)
  );

  // Refs for real-time abonos, wake/reconnect throttling, and live session revocation
  const ventasDirectasAbonosRef = useRef<AbonoVentaDirecta[]>([]);
  const abonosLiveSyncedRef = useRef<boolean>(false);
  const lastReconnectBumpRef = useRef<number>(0);
  const lastHiddenAtRef = useRef<number | null>(null);
  const logoutUserRef = useRef(logoutUser);
  logoutUserRef.current = logoutUser;

  // Server-side cursor tracking for deterministic Enterprise pagination
  const cursorsRef = useRef<{
    skus: QueryDocumentSnapshot<DocumentData> | null;
    ingresos: QueryDocumentSnapshot<DocumentData> | null;
    salidas: QueryDocumentSnapshot<DocumentData> | null;
    devoluciones: QueryDocumentSnapshot<DocumentData> | null;
    ventasDirectas: QueryDocumentSnapshot<DocumentData> | null;
    auditLogs: QueryDocumentSnapshot<DocumentData> | null;
  }>({
    skus: null,
    ingresos: null,
    salidas: null,
    devoluciones: null,
    ventasDirectas: null,
    auditLogs: null,
  });

  // Extra paginated items stored in a ref so live page-1 snapshots always read the latest
  // paginated pages without re-subscribing any onSnapshot listener when "Cargar más" is clicked
  const extraPagesRef = useRef<{
    skus: SKUItem[];
    ingresos: IngresoItem[];
    salidas: SalidaItem[];
    devoluciones: DevolucionItem[];
    ventasDirectas: VentaDirectaItem[];
  }>({
    skus: [],
    ingresos: [],
    salidas: [],
    devoluciones: [],
    ventasDirectas: [],
  });

  const [collectionCounts, setCollectionCounts] = useState({
    skus: 0,
    ingresos: 0,
    salidas: 0,
    devoluciones: 0,
    ventasDirectas: 0,
    auditLogs: 0,
  });

  const [paginationState, setPaginationState] = useState({
    skus: { hasMore: false, isLoadingMore: false },
    ingresos: { hasMore: false, isLoadingMore: false },
    salidas: { hasMore: false, isLoadingMore: false },
    devoluciones: { hasMore: false, isLoadingMore: false },
    ventasDirectas: { hasMore: false, isLoadingMore: false },
    auditLogs: { hasMore: false, isLoadingMore: false },
  });

  // Track which ventaId abono histories have been fetched on-demand (fallback before live stream arrives)
  const loadedAbonoVentaIdsRef = useRef<Set<string>>(new Set());

  // Etapa 1: Read-only state for distributed dashboard counters (estadisticas/dashboard + shards)
  // NEVER writes or creates these documents during Etapa 1.
  const [dashboardBaseDoc, setDashboardBaseDoc] = useState<DashboardBaseDoc | null>(null);
  const [dashboardShards, setDashboardShards] = useState<DashboardShardDoc[]>([]);

  // Live readiness flags for each synced module (set true when live snapshot delivers data)
  const [loadedModules, setLoadedModules] = useState<Record<LazyModuleKey, boolean>>({
    ingresos: false,
    salidas: false,
    devoluciones: false,
    ventasDirectas: false,
    proveedores: false,
    clientes: false,
    marcasCategorias: false,
    auditLogs: false,
  });

  // Reset paginated pages & caches whenever authenticated user changes
  useEffect(() => {
    cursorsRef.current = {
      skus: null,
      ingresos: null,
      salidas: null,
      devoluciones: null,
      ventasDirectas: null,
      auditLogs: null,
    };
    loadedAbonoVentaIdsRef.current.clear();
    abonosLiveSyncedRef.current = false;
    ventasDirectasAbonosRef.current = [];
    setLoadedModules({
      ingresos: false,
      salidas: false,
      devoluciones: false,
      ventasDirectas: false,
      proveedores: false,
      clientes: false,
      marcasCategorias: false,
      auditLogs: false,
    });
    setDashboardBaseDoc(null);
    setDashboardShards([]);
    extraPagesRef.current = {
      skus: [],
      ingresos: [],
      salidas: [],
      devoluciones: [],
      ventasDirectas: [],
    };
  }, [activeUid]);

  // Lightweight aggregate counts via getCountFromServer (initial fast badge counts before snapshots settle)
  const loadCollectionCounts = useCallback(async (_uid?: string) => {
    if (quotaExceededRef.current) return;
    const isAdminUser = currentUser?.role === 'Administrador' || isBootstrappedAdmin;
    try {
      if (!isAdminUser) {
        const skusCount = await getCountFromServer(collection(db, 'skus'));
        setCollectionCounts({
          skus: skusCount.data().count,
          ingresos: 0,
          salidas: 0,
          devoluciones: 0,
          ventasDirectas: 0,
          auditLogs: 0,
        });
        return;
      }

      const [
        skusCount,
        ingresosCount,
        salidasCount,
        devolucionesCount,
        ventasCount,
        auditCount,
      ] = await Promise.all([
        getCountFromServer(collection(db, 'skus')),
        getCountFromServer(collection(db, 'ingresos')),
        getCountFromServer(collection(db, 'salidas')),
        getCountFromServer(collection(db, 'devoluciones')),
        getCountFromServer(collection(db, 'ventasDirectas')),
        getCountFromServer(collection(db, 'audit_logs')),
      ]);

      setCollectionCounts({
        skus: skusCount.data().count,
        ingresos: ingresosCount.data().count,
        salidas: salidasCount.data().count,
        devoluciones: devolucionesCount.data().count,
        ventasDirectas: ventasCount.data().count,
        auditLogs: auditCount.data().count,
      });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'counts');
    }
  }, [currentUser?.role, isBootstrappedAdmin]);

  // Reference collections are now synced continuously via real-time onSnapshot listeners;
  // keep this helper for explicit manual refresh compatibility without burning redundant reads.
  const loadReferenceCollections = useCallback(async () => {
    if (quotaExceededRef.current || !isAuthenticated) return;
    await enableNetwork(db).catch(() => {});
  }, [isAuthenticated]);

  // Startup server connection check + online/offline + laptop sleep/tab-focus auto-reconnect
  useEffect(() => {
    if (!isAuthenticated || !activeUid) return;
    let active = true;

    testFirestoreConnection().then((res) => {
      if (!active) return;
      if (!res.ok) {
        const quotaHit = isQuotaError({
          code: res.errorCode,
          message: res.errorMessage,
        });
        if (quotaHit) {
          quotaExceededRef.current = true;
        }
        const formatted = formatFirestoreSyncError({
          code: res.errorCode,
          message: res.errorMessage,
        });
        setSyncError(formatted);
        setSyncStatus(quotaHit ? 'quota_exceeded' : 'offline_cache');
      } else {
        quotaExceededRef.current = false;
      }
    });

    const reconnectStreamIfNeeded = (minThrottleMs: number) => {
      if (quotaExceededRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      enableNetwork(db).catch(() => {});
      const entries = Object.values(collectionSyncMetaRef.current) as Array<{
        fromCache: boolean;
        hasPendingWrites: boolean;
        error: string | null;
      }>;
      const needsReattach = entries.length > 0 && entries.some((e) => Boolean(e.error) || e.fromCache);
      const now = Date.now();
      if (needsReattach && now - lastReconnectBumpRef.current >= minThrottleMs) {
        lastReconnectBumpRef.current = now;
        setListenerEpoch((n) => n + 1);
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      reconnectStreamIfNeeded(5000);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline_cache');
      setSyncError('Sin conexión a internet. Los cambios se guardarán localmente hasta reconectar.');
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAtRef.current = Date.now();
        return;
      }
      const hiddenDuration = lastHiddenAtRef.current ? Date.now() - lastHiddenAtRef.current : 0;
      lastHiddenAtRef.current = null;
      if (hiddenDuration >= 8000) {
        reconnectStreamIfNeeded(15000);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, activeUid, formatFirestoreSyncError, isQuotaError]);

  // Load lightweight aggregate counts once after login (real-time snapshots keep them live afterward)
  useEffect(() => {
    if (!isAuthenticated || !activeUid) return;
    loadCollectionCounts(activeUid);
  }, [isAuthenticated, activeUid, loadCollectionCounts]);

  // Helper to merge live page-1 snapshot items with cursor-paginated older pages without duplicates
  const mergeUniqueById = <T extends { id: string }>(primary: T[], older: T[]): T[] => {
    if (older.length === 0) return primary;
    const seen = new Set(primary.map((item) => item.id));
    const merged = [...primary];
    for (let i = 0; i < older.length; i++) {
      if (!seen.has(older[i].id)) {
        seen.add(older[i].id);
        merged.push(older[i]);
      }
    }
    return merged;
  };

  // Combined live financial summary (zero contention: derived from loaded SKUs + base + shards)
  const dashboardFinancialSummary = useMemo(
    () => computeLiveSkuInventorySummary(skus, dashboardBaseDoc, dashboardShards),
    [skus, dashboardBaseDoc, dashboardShards]
  );
  const dashboardStatsInitialized = dashboardFinancialSummary.initialized;
  const maintenanceWriteLock = dashboardFinancialSummary.maintenanceWriteLock;

  const assertNotInMaintenanceLock = useCallback(() => {
    const check = validateMaintenanceWriteLockState(dashboardBaseDoc);
    if (!check.allowed) {
      throw new Error(check.reason || 'MANTENIMIENTO_ACTIVO: Inventario temporalmente bloqueado.');
    }
  }, [dashboardBaseDoc]);

  // Activates on-demand live streams (audit_logs when Reportes & Auditoría is opened)
  const activateModule = useCallback(
    (tab: ModuleTab) => {
      if (!isAuthenticated || !isAdminSession) return;
      if (tab === 'reportes' || tab === 'auditoria') {
        setLoadedModules((prev) => (prev.auditLogs ? prev : { ...prev, auditLogs: true }));
      }
    },
    [isAuthenticated, isAdminSession]
  );

  // Shared snapshot metadata helpers (stable callbacks so live listeners never re-subscribe)
  const recordSnapshotMeta = useCallback(
    (colName: string, meta: { fromCache: boolean; hasPendingWrites: boolean }) => {
      if (!meta.fromCache) {
        quotaExceededRef.current = false;
      }
      collectionSyncMetaRef.current[colName] = {
        fromCache: meta.fromCache,
        hasPendingWrites: meta.hasPendingWrites,
        error: null,
      };
      if (!meta.fromCache && !meta.hasPendingWrites) {
        markSynced();
      }
      recomputeSyncStatus();
    },
    [markSynced, recomputeSyncStatus]
  );

  const recordSnapshotError = useCallback(
    (colName: string, err: any) => {
      reportFirestoreErrorContext(err, OperationType.LIST, colName);
      const quotaHit = isQuotaError(err);
      if (quotaHit) {
        quotaExceededRef.current = true;
      }
      collectionSyncMetaRef.current[colName] = {
        fromCache: true,
        hasPendingWrites: collectionSyncMetaRef.current[colName]?.hasPendingWrites || false,
        error: formatFirestoreSyncError(err),
      };
      recomputeSyncStatus();
    },
    [formatFirestoreSyncError, isQuotaError, recomputeSyncStatus]
  );

  // Listener 1 (always live for Admin & Vendedor): Full SKU catalog
  useEffect(() => {
    if (!isAuthenticated) return;
    const unsubSkus = onSnapshot(
      query(collection(db, 'skus'), orderBy('sku', 'asc'), limit(PAGE_SIZE_SKUS)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!cursorsRef.current.skus && snapshot.docs.length > 0) {
          cursorsRef.current.skus = snapshot.docs[snapshot.docs.length - 1];
        }
        const hasMore = snapshot.docs.length === PAGE_SIZE_SKUS;
        setPaginationState((prev) => ({
          ...prev,
          skus: { ...prev.skus, hasMore },
        }));
        const seenSkus = new Set<string>();
        const pageItems = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as SKUItem))
          .filter((item) => {
            if (!item.id || !item.sku || !item.sku.trim()) return false;
            const key = item.sku.trim().toUpperCase();
            if (seenSkus.has(key)) return false;
            seenSkus.add(key);
            return true;
          });
        const merged = mergeUniqueById(pageItems, extraPagesRef.current.skus);
        setSkus(merged);
        if (!hasMore) {
          setCollectionCounts((prev) =>
            prev.skus === merged.length ? prev : { ...prev, skus: merged.length }
          );
        }
        recordSnapshotMeta('skus', snapshot.metadata);
      },
      (err) => recordSnapshotError('skus', err)
    );
    return () => unsubSkus();
  }, [isAuthenticated, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 2 (strictly read-only, Admin & Vendedor): estadisticas/dashboard base document
  useEffect(() => {
    if (!isAuthenticated) {
      setDashboardBaseDoc(null);
      return;
    }
    const unsubBase = onSnapshot(
      getDashboardBaseDocRef(db),
      (snap) => {
        if (snap.exists()) {
          setDashboardBaseDoc(snap.data() as DashboardBaseDoc);
        } else {
          setDashboardBaseDoc(null);
        }
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.GET, 'estadisticas/dashboard');
      }
    );
    return () => unsubBase();
  }, [isAuthenticated, listenerEpoch]);

  // Listener 2b (strictly read-only, Admin & Vendedor): estadisticas/dashboard/shards — ONLY subscribes once Etapa 2 initializes base doc
  const isBaseDocVersionReady = Boolean(
    dashboardBaseDoc && Number(dashboardBaseDoc.schemaVersion || 0) >= DASHBOARD_SCHEMA_VERSION
  );
  useEffect(() => {
    if (!isAuthenticated || !isBaseDocVersionReady) {
      setDashboardShards([]);
      return;
    }
    const unsubShards = onSnapshot(
      getDashboardShardsCollectionRef(db),
      (snap) => {
        setDashboardShards(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }) as DashboardShardDoc)
        );
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.LIST, 'estadisticas/dashboard/shards');
      }
    );
    return () => unsubShards();
  }, [isAuthenticated, isBaseDocVersionReady, listenerEpoch]);

  // Core movement streams are always live for Admin (and for Vendedor only while Etapa 2 counters are not yet initialized)
  const shouldStreamMovements = isAuthenticated && (isAdminSession || !dashboardStatsInitialized);

  // Listener 3 (real-time): Ingresos — ALL registered ingresos sorted in memory
  useEffect(() => {
    if (!shouldStreamMovements) return;
    const unsubIngresos = onSnapshot(
      query(collection(db, 'ingresos'), limit(PAGE_SIZE_TRANSACTIONS)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!cursorsRef.current.ingresos && snapshot.docs.length > 0) {
          cursorsRef.current.ingresos = snapshot.docs[snapshot.docs.length - 1];
        }
        const hasMore = snapshot.docs.length === PAGE_SIZE_TRANSACTIONS;
        setPaginationState((prev) => ({
          ...prev,
          ingresos: { ...prev.ingresos, hasMore },
        }));
        const pageItems = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as IngresoItem))
          .filter((item) => item.id);
        const merged = sortIngresosByDate(mergeUniqueById(pageItems, extraPagesRef.current.ingresos));
        setIngresos(merged);
        setLoadedModules((prev) => (prev.ingresos ? prev : { ...prev, ingresos: true }));
        if (!hasMore) {
          setCollectionCounts((prev) =>
            prev.ingresos === merged.length ? prev : { ...prev, ingresos: merged.length }
          );
        }
        recordSnapshotMeta('ingresos', snapshot.metadata);
      },
      (err) => recordSnapshotError('ingresos', err)
    );
    return () => unsubIngresos();
  }, [shouldStreamMovements, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 4 (real-time): Salidas — ALL registered salidas sorted in memory
  useEffect(() => {
    if (!shouldStreamMovements) return;
    const unsubSalidas = onSnapshot(
      query(collection(db, 'salidas'), limit(PAGE_SIZE_TRANSACTIONS)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!cursorsRef.current.salidas && snapshot.docs.length > 0) {
          cursorsRef.current.salidas = snapshot.docs[snapshot.docs.length - 1];
        }
        const hasMore = snapshot.docs.length === PAGE_SIZE_TRANSACTIONS;
        setPaginationState((prev) => ({
          ...prev,
          salidas: { ...prev.salidas, hasMore },
        }));
        const pageItems = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as SalidaItem))
          .filter((item) => item.id);
        const merged = sortSalidasByDate(mergeUniqueById(pageItems, extraPagesRef.current.salidas));
        setSalidas(merged);
        setLoadedModules((prev) => (prev.salidas ? prev : { ...prev, salidas: true }));
        if (!hasMore) {
          setCollectionCounts((prev) =>
            prev.salidas === merged.length ? prev : { ...prev, salidas: merged.length }
          );
        }
        recordSnapshotMeta('salidas', snapshot.metadata);
      },
      (err) => recordSnapshotError('salidas', err)
    );
    return () => unsubSalidas();
  }, [shouldStreamMovements, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 5 (real-time): Devoluciones — ALL registered devoluciones sorted in memory
  useEffect(() => {
    if (!shouldStreamMovements) return;
    const unsubDevoluciones = onSnapshot(
      query(collection(db, 'devoluciones'), limit(PAGE_SIZE_TRANSACTIONS)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!cursorsRef.current.devoluciones && snapshot.docs.length > 0) {
          cursorsRef.current.devoluciones = snapshot.docs[snapshot.docs.length - 1];
        }
        const hasMore = snapshot.docs.length === PAGE_SIZE_TRANSACTIONS;
        setPaginationState((prev) => ({
          ...prev,
          devoluciones: { ...prev.devoluciones, hasMore },
        }));
        const pageItems = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as DevolucionItem))
          .filter((item) => item.id);
        const merged = sortDevolucionesByDate(
          mergeUniqueById(pageItems, extraPagesRef.current.devoluciones)
        );
        setDevoluciones(merged);
        setLoadedModules((prev) => (prev.devoluciones ? prev : { ...prev, devoluciones: true }));
        if (!hasMore) {
          setCollectionCounts((prev) =>
            prev.devoluciones === merged.length ? prev : { ...prev, devoluciones: merged.length }
          );
        }
        recordSnapshotMeta('devoluciones', snapshot.metadata);
      },
      (err) => recordSnapshotError('devoluciones', err)
    );
    return () => unsubDevoluciones();
  }, [shouldStreamMovements, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 6 (real-time, Admin only): Ventas Directas — instant sync across devices
  useEffect(() => {
    if (!isAdminSession) return;
    const unsubVentas = onSnapshot(
      query(collection(db, 'ventasDirectas'), limit(PAGE_SIZE_TRANSACTIONS)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!cursorsRef.current.ventasDirectas && snapshot.docs.length > 0) {
          cursorsRef.current.ventasDirectas = snapshot.docs[snapshot.docs.length - 1];
        }
        const hasMore = snapshot.docs.length === PAGE_SIZE_TRANSACTIONS;
        setPaginationState((prev) => ({
          ...prev,
          ventasDirectas: { ...prev.ventasDirectas, hasMore },
        }));
        const pageItems = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as VentaDirectaItem))
          .filter((item) => item.id);
        const merged = mergeUniqueById(pageItems, extraPagesRef.current.ventasDirectas).sort((a, b) =>
          (b.fechaPedido || b.createdAt || '').localeCompare(a.fechaPedido || a.createdAt || '')
        );
        setVentasDirectas(merged);
        setLoadedModules((prev) => (prev.ventasDirectas ? prev : { ...prev, ventasDirectas: true }));
        if (!hasMore) {
          setCollectionCounts((prev) =>
            prev.ventasDirectas === merged.length ? prev : { ...prev, ventasDirectas: merged.length }
          );
        }
        recordSnapshotMeta('ventasDirectas', snapshot.metadata);
      },
      (err) => recordSnapshotError('ventasDirectas', err)
    );
    return () => unsubVentas();
  }, [isAdminSession, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 7 (real-time, Admin only): Ventas Directas Abonos — instant payment sync across devices
  useEffect(() => {
    if (!isAdminSession) return;
    const unsubAbonos = onSnapshot(
      query(collection(db, 'ventasDirectasAbonos'), limit(PAGE_SIZE_TRANSACTIONS)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as AbonoVentaDirecta))
          .filter((a) => a.id && a.ventaId)
          .sort((a, b) => (a.fechaHora || '').localeCompare(b.fechaHora || ''));
        ventasDirectasAbonosRef.current = items;
        abonosLiveSyncedRef.current = true;
        setVentasDirectasAbonos(items);
        recordSnapshotMeta('ventasDirectasAbonos', snapshot.metadata);
      },
      (err) => recordSnapshotError('ventasDirectasAbonos', err)
    );
    return () => unsubAbonos();
  }, [isAdminSession, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 8 (real-time, Admin only): Proveedores — always live (eliminates Proveedores: 0 and syncs live)
  useEffect(() => {
    if (!isAdminSession) return;
    const unsubProveedores = onSnapshot(
      query(collection(db, 'proveedores'), limit(PAGE_SIZE_REFERENCE)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as ProveedorItem))
          .filter((item) => item.id);
        setProveedores(items);
        setLoadedModules((prev) => (prev.proveedores ? prev : { ...prev, proveedores: true }));
        recordSnapshotMeta('proveedores', snapshot.metadata);
      },
      (err) => recordSnapshotError('proveedores', err)
    );
    return () => unsubProveedores();
  }, [isAdminSession, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 9 (real-time, Admin only): Clientes — instant sync across devices
  useEffect(() => {
    if (!isAdminSession) return;
    const unsubClientes = onSnapshot(
      query(collection(db, 'clientes'), limit(PAGE_SIZE_REFERENCE)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as ClienteItem))
          .filter((item) => item.id);
        setClientes(items);
        setLoadedModules((prev) => (prev.clientes ? prev : { ...prev, clientes: true }));
        recordSnapshotMeta('clientes', snapshot.metadata);
      },
      (err) => recordSnapshotError('clientes', err)
    );
    return () => unsubClientes();
  }, [isAdminSession, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 10 (real-time, Admin & Vendedor): Marcas & Categorías — shared inventory filters
  useEffect(() => {
    if (!isAuthenticated) return;
    const unsubMarcas = onSnapshot(
      query(collection(db, 'marcas'), limit(PAGE_SIZE_REFERENCE)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const seenMarcas = new Set<string>();
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as MarcaItem))
          .filter((item) => {
            if (!item.id || !item.nombre || !item.nombre.trim()) return false;
            const k = item.nombre.trim().toUpperCase();
            if (seenMarcas.has(k)) return false;
            seenMarcas.add(k);
            return true;
          });
        setMarcas(items);
        setLoadedModules((prev) =>
          prev.marcasCategorias ? prev : { ...prev, marcasCategorias: true }
        );
        recordSnapshotMeta('marcas', snapshot.metadata);
      },
      (err) => recordSnapshotError('marcas', err)
    );

    const unsubCategorias = onSnapshot(
      query(collection(db, 'categorias'), limit(PAGE_SIZE_REFERENCE)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const seenCats = new Set<string>();
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as CategoriaItem))
          .filter((item) => {
            if (!item.id || !item.nombre || !item.nombre.trim()) return false;
            const k = item.nombre.trim().toUpperCase();
            if (seenCats.has(k)) return false;
            seenCats.add(k);
            return true;
          });
        setCategorias(items);
        setLoadedModules((prev) =>
          prev.marcasCategorias ? prev : { ...prev, marcasCategorias: true }
        );
        recordSnapshotMeta('categorias', snapshot.metadata);
      },
      (err) => recordSnapshotError('categorias', err)
    );

    return () => {
      unsubMarcas();
      unsubCategorias();
    };
  }, [isAuthenticated, listenerEpoch, recordSnapshotMeta, recordSnapshotError]);

  // Listener 11 (real-time, Admin only): Configuración de empresa
  useEffect(() => {
    if (!isAdminSession) return;
    const unsubConfig = onSnapshot(
      doc(db, 'configuracion', 'empresa'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as EmpresaConfig;
          setEmpresaConfig(data);
          safeLocalSet(`${STORAGE_KEY}_empresa_config`, JSON.stringify(data));
        }
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.GET, 'configuracion/empresa');
      }
    );
    return () => unsubConfig();
  }, [isAdminSession, listenerEpoch]);

  // Listener 12 (real-time, Admin only): System users directory
  useEffect(() => {
    if (!isAdminSession) return;
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(100)),
      (snapshot) => {
        setSystemUsers(
          snapshot.docs
            .map((d) => ({ uid: d.id, ...d.data() } as SystemUserItem))
            .filter((item) => item.uid)
        );
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.LIST, 'users');
      }
    );
    return () => unsubUsers();
  }, [isAdminSession, listenerEpoch]);

  // Listener 13 (real-time, Admin & Vendedor): Live watch on own user profile for instant role/status enforcement
  useEffect(() => {
    if (!isAuthenticated || !activeUid) return;
    const unsubSelf = onSnapshot(
      doc(db, 'users', activeUid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<SystemUserItem>;
        if (!isBootstrappedAdmin && data.activo === false) {
          setSessionExpiredMessage(
            'Tu cuenta fue desactivada por un Administrador. Contacta al administrador del sistema.'
          );
          logoutUserRef.current();
          return;
        }
        setCurrentUser((prev) => {
          if (!prev || prev.uid !== activeUid) return prev;
          const nextRole =
            isBootstrappedAdmin
              ? 'Administrador'
              : data.role === 'Administrador'
                ? 'Administrador'
                : 'Vendedor';
          const nextNombre = typeof data.nombre === 'string' && data.nombre.trim() ? data.nombre.trim() : prev.nombre;
          const nextUsername = typeof data.username === 'string' && data.username.trim() ? data.username.trim() : prev.username;
          if (
            prev.role === nextRole &&
            prev.nombre === nextNombre &&
            prev.username === nextUsername
          ) {
            return prev;
          }
          const updated = {
            ...prev,
            role: nextRole,
            nombre: nextNombre,
            username: nextUsername,
          };
          safeLocalSet(`${STORAGE_KEY}_user`, JSON.stringify(updated));
          return updated;
        });
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.GET, `users/${activeUid}`);
      }
    );
    return () => unsubSelf();
  }, [isAuthenticated, activeUid, isBootstrappedAdmin, listenerEpoch]);

  // Listener 14 (real-time when Reportes & Auditoría is opened, Admin only): Audit logs
  useEffect(() => {
    if (!isAdminSession || !loadedModules.auditLogs) return;
    const unsubAudit = onSnapshot(
      query(
        collection(db, 'audit_logs'),
        orderBy('timestamp', 'desc'),
        limit(PAGE_SIZE_AUDIT)
      ),
      (snapshot) => {
        if (!cursorsRef.current.auditLogs && snapshot.docs.length > 0) {
          cursorsRef.current.auditLogs = snapshot.docs[snapshot.docs.length - 1];
        }
        const hasMore = snapshot.docs.length === PAGE_SIZE_AUDIT;
        setPaginationState((prev) => ({
          ...prev,
          auditLogs: { hasMore, isLoadingMore: false },
        }));
        const items = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as AuditLogItem))
          .filter((item) => item.id);
        setAuditLogs(items);
        if (!hasMore) {
          setCollectionCounts((prev) =>
            prev.auditLogs === items.length ? prev : { ...prev, auditLogs: items.length }
          );
        }
      },
      (err) => {
        reportFirestoreErrorContext(err, OperationType.LIST, 'audit_logs');
      }
    );
    return () => unsubAudit();
  }, [isAdminSession, loadedModules.auditLogs, listenerEpoch]);

  // Deterministic cursor-paginated loaders ("Cargar más")
  const loadMoreSkus = useCallback(async () => {
    if (!isAuthenticated || !cursorsRef.current.skus || paginationState.skus.isLoadingMore) return;
    setPaginationState((prev) => ({ ...prev, skus: { ...prev.skus, isLoadingMore: true } }));
    try {
      const snap = await getDocs(
        query(
          collection(db, 'skus'),
          orderBy('sku', 'asc'),
          startAfter(cursorsRef.current.skus),
          limit(PAGE_SIZE_SKUS)
        )
      );
      const nextItems = snap.docs.map((d) => ({ id: d.id, ...d.data() } as SKUItem));
      if (snap.docs.length > 0) {
        cursorsRef.current.skus = snap.docs[snap.docs.length - 1];
        extraPagesRef.current.skus = mergeUniqueById(extraPagesRef.current.skus, nextItems);
        setSkus((prev) => mergeUniqueById(prev, nextItems));
      }
      setPaginationState((prev) => ({
        ...prev,
        skus: { hasMore: snap.docs.length === PAGE_SIZE_SKUS, isLoadingMore: false },
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'skus');
      setPaginationState((prev) => ({ ...prev, skus: { ...prev.skus, isLoadingMore: false } }));
    }
  }, [isAuthenticated, paginationState.skus.isLoadingMore]);

  const loadMoreIngresos = useCallback(async () => {
    if (!isAuthenticated || !cursorsRef.current.ingresos || paginationState.ingresos.isLoadingMore) return;
    setPaginationState((prev) => ({ ...prev, ingresos: { ...prev.ingresos, isLoadingMore: true } }));
    try {
      const snap = await getDocs(
        query(
          collection(db, 'ingresos'),
          orderBy('fechaIngreso', 'desc'),
          startAfter(cursorsRef.current.ingresos),
          limit(PAGE_SIZE_TRANSACTIONS)
        )
      );
      const nextItems = snap.docs.map((d) => ({ id: d.id, ...d.data() } as IngresoItem));
      if (snap.docs.length > 0) {
        cursorsRef.current.ingresos = snap.docs[snap.docs.length - 1];
        extraPagesRef.current.ingresos = mergeUniqueById(extraPagesRef.current.ingresos, nextItems);
        setIngresos((prev) => sortIngresosByDate(mergeUniqueById(prev, nextItems)));
      }
      setPaginationState((prev) => ({
        ...prev,
        ingresos: {
          hasMore: snap.docs.length === PAGE_SIZE_TRANSACTIONS,
          isLoadingMore: false,
        },
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'ingresos');
      setPaginationState((prev) => ({
        ...prev,
        ingresos: { ...prev.ingresos, isLoadingMore: false },
      }));
    }
  }, [isAuthenticated, paginationState.ingresos.isLoadingMore]);

  const loadMoreSalidas = useCallback(async () => {
    if (!isAuthenticated || !cursorsRef.current.salidas || paginationState.salidas.isLoadingMore) return;
    setPaginationState((prev) => ({ ...prev, salidas: { ...prev.salidas, isLoadingMore: true } }));
    try {
      const snap = await getDocs(
        query(
          collection(db, 'salidas'),
          orderBy('fechaSalida', 'desc'),
          startAfter(cursorsRef.current.salidas),
          limit(PAGE_SIZE_TRANSACTIONS)
        )
      );
      const nextItems = snap.docs.map((d) => ({ id: d.id, ...d.data() } as SalidaItem));
      if (snap.docs.length > 0) {
        cursorsRef.current.salidas = snap.docs[snap.docs.length - 1];
        extraPagesRef.current.salidas = mergeUniqueById(extraPagesRef.current.salidas, nextItems);
        setSalidas((prev) => sortSalidasByDate(mergeUniqueById(prev, nextItems)));
      }
      setPaginationState((prev) => ({
        ...prev,
        salidas: {
          hasMore: snap.docs.length === PAGE_SIZE_TRANSACTIONS,
          isLoadingMore: false,
        },
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'salidas');
      setPaginationState((prev) => ({
        ...prev,
        salidas: { ...prev.salidas, isLoadingMore: false },
      }));
    }
  }, [isAuthenticated, paginationState.salidas.isLoadingMore]);

  const loadMoreDevoluciones = useCallback(async () => {
    if (
      !isAuthenticated ||
      !cursorsRef.current.devoluciones ||
      paginationState.devoluciones.isLoadingMore
    )
      return;
    setPaginationState((prev) => ({
      ...prev,
      devoluciones: { ...prev.devoluciones, isLoadingMore: true },
    }));
    try {
      const snap = await getDocs(
        query(
          collection(db, 'devoluciones'),
          orderBy('createdAt', 'desc'),
          startAfter(cursorsRef.current.devoluciones),
          limit(PAGE_SIZE_TRANSACTIONS)
        )
      );
      const nextItems = snap.docs.map((d) => ({ id: d.id, ...d.data() } as DevolucionItem));
      if (snap.docs.length > 0) {
        cursorsRef.current.devoluciones = snap.docs[snap.docs.length - 1];
        extraPagesRef.current.devoluciones = mergeUniqueById(
          extraPagesRef.current.devoluciones,
          nextItems
        );
        setDevoluciones((prev) => sortDevolucionesByDate(mergeUniqueById(prev, nextItems)));
      }
      setPaginationState((prev) => ({
        ...prev,
        devoluciones: {
          hasMore: snap.docs.length === PAGE_SIZE_TRANSACTIONS,
          isLoadingMore: false,
        },
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'devoluciones');
      setPaginationState((prev) => ({
        ...prev,
        devoluciones: { ...prev.devoluciones, isLoadingMore: false },
      }));
    }
  }, [isAuthenticated, paginationState.devoluciones.isLoadingMore]);

  const loadMoreVentasDirectas = useCallback(async () => {
    if (
      !isAuthenticated ||
      !cursorsRef.current.ventasDirectas ||
      paginationState.ventasDirectas.isLoadingMore
    )
      return;
    setPaginationState((prev) => ({
      ...prev,
      ventasDirectas: { ...prev.ventasDirectas, isLoadingMore: true },
    }));
    try {
      const snap = await getDocs(
        query(
          collection(db, 'ventasDirectas'),
          orderBy('fechaPedido', 'desc'),
          startAfter(cursorsRef.current.ventasDirectas),
          limit(PAGE_SIZE_TRANSACTIONS)
        )
      );
      const nextItems = snap.docs.map((d) => ({ id: d.id, ...d.data() } as VentaDirectaItem));
      if (snap.docs.length > 0) {
        cursorsRef.current.ventasDirectas = snap.docs[snap.docs.length - 1];
        extraPagesRef.current.ventasDirectas = mergeUniqueById(
          extraPagesRef.current.ventasDirectas,
          nextItems
        );
        setVentasDirectas((prev) => mergeUniqueById(prev, nextItems));
      }
      setPaginationState((prev) => ({
        ...prev,
        ventasDirectas: {
          hasMore: snap.docs.length === PAGE_SIZE_TRANSACTIONS,
          isLoadingMore: false,
        },
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'ventasDirectas');
      setPaginationState((prev) => ({
        ...prev,
        ventasDirectas: { ...prev.ventasDirectas, isLoadingMore: false },
      }));
    }
  }, [isAuthenticated, paginationState.ventasDirectas.isLoadingMore]);

  const loadMoreAuditLogs = useCallback(async () => {
    if (!isAuthenticated || !cursorsRef.current.auditLogs || paginationState.auditLogs.isLoadingMore)
      return;
    setPaginationState((prev) => ({
      ...prev,
      auditLogs: { ...prev.auditLogs, isLoadingMore: true },
    }));
    try {
      const snap = await getDocs(
        query(
          collection(db, 'audit_logs'),
          orderBy('timestamp', 'desc'),
          startAfter(cursorsRef.current.auditLogs),
          limit(PAGE_SIZE_AUDIT)
        )
      );
      const nextItems = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AuditLogItem));
      if (snap.docs.length > 0) {
        cursorsRef.current.auditLogs = snap.docs[snap.docs.length - 1];
        setAuditLogs((prev) => mergeUniqueById(prev, nextItems));
      }
      setPaginationState((prev) => ({
        ...prev,
        auditLogs: { hasMore: snap.docs.length === PAGE_SIZE_AUDIT, isLoadingMore: false },
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.LIST, 'audit_logs');
      setPaginationState((prev) => ({
        ...prev,
        auditLogs: { ...prev.auditLogs, isLoadingMore: false },
      }));
    }
  }, [isAuthenticated, paginationState.auditLogs.isLoadingMore]);

  // Stable payment history reader: serves live synced abonos instantly without re-fetching or resetting forms
  const loadAbonosForVenta = useCallback(
    async (ventaId: string): Promise<AbonoVentaDirecta[]> => {
      if (!isAuthenticated || !ventaId) return [];
      if (abonosLiveSyncedRef.current || loadedAbonoVentaIdsRef.current.has(ventaId)) {
        return ventasDirectasAbonosRef.current.filter((a) => a.ventaId === ventaId);
      }
      try {
        const snap = await getDocs(
          query(
            collection(db, 'ventasDirectasAbonos'),
            where('ventaId', '==', ventaId),
            limit(100)
          )
        );
        const fetched = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as AbonoVentaDirecta))
          .filter((a) => a.id && a.ventaId)
          .sort((a, b) => (a.fechaHora || '').localeCompare(b.fechaHora || ''));
        loadedAbonoVentaIdsRef.current.add(ventaId);
        if (fetched.length > 0) {
          const merged = mergeUniqueById(ventasDirectasAbonosRef.current, fetched);
          ventasDirectasAbonosRef.current = merged;
          setVentasDirectasAbonos(merged);
        }
        return fetched;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.LIST, `ventasDirectasAbonos?ventaId=${ventaId}`);
        return [];
      }
    },
    [isAuthenticated]
  );

  // On-demand read-only loader for available acquisition lots of a single SKU (for dispatch/serial inspection)
  const loadAvailableUnitsForSku = useCallback(
    async (skuCode: string): Promise<IngresoItem[]> => {
      if (!isAuthenticated || !skuCode) return [];
      const skuUpper = skuCode.trim().toUpperCase();
      try {
        const snap = await getDocs(
          query(
            collection(db, 'ingresos'),
            where('sku', '==', skuUpper),
            where('estadoUnidad', '==', 'DISPONIBLE'),
            limit(200)
          )
        );
        return snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as IngresoItem))
          .sort((a, b) => (a.fechaIngreso || '').localeCompare(b.fechaIngreso || ''));
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.LIST, `ingresos?sku=${skuUpper}&estadoUnidad=DISPONIBLE`);
        return [];
      }
    },
    [isAuthenticated]
  );

  // Etapa 1: Admin-only strictly READ-ONLY PEPS/FIFO simulation (ZERO writes to Firebase)
  const runAdminPepsSimulation = useCallback(
    async (onProgress?: ReconciliationProgressCallback): Promise<ReconciliationSimulationReport> => {
      if (!isAuthenticated || currentUser?.role !== 'Administrador') {
        throw new Error('Solo un usuario con perfil Administrador puede ejecutar la simulación PEPS/FIFO.');
      }
      return runPepsReconciliationSimulation(db, onProgress);
    },
    [isAuthenticated, currentUser?.role]
  );

  // Etapa 1: Admin-only strictly READ-ONLY full database backup with SHA-256 checksum
  const createAdminFullBackup = useCallback(
    async (onProgress?: ReconciliationProgressCallback): Promise<FullBackupResult> => {
      if (!isAuthenticated || currentUser?.role !== 'Administrador') {
        throw new Error('Solo un usuario con perfil Administrador puede generar copias de seguridad.');
      }
      return createAndDownloadFullBackupReadOnly(
        db,
        currentUser?.nombre || currentUser?.username || 'Administrador',
        onProgress
      );
    },
    [isAuthenticated, currentUser?.role, currentUser?.nombre, currentUser?.username]
  );

  // Cleanup pending idle cache timers on unmount
  useEffect(() => {
    return () => {
      cacheTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      cacheTimersRef.current.clear();
    };
  }, []);

  // Memoized unified list of physical units (UnidadInventario) — O(U + S)
  const inventoryUnits = useMemo(() => {
    return buildInventoryUnits(ingresos, salidas, devoluciones, skus);
  }, [ingresos, salidas, devoluciones, skus]);

  // Memoized stock index mapping SKU code to authoritative stock count (O(N))
  const stockBySkuMap = useMemo(() => {
    const map = new Map<string, number>();

    // 1. Gather all unique SKU codes from both catalog and all movement records
    const allKnownSkuUppers = new Set<string>();
    const prodUpperToSkuCode = new Map<string, string>();

    skus.forEach((s) => {
      const skuUpper = (s.sku || '').trim().toUpperCase();
      const prodUpper = (s.producto || '').trim().toUpperCase();
      if (skuUpper) {
        allKnownSkuUppers.add(skuUpper);
        map.set(skuUpper, 0);
      }
      if (prodUpper && skuUpper) prodUpperToSkuCode.set(prodUpper, skuUpper);
    });

    ingresos.forEach((ing) => {
      const skuUpper = (ing.sku || '').trim().toUpperCase() || (ing.producto ? ing.producto.trim().toUpperCase() : '');
      const prodUpper = (ing.producto || '').trim().toUpperCase();
      if (skuUpper) {
        allKnownSkuUppers.add(skuUpper);
        if (!map.has(skuUpper)) map.set(skuUpper, 0);
      }
      if (prodUpper && skuUpper && !prodUpperToSkuCode.has(prodUpper)) {
        prodUpperToSkuCode.set(prodUpper, skuUpper);
      }
    });

    // 2. Compute exact mathematical stock across loaded movements
    const mathStockBySku = calculateMathStockBySku(ingresos, salidas, devoluciones);
    const hasUnloadedHistory =
      paginationState.ingresos.hasMore || paginationState.salidas.hasMore;
    const skuRecordByUpper = new Map<string, SKUItem>();
    skus.forEach((s) => {
      const k = (s.sku || '').trim().toUpperCase();
      if (k) skuRecordByUpper.set(k, s);
    });

    // 3. Assign stock for every known SKU (uses denormalized stockActual when initialized/paginated, or exact math across full loaded movements)
    const isReadOnlyRole = currentUser?.role !== 'Administrador' && !isBootstrappedAdmin;
    const hasMovementData = ingresos.length > 0 || salidas.length > 0 || devoluciones.length > 0;
    allKnownSkuUppers.forEach((skuUpper) => {
      const skuRec = skuRecordByUpper.get(skuUpper);
      if (
        (hasUnloadedHistory || dashboardStatsInitialized) &&
        skuRec &&
        typeof skuRec.stockActual === 'number' &&
        Number.isFinite(skuRec.stockActual)
      ) {
        map.set(skuUpper, Math.max(0, skuRec.stockActual));
      } else if (isReadOnlyRole && !hasMovementData && skuRec) {
        map.set(
          skuUpper,
          Math.max(
            0,
            typeof skuRec.stockActual === 'number' && Number.isFinite(skuRec.stockActual)
              ? skuRec.stockActual
              : Number(skuRec.stockInicial) || 0
          )
        );
      } else {
        const finalStock = Math.max(0, mathStockBySku.get(skuUpper) || 0);
        map.set(skuUpper, finalStock);
      }
    });

    return map;
  }, [
    skus,
    ingresos,
    salidas,
    devoluciones,
    paginationState.ingresos.hasMore,
    paginationState.salidas.hasMore,
    currentUser?.role,
    isBootstrappedAdmin,
    dashboardStatsInitialized,
  ]);

  // Real-time validation for Ingresos
  const validateIngresoRealTime = useCallback(
    (params: {
      sku?: string;
      producto?: string;
      categoria?: string;
      serie?: string;
      imei1?: string;
      imei2?: string;
      tipoControl?: TipoControlSerieImei;
      editingIngresoId?: string | null;
      esDevolucion?: boolean;
      devolucionId?: string | null;
    }) => {
      return validateIngresoUnidad(params, ingresos, skus, salidas, devoluciones);
    },
    [ingresos, skus, salidas, devoluciones]
  );

  // Real-time validation for Salidas (reuses precomputed O(1) stockBySkuMap when not editing)
  const validateSalidaRealTime = useCallback(
    (params: {
      sku: string;
      producto: string;
      categoria?: string;
      serie?: string;
      imei1?: string;
      imei2?: string;
      cantidad?: number;
      tipoControl?: TipoControlSerieImei;
      editingSalidaId?: string | null;
      ingresoId?: string | null;
    }) => {
      return validateSalidaUnidad(
        params,
        ingresos,
        salidas,
        devoluciones,
        skus,
        params.editingSalidaId ? undefined : stockBySkuMap
      );
    },
    [ingresos, salidas, devoluciones, skus, stockBySkuMap]
  );

  // High-performance stock lookup in O(1)
  const getCalculatedStock = useCallback(
    (skuCode: string): number => {
      if (!skuCode) return 0;
      const stock = stockBySkuMap.get(skuCode.trim().toUpperCase()) ?? 0;
      return stock < 0 ? 0 : stock;
    },
    [stockBySkuMap]
  );

  // Pre-indexed O(1) lookup for available deduplicated units (global & per SKU/producto)
  const availableUnitsIndex = useMemo(() => {
    const allDeduped: UnidadInventario[] = [];
    const seenGlobal = new Set<string>();
    const rawByKey = new Map<string, UnidadInventario[]>();

    const getIdentityKey = (u: UnidadInventario, fallbackSku: string) => {
      const s = cleanSerialCode(u.serie);
      const i1 = cleanSerialCode(u.imei1);
      const i2 = cleanSerialCode(u.imei2);
      if (u.tipoControl === 'IMEI_SERIE') {
        return i1 ? `IMEI:${i1}` : i2 ? `IMEI2:${i2}` : `UNIT:${u.id}`;
      }
      if (u.tipoControl === 'SOLO_SERIE') {
        return s ? `SERIE:${(u.sku || fallbackSku).trim().toUpperCase()}:${s}` : `UNIT:${u.id}`;
      }
      return `UNIT:${u.id}`;
    };

    const pushToKey = (key: string, u: UnidadInventario) => {
      let arr = rawByKey.get(key);
      if (!arr) {
        arr = [];
        rawByKey.set(key, arr);
      }
      arr.push(u);
    };

    for (let i = 0; i < inventoryUnits.length; i++) {
      const u = inventoryUnits[i];
      if (u.estado !== 'DISPONIBLE') continue;

      const uSku = (u.sku || '').trim().toUpperCase();
      const uProd = (u.producto || '').trim().toUpperCase();

      const gKey = getIdentityKey(u, uSku);
      if (!seenGlobal.has(gKey)) {
        seenGlobal.add(gKey);
        allDeduped.push(u);
      }

      if (uSku) pushToKey(uSku, u);
      if (uProd && uProd !== uSku) pushToKey(uProd, u);
    }

    const byKeyDeduped = new Map<string, UnidadInventario[]>();
    rawByKey.forEach((list, key) => {
      const seen = new Set<string>();
      const deduped: UnidadInventario[] = [];
      for (let i = 0; i < list.length; i++) {
        const u = list[i];
        const idKey = getIdentityKey(u, key);
        if (seen.has(idKey)) continue;
        seen.add(idKey);
        deduped.push(u);
      }
      const stockActual = stockBySkuMap.get(key) ?? 0;
      byKeyDeduped.set(key, deduped.slice(0, Math.min(deduped.length, stockActual)));
    });

    return { allDeduped, byKeyDeduped };
  }, [inventoryUnits, stockBySkuMap]);

  // Helper to obtain all units currently DISPONIBLE in O(1)
  const getAvailableUnits = useCallback(
    (skuCode?: string) => {
      const cleanSku = (skuCode || '').trim().toUpperCase();
      if (!cleanSku) return availableUnitsIndex.allDeduped;
      return availableUnitsIndex.byKeyDeduped.get(cleanSku) || [];
    },
    [availableUnitsIndex]
  );

  // Helper to stage an auto-created SKU for an accepted devolución into an atomic writeBatch
  const stageModeloErroneoInBatch = (
    batch: ReturnType<typeof writeBatch>,
    uid: string,
    dev: Partial<DevolucionItem>
  ): SKUItem | null => {
    const isAccepted =
      dev.estadoApelacion === 'ACEPTADO' ||
      dev.dictamen === 'ACEPTADO' ||
      dev.sumarStock === true;
    if (!isAccepted || dev.condicionProducto === 'DAÑADO') return null;

    const skuErr = dev.skuErroneo?.trim().toUpperCase();
    const modErr = (dev.productoErroneo || dev.modeloErroneo || '').trim();
    if (!skuErr && !modErr) return null;

    const exists = skus.some(
      (s) =>
        (skuErr && s.sku.trim().toUpperCase() === skuErr) ||
        (modErr && s.producto.trim().toUpperCase() === modErr.toUpperCase())
    );
    if (exists) return null;

    const generatedSkuCode =
      skuErr ||
      (modErr.length <= 16 && !modErr.includes(' ')
        ? modErr.toUpperCase()
        : `SKU-DEV-${Math.floor(1000 + Math.random() * 9000)}`);
    const newSku: SKUItem = {
      id: `sku-dev-${Date.now()}`,
      ownerId: uid,
      sku: generatedSkuCode,
      producto: modErr || generatedSkuCode,
      categoria: dev.categoria || 'DEVOLUCIONES',
      marca: dev.marca || 'VARIOS',
      precioVenta: 0,
      precioPase: 0,
      stockMinimo: 1,
      stockActual: 1,
      createdAt: new Date().toISOString().split('T')[0],
    };
    batch.set(doc(db, 'skus', newSku.id), withOwner(newSku, uid), { merge: true });
    return newSku;
  };

  // SKU Actions
  const addSku = async (skuData: Omit<SKUItem, 'id' | 'createdAt'>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const skuUpper = skuData.sku.trim().toUpperCase();
    if (skus.some((s) => s.sku.trim().toUpperCase() === skuUpper)) {
      console.warn(`SKU ${skuUpper} already exists.`);
      return;
    }
    const newItem: SKUItem = {
      ...skuData,
      ownerId: uid,
      sku: skuUpper,
      stockActual: dashboardStatsInitialized ? 0 : (skuData.stockInicial ?? 0),
      valorStockPeps: dashboardStatsInitialized ? 0 : skuData.valorStockPeps,
      unidadesSinCosto: dashboardStatsInitialized ? 0 : skuData.unidadesSinCosto,
      id: `sku-${Date.now()}`,
      createdAt: new Date().toISOString().split('T')[0],
    };
    if (dashboardStatsInitialized) {
      try {
        await executeSafeCreateSkuTransaction(db, { skuItem: newItem, ownerId: uid });
        setSkus((prev) => [newItem, ...prev.filter((s) => s.id !== newItem.id)]);
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.CREATE, `skus/${newItem.id}`);
        reportFirestoreWriteError('skus', err);
        throw err;
      }
    }
    setSkus((prev) => [newItem, ...prev.filter((s) => s.id !== newItem.id)]);
    try {
      await setDoc(doc(db, 'skus', newItem.id), withOwner(newItem, uid), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `skus/${newItem.id}`);
      reportFirestoreWriteError('skus', err);
    }
  };

  const updateSku = async (id: string, skuData: Partial<SKUItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const patch = { ...skuData, updatedAt: new Date().toISOString() };
    if (dashboardStatsInitialized) {
      try {
        await executeSafeUpdateSkuTransaction(db, { skuDocId: id, patch, ownerId: uid });
        setSkus((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.UPDATE, `skus/${id}`);
        reportFirestoreWriteError('skus', err);
        throw err;
      }
    }
    setSkus((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    try {
      await updateDoc(doc(db, 'skus', id), cleanFirestoreData(patch));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `skus/${id}`);
      reportFirestoreWriteError('skus', err);
    }
  };

  const updateSkuPrices = async (id: string, precioVenta: number, precioPase: number) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const patch = { precioVenta, precioPase, updatedAt: new Date().toISOString() };
    if (dashboardStatsInitialized) {
      try {
        await executeSafeUpdateSkuTransaction(db, { skuDocId: id, patch, ownerId: uid });
        setSkus((prev) => prev.map((s) => (s.id === id ? { ...s, precioVenta, precioPase } : s)));
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.UPDATE, `skus/${id}`);
        reportFirestoreWriteError('skus', err);
        throw err;
      }
    }
    setSkus((prev) => prev.map((s) => (s.id === id ? { ...s, precioVenta, precioPase } : s)));
    try {
      await updateDoc(doc(db, 'skus', id), cleanFirestoreData(patch));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `skus/${id}`);
      reportFirestoreWriteError('skus', err);
    }
  };

  const deleteSkuDefinitive = async (id: string) => {
    assertAdminRole('eliminar SKUs del catálogo');
    assertNotInMaintenanceLock();
    requireOwnerUid();
    if (dashboardStatsInitialized) {
      try {
        await executeSafeDeleteSkuTransaction(db, { skuDocId: id });
        setSkus((prev) => prev.filter((s) => s.id !== id));
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.DELETE, `skus/${id}`);
        reportFirestoreWriteError('skus', err);
        throw err;
      }
    }
    setSkus((prev) => prev.filter((s) => s.id !== id));
    try {
      await deleteDoc(doc(db, 'skus', id));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `skus/${id}`);
      reportFirestoreWriteError('skus', err);
    }
  };

  // Stages SKU, Marca, Categoria and Proveedor writes into a single atomic writeBatch
  const stageIngresoRelationsInBatch = (
    batch: ReturnType<typeof writeBatch>,
    uid: string,
    ingreso: Partial<IngresoItem>,
    stockDelta: number = 0
  ) => {
    const today = new Date().toISOString().split('T')[0];

    if (ingreso.sku) {
      const skuCodeUpper = ingreso.sku.trim().toUpperCase();
      if (skuCodeUpper) {
        const existingSku = skus.find((s) => s.sku.trim().toUpperCase() === skuCodeUpper);
        if (!existingSku) {
          const newSku: SKUItem = {
            id: `sku-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            ownerId: uid,
            sku: skuCodeUpper,
            producto: ingreso.producto ? ingreso.producto.trim() : skuCodeUpper,
            categoria: (ingreso.categoria || 'GENERAL').trim().toUpperCase(),
            marca: (ingreso.marca || 'GENÉRICO').trim().toUpperCase(),
            precioVenta: 0,
            precioPase: 0,
            stockMinimo: 1,
            stockActual: Math.max(0, stockDelta),
            createdAt: today,
          };
          setSkus((prev) => [newSku, ...prev.filter((s) => s.sku.trim().toUpperCase() !== skuCodeUpper)]);
          batch.set(doc(db, 'skus', newSku.id), withOwner(newSku, uid), { merge: true });
        } else {
          const nextStock = Math.max(0, (existingSku.stockActual ?? getCalculatedStock(skuCodeUpper)) + stockDelta);
          const updatedSku: SKUItem = {
            ...existingSku,
            ownerId: uid,
            producto: ingreso.producto ? ingreso.producto.trim() : existingSku.producto,
            categoria: ingreso.categoria ? ingreso.categoria.trim().toUpperCase() : existingSku.categoria,
            marca: ingreso.marca ? ingreso.marca.trim().toUpperCase() : existingSku.marca,
            stockActual: nextStock,
            updatedAt: new Date().toISOString(),
          };
          setSkus((prev) => prev.map((s) => (s.id === existingSku.id ? updatedSku : s)));
          const firestoreSkuUpdate: Record<string, any> = cleanFirestoreData({
            ownerId: uid,
            producto: updatedSku.producto,
            categoria: updatedSku.categoria,
            marca: updatedSku.marca,
            updatedAt: updatedSku.updatedAt,
          });
          if (stockDelta !== 0) {
            firestoreSkuUpdate.stockActual = increment(stockDelta);
          }
          batch.set(doc(db, 'skus', existingSku.id), firestoreSkuUpdate, { merge: true });
        }
      }
    }

    if (ingreso.marca) {
      const mUpper = ingreso.marca.trim().toUpperCase();
      if (mUpper && !marcas.some((m) => m.nombre.trim().toUpperCase() === mUpper)) {
        const newMarca: MarcaItem = {
          id: `mar-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          ownerId: uid,
          nombre: mUpper,
        };
        setMarcas((prev) => [...prev, newMarca]);
        batch.set(doc(db, 'marcas', newMarca.id), withOwner(newMarca, uid), { merge: true });
      }
    }

    if (ingreso.categoria) {
      const cUpper = ingreso.categoria.trim().toUpperCase();
      if (cUpper && !categorias.some((c) => c.nombre.trim().toUpperCase() === cUpper)) {
        const newCat: CategoriaItem = {
          id: `cat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          ownerId: uid,
          nombre: cUpper,
        };
        setCategorias((prev) => [...prev, newCat]);
        batch.set(doc(db, 'categorias', newCat.id), withOwner(newCat, uid), { merge: true });
      }
    }

    if (ingreso.proveedor) {
      const pUpper = ingreso.proveedor.trim().toUpperCase();
      if (pUpper && !proveedores.some((p) => p.empresa.trim().toUpperCase() === pUpper)) {
        const newProv: ProveedorItem = {
          id: `prov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          ownerId: uid,
          empresa: pUpper,
          celular: '-',
          rucDni: '-',
          direccion: '-',
          createdAt: today,
        };
        setProveedores((prev) => [newProv, ...prev]);
        batch.set(doc(db, 'proveedores', newProv.id), withOwner(newProv, uid), { merge: true });
      }
    }
  };

  // Ingresos Actions (atomic writeBatch for ingreso + related catalog/stock updates)
  const addIngreso = async (ingresoData: Omit<IngresoItem, 'id' | 'createdAt'>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const skuObj = skus.find(
      (s) => s.sku.trim().toUpperCase() === (ingresoData.sku || '').trim().toUpperCase()
    );
    const tipoControl =
      ingresoData.tipoControl ||
      detectTipoControl(skuObj, ingresoData.categoria, ingresoData.producto);

    const validation = validateIngresoUnidad(
      {
        sku: ingresoData.sku,
        producto: ingresoData.producto,
        categoria: ingresoData.categoria,
        serie: ingresoData.serie,
        imei1: ingresoData.imei1,
        imei2: ingresoData.imei2,
        tipoControl,
        esDevolucion: ingresoData.esDevolucion,
        devolucionId: ingresoData.devolucionId,
      },
      ingresos,
      skus,
      salidas,
      devoluciones
    );

    if (!validation.isValid) {
      throw new Error(validation.errorMessage || 'Error de validación de Serie/IMEI');
    }

    const qty = Math.max(1, Number(ingresoData.cantidad) || 1);
    const newItem: IngresoItem = {
      ...ingresoData,
      ownerId: uid,
      cantidad: qty,
      tipoControl,
      estadoUnidad: 'DISPONIBLE',
      operationId: ingresoData.operationId || createOperationId('ing'),
      id: `ing-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };

    // Multi-user safe atomic transaction path (activates automatically after Etapa 2 initializes estadisticas/dashboard)
    if (dashboardStatsInitialized && skuObj) {
      try {
        const txRes = await executeSafeIngresoTransaction(db, {
          ingreso: newItem,
          skuDocId: skuObj.id,
          actorName: currentUser?.nombre || currentUser?.username || 'Usuario',
          shardCount: dashboardBaseDoc?.shardCount,
        });
        if (!txRes.alreadyApplied) {
          setIngresos((prev) =>
            sortIngresosByDate([
              { ...newItem, cantidadDisponible: qty },
              ...prev.filter((item) => item.id !== newItem.id),
            ])
          );
          setCollectionCounts((prev) => ({ ...prev, ingresos: prev.ingresos + 1 }));
        }
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.CREATE, `ingresos/${newItem.id}`);
        reportFirestoreWriteError('ingresos', err);
        throw err;
      }
    }

    const batch = writeBatch(db);
    stageIngresoRelationsInBatch(batch, uid, newItem, qty);
    batch.set(doc(db, 'ingresos', newItem.id), withOwner(newItem, uid), { merge: true });

    setIngresos((prev) => sortIngresosByDate([newItem, ...prev.filter((item) => item.id !== newItem.id)]));
    try {
      await batch.commit();
      setCollectionCounts((prev) => ({ ...prev, ingresos: prev.ingresos + 1 }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `ingresos/${newItem.id}`);
      reportFirestoreWriteError('ingresos', err);
    }
  };

  const updateIngreso = async (id: string, updatedData: Partial<IngresoItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const current = ingresos.find((i) => i.id === id);
    const merged = { ...current, ...updatedData };
    const skuObj = skus.find(
      (s) => s.sku.trim().toUpperCase() === (merged.sku || '').trim().toUpperCase()
    );
    const tipoControl =
      merged.tipoControl ||
      detectTipoControl(skuObj, merged.categoria, merged.producto);

    const validation = validateIngresoUnidad(
      {
        sku: merged.sku,
        producto: merged.producto,
        categoria: merged.categoria,
        serie: merged.serie,
        imei1: merged.imei1,
        imei2: merged.imei2,
        tipoControl,
        editingIngresoId: id,
        esDevolucion: merged.esDevolucion,
        devolucionId: merged.devolucionId,
      },
      ingresos,
      skus,
      salidas,
      devoluciones
    );

    if (!validation.isValid) {
      throw new Error(validation.errorMessage || 'Error de validación de Serie/IMEI');
    }

    const prevQty = Math.max(1, Number(current?.cantidad) || 1);
    const nextQty = Math.max(1, Number(merged.cantidad) || prevQty);
    const qtyDelta = current ? nextQty - prevQty : 0;

    // Multi-user safe PEPS edit transaction (activates automatically after Etapa 2)
    if (dashboardStatsInitialized && skuObj) {
      try {
        await executeSafeEditIngresoTransaction(db, {
          ingresoId: id,
          updatedData: { ...updatedData, tipoControl },
          skuDocId: skuObj.id,
          shardCount: dashboardBaseDoc?.shardCount,
        });
        setIngresos((prev) =>
          sortIngresosByDate(prev.map((item) => (item.id === id ? { ...item, ...updatedData, tipoControl } : item)))
        );
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.UPDATE, `ingresos/${id}`);
        reportFirestoreWriteError('ingresos', err);
        throw err;
      }
    }

    const batch = writeBatch(db);
    stageIngresoRelationsInBatch(batch, uid, updatedData, qtyDelta);
    batch.set(
      doc(db, 'ingresos', id),
      cleanFirestoreData({ ...updatedData, tipoControl, updatedAt: new Date().toISOString() }),
      { merge: true }
    );

    setIngresos((prev) =>
      sortIngresosByDate(prev.map((item) => (item.id === id ? { ...item, ...updatedData, tipoControl } : item)))
    );
    try {
      await batch.commit();
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `ingresos/${id}`);
      reportFirestoreWriteError('ingresos', err);
    }
  };

  const deleteIngreso = async (id: string) => {
    assertAdminRole('eliminar registros de ingresos');
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const target = ingresos.find((i) => i.id === id);
    const skuObj = target
      ? skus.find((s) => s.sku.trim().toUpperCase() === (target.sku || '').trim().toUpperCase())
      : undefined;

    if (dashboardStatsInitialized) {
      try {
        const res = await executeSafeDeleteIngresoTransaction(db, {
          ingresoId: id,
          skuDocId: skuObj?.id,
          shardCount: dashboardBaseDoc?.shardCount,
        });
        if (res.deleted) {
          setIngresos((prev) => prev.filter((item) => item.id !== id));
          setCollectionCounts((prev) => ({ ...prev, ingresos: Math.max(0, prev.ingresos - 1) }));
        }
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.DELETE, `ingresos/${id}`);
        reportFirestoreWriteError('ingresos', err);
        throw err;
      }
    }

    setIngresos((prev) => prev.filter((item) => item.id !== id));
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'ingresos', id));
      if (target && target.estadoUnidad !== 'SALIDA' && skuObj) {
        const qty = Math.max(1, Number(target.cantidad) || 1);
        batch.set(
          doc(db, 'skus', skuObj.id),
          { ownerId: uid, stockActual: increment(-qty), updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }
      await batch.commit();
      setCollectionCounts((prev) => ({ ...prev, ingresos: Math.max(0, prev.ingresos - 1) }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `ingresos/${id}`);
      reportFirestoreWriteError('ingresos', err);
    }
  };

  const addBulkIngresos = async (
    items: Omit<IngresoItem, 'id' | 'createdAt'>[]
  ): Promise<{ successCount: number; errors: string[] }> => {
    assertNotInMaintenanceLock();
    if (!items || items.length === 0) return { successCount: 0, errors: [] };

    const errors: string[] = [];
    const validItems: IngresoItem[] = [];
    const now = new Date().toISOString();
    const today = now.split('T')[0];

    // Auxiliary catalog maps for any auto-created items
    const newSkusMap = new Map<string, SKUItem>();
    const newMarcasMap = new Map<string, MarcaItem>();
    const newCategoriasMap = new Map<string, CategoriaItem>();
    const newProveedoresMap = new Map<string, ProveedorItem>();

    let idx = 0;
    for (const rawItem of items) {
      idx++;
      const skuCodeUpper = (rawItem.sku || '').trim().toUpperCase();
      if (!skuCodeUpper) {
        errors.push(`Fila ${idx}: SKU es requerido.`);
        continue;
      }

      const skuObj =
        skus.find((s) => s.sku.trim().toUpperCase() === skuCodeUpper) ||
        newSkusMap.get(skuCodeUpper);

      const tipoControl =
        rawItem.tipoControl ||
        detectTipoControl(skuObj, rawItem.categoria, rawItem.producto);

      const newItem: IngresoItem = {
        ...rawItem,
        sku: skuCodeUpper,
        tipoControl,
        estadoUnidad: 'DISPONIBLE',
        id: `ing-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        createdAt: now,
      };
      validItems.push(newItem);

      // Auto-catalog discovery
      if (!skuObj) {
        const newSku: SKUItem = {
          id: `sku-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
          sku: skuCodeUpper,
          producto: rawItem.producto ? rawItem.producto.trim() : skuCodeUpper,
          categoria: (rawItem.categoria || 'GENERAL').trim().toUpperCase(),
          marca: (rawItem.marca || 'GENÉRICO').trim().toUpperCase(),
          precioVenta: 0,
          precioPase: 0,
          stockMinimo: 1,
          createdAt: today,
        };
        newSkusMap.set(skuCodeUpper, newSku);
      }

      if (rawItem.marca) {
        const mUpper = rawItem.marca.trim().toUpperCase();
        if (mUpper && !marcas.some((m) => m.nombre.trim().toUpperCase() === mUpper) && !newMarcasMap.has(mUpper)) {
          newMarcasMap.set(mUpper, {
            id: `mar-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
            nombre: mUpper,
          });
        }
      }

      if (rawItem.categoria) {
        const cUpper = rawItem.categoria.trim().toUpperCase();
        if (cUpper && !categorias.some((c) => c.nombre.trim().toUpperCase() === cUpper) && !newCategoriasMap.has(cUpper)) {
          newCategoriasMap.set(cUpper, {
            id: `cat-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
            nombre: cUpper,
          });
        }
      }

      if (rawItem.proveedor) {
        const pUpper = rawItem.proveedor.trim().toUpperCase();
        if (pUpper && !proveedores.some((p) => p.empresa.trim().toUpperCase() === pUpper) && !newProveedoresMap.has(pUpper)) {
          newProveedoresMap.set(pUpper, {
            id: `prov-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
            empresa: pUpper,
            celular: '-',
            rucDni: '-',
            direccion: '-',
            createdAt: today,
          });
        }
      }
    }

    if (validItems.length === 0) {
      return { successCount: 0, errors };
    }

    const uid = requireOwnerUid();

    // Prevent intra-batch duplicate IMEIs or series (including NINGUNO units with physical series)
    const dupCheck = validateBulkBatchDuplicates(validItems);
    if (!dupCheck.ok) {
      dupCheck.duplicateLockKeys.forEach((d) => {
        errors.push(
          `Fila ${d.duplicateRow}: ${d.tipo} duplicado dentro del mismo lote (ya aparece en fila ${d.firstRow}).`
        );
      });
      return { successCount: 0, errors };
    }

    // Post-READY atomic transaction path: every bulk intake item updates unidades_activas, SKUs PEPS, and shards atomically
    if (dashboardStatsInitialized) {
      try {
        // Persist auxiliary catalogs (marcas/categorias/proveedores) first
        const auxCatalogOps: Array<{ col: string; id: string; data: any }> = [];
        newMarcasMap.forEach((val) => auxCatalogOps.push({ col: 'marcas', id: val.id, data: { ...val, ownerId: uid } }));
        newCategoriasMap.forEach((val) => auxCatalogOps.push({ col: 'categorias', id: val.id, data: { ...val, ownerId: uid } }));
        newProveedoresMap.forEach((val) => auxCatalogOps.push({ col: 'proveedores', id: val.id, data: { ...val, ownerId: uid } }));
        if (auxCatalogOps.length > 0) {
          const catBatch = writeBatch(db);
          auxCatalogOps.forEach((op) => {
            catBatch.set(doc(db, op.col, op.id), withOwner(op.data, uid), { merge: true });
          });
          await catBatch.commit();
        }

        const txItems: Array<{ ingreso: IngresoItem; skuDocId: string }> = [];
        for (const item of validItems) {
          const skuUpper = (item.sku || '').trim().toUpperCase();
          const skuTarget =
            skus.find((s) => s.sku.trim().toUpperCase() === skuUpper) ||
            newSkusMap.get(skuUpper);
          if (skuTarget) {
            txItems.push({
              ingreso: { ...item, ownerId: uid, operationId: createOperationId('ing') },
              skuDocId: skuTarget.id,
            });
          }
        }

        const bulkRes = await executeSafeBulkIngresosTransaction(db, {
          items: txItems,
          newSkus: Array.from(newSkusMap.values()),
          ownerId: uid,
          actorName: currentUser?.nombre || currentUser?.username || 'Personal Almacén',
          shardCount: dashboardBaseDoc?.shardCount,
        });

        if (bulkRes.committedItems.length > 0) {
          setIngresos((prev) =>
            sortIngresosByDate([...bulkRes.committedItems, ...prev])
          );
          setCollectionCounts((prev) => ({
            ...prev,
            ingresos: prev.ingresos + bulkRes.committedItems.length,
          }));
          logActivity({
            usuario: currentUser?.nombre || 'Personal Almacén',
            email: currentUser?.email || '',
            rol: currentUser?.role || 'Administrador',
            accion: 'INGRESO_STOCK',
            modulo: 'INGRESOS',
            registroAfectado: `${bulkRes.committedItems.length} productos (Lote Masivo Atómico)`,
            detalles: `Registro masivo atómico de ${bulkRes.committedItems.length} producto(s) con bloqueos y contadores PEPS.`,
          });
        }
        return {
          successCount: bulkRes.committedItems.length,
          errors: [...errors, ...bulkRes.errors],
        };
      } catch (err: any) {
        reportFirestoreErrorContext(err, OperationType.WRITE, 'ingresos');
        reportFirestoreWriteError('ingresos', err);
        return {
          successCount: 0,
          errors: [...errors, `Error en persistencia atómica: ${err?.message || 'Error desconocido'}`],
        };
      }
    }

    // 1. Optimistic update (pre-READY legacy path)
    setIngresos((prev) => {
      const updated = sortIngresosByDate([...validItems, ...prev]);
      saveToLocalCache('ingresos', updated);
      return updated;
    });

    if (newSkusMap.size > 0) {
      const addedSkus = Array.from(newSkusMap.values());
      setSkus((prev) => {
        const updated = [...addedSkus, ...prev];
        saveToLocalCache('skus', updated);
        return updated;
      });
    }

    if (newMarcasMap.size > 0) {
      const addedMarcas = Array.from(newMarcasMap.values());
      setMarcas((prev) => {
        const updated = [...prev, ...addedMarcas];
        saveToLocalCache('marcas', updated);
        return updated;
      });
    }

    if (newCategoriasMap.size > 0) {
      const addedCats = Array.from(newCategoriasMap.values());
      setCategorias((prev) => {
        const updated = [...prev, ...addedCats];
        saveToLocalCache('categorias', updated);
        return updated;
      });
    }

    if (newProveedoresMap.size > 0) {
      const addedProvs = Array.from(newProveedoresMap.values());
      setProveedores((prev) => {
        const updated = [...prev, ...addedProvs];
        saveToLocalCache('proveedores', updated);
        return updated;
      });
    }

    // 2. Commit in chunks <= 400 (with ownerId & atomic SKU stockActual increments)
    try {
      const CHUNK_SIZE = 400;

      const auxOperations: Array<{ col: string; id: string; data: any }> = [];
      newSkusMap.forEach((val) => auxOperations.push({ col: 'skus', id: val.id, data: { ...val, ownerId: uid, stockActual: 0 } }));
      newMarcasMap.forEach((val) => auxOperations.push({ col: 'marcas', id: val.id, data: { ...val, ownerId: uid } }));
      newCategoriasMap.forEach((val) => auxOperations.push({ col: 'categorias', id: val.id, data: { ...val, ownerId: uid } }));
      newProveedoresMap.forEach((val) => auxOperations.push({ col: 'proveedores', id: val.id, data: { ...val, ownerId: uid } }));

      for (let i = 0; i < auxOperations.length; i += CHUNK_SIZE) {
        const chunk = auxOperations.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((op) => {
          batch.set(doc(db, op.col, op.id), withOwner(op.data, uid), { merge: true });
        });
        await batch.commit();
      }

      const skuDeltaById = new Map<string, number>();
      validItems.forEach((item) => {
        const skuUpper = (item.sku || '').trim().toUpperCase();
        const skuTarget =
          skus.find((s) => s.sku.trim().toUpperCase() === skuUpper) ||
          newSkusMap.get(skuUpper);
        if (skuTarget) {
          skuDeltaById.set(skuTarget.id, (skuDeltaById.get(skuTarget.id) || 0) + Math.max(1, Number(item.cantidad) || 1));
        }
      });

      for (let i = 0; i < validItems.length; i += CHUNK_SIZE) {
        const chunk = validItems.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          batch.set(doc(db, 'ingresos', item.id), withOwner(item, uid), { merge: true });
        });
        await batch.commit();
      }

      const skuDeltaEntries = Array.from(skuDeltaById.entries());
      for (let i = 0; i < skuDeltaEntries.length; i += CHUNK_SIZE) {
        const chunk = skuDeltaEntries.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach(([skuId, delta]) => {
          batch.set(
            doc(db, 'skus', skuId),
            { ownerId: uid, stockActual: increment(delta), updatedAt: now },
            { merge: true }
          );
        });
        await batch.commit();
      }
      setCollectionCounts((prev) => ({ ...prev, ingresos: prev.ingresos + validItems.length }));

      logActivity({
        usuario: currentUser?.nombre || 'Personal Almacén',
        email: currentUser?.email || '',
        rol: currentUser?.role || 'Administrador',
        accion: 'INGRESO_STOCK',
        modulo: 'INGRESOS',
        registroAfectado: `${validItems.length} productos (Lote Masivo)`,
        detalles: `Registro masivo exitoso de ${validItems.length} producto(s) en almacén.`,
      });
    } catch (err: any) {
      reportFirestoreErrorContext(err, OperationType.WRITE, 'ingresos');
      reportFirestoreWriteError('ingresos', err);
      errors.push(`Error en persistencia Firestore: ${err.message || 'Error desconocido'}`);
    }

    return { successCount: validItems.length, errors };
  };

  // Salidas Actions
  const addSalida = async (salidaData: Omit<SalidaItem, 'id' | 'createdAt'>) => {
    assertNotInMaintenanceLock();
    const requestedQty = Math.max(1, Number(salidaData.cantidad) || 1);
    const validation = validateSalidaUnidad(
      {
        sku: salidaData.sku,
        producto: salidaData.producto,
        categoria: salidaData.categoria,
        serie: salidaData.serie,
        imei1: salidaData.imei1,
        imei2: salidaData.imei2,
        cantidad: requestedQty,
        ingresoId: salidaData.ingresoId,
      },
      ingresos,
      salidas,
      devoluciones,
      skus
    );

    if (!validation.isValid) {
      throw new Error(validation.errorMessage || 'Error de validación en salida');
    }

    const matched = validation.matchedIngreso;
    let targetIngresoId = matched?.id || salidaData.ingresoId || '';
    if (!targetIngresoId) {
      const candidate = ingresos.find((ing) => {
        const iSku = (ing.sku || '').trim().toUpperCase();
        const iProd = (ing.producto || '').trim().toUpperCase();
        const salSku = (salidaData.sku || '').trim().toUpperCase();
        return (iSku === salSku || iProd === salSku) && ing.estadoUnidad !== 'SALIDA';
      });
      if (candidate) {
        targetIngresoId = candidate.id;
      }
    }

    const resolvedSku = matched?.sku || salidaData.sku;
    const skuObj = skus.find((s) => s.sku.trim().toUpperCase() === (resolvedSku || '').trim().toUpperCase());
    const resolvedProducto = matched?.producto || salidaData.producto;
    const resolvedCategoria = resolveRealCategoria(
      skuObj,
      matched?.categoria || salidaData.categoria,
      ingresos,
      resolvedSku
    );
    const isCelularSalida = isStrictCelularCategoria(resolvedCategoria);
    const resolvedMarca = matched?.marca || salidaData.marca;
    const resolvedSerie = salidaData.serie || matched?.serie || '';
    const resolvedImei1 = isCelularSalida ? (salidaData.imei1 || matched?.imei1 || '') : (salidaData.imei1 || '');
    const resolvedImei2 = isCelularSalida ? (salidaData.imei2 || matched?.imei2 || '') : (salidaData.imei2 || '');
    const resolvedPrecioCompra = (matched?.precioCompra && matched.precioCompra > 0)
      ? matched.precioCompra
      : salidaData.precioCompra;

    const newItem: SalidaItem = {
      ...salidaData,
      sku: resolvedSku,
      producto: resolvedProducto,
      categoria: resolvedCategoria || salidaData.categoria,
      marca: resolvedMarca,
      serie: resolvedSerie,
      imei1: resolvedImei1,
      imei2: resolvedImei2,
      cantidad: isCelularSalida ? 1 : requestedQty,
      precioCompra: resolvedPrecioCompra,
      ingresoId: targetIngresoId,
      unidadId: targetIngresoId ? `unit-${targetIngresoId}` : salidaData.unidadId,
      id: `sal-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };

    setSalidas((prev) => {
      const updated = sortSalidasByDate([newItem, ...prev.filter((item) => item.id !== newItem.id)]);
      saveToLocalCache('salidas', updated);
      return updated;
    });

    // Collect ingreso IDs to mark as SALIDA (up to requestedQty for non-celular single/multi-unit exits)
    const ingresoIdsToMarkSalida: string[] = [];
    if (isCelularSalida) {
      if (targetIngresoId && !targetIngresoId.startsWith('synth-dev-')) {
        ingresoIdsToMarkSalida.push(targetIngresoId);
      }
    } else {
      let remaining = requestedQty;
      const targetIng = targetIngresoId ? ingresos.find((i) => i.id === targetIngresoId) : undefined;
      if (targetIng && !targetIng.id.startsWith('synth-dev-')) {
        const targetQty = Math.max(1, Number(targetIng.cantidad) || 1);
        if (targetQty <= remaining) {
          ingresoIdsToMarkSalida.push(targetIng.id);
          remaining -= targetQty;
        }
      }
      if (remaining > 0 && (!targetIng || Math.max(1, Number(targetIng.cantidad) || 1) <= requestedQty)) {
        const salSkuUpper = (resolvedSku || '').trim().toUpperCase();
        for (const ing of ingresos) {
          if (remaining <= 0) break;
          if (ingresoIdsToMarkSalida.includes(ing.id) || ing.id.startsWith('synth-dev-')) continue;
          const iSku = (ing.sku || '').trim().toUpperCase();
          const iProd = (ing.producto || '').trim().toUpperCase();
          if ((iSku === salSkuUpper || iProd === salSkuUpper) && ing.estadoUnidad !== 'SALIDA') {
            const ingQty = Math.max(1, Number(ing.cantidad) || 1);
            if (ingQty <= remaining) {
              ingresoIdsToMarkSalida.push(ing.id);
              remaining -= ingQty;
            }
          }
        }
      }
    }

    if (ingresoIdsToMarkSalida.length > 0) {
      const markSet = new Set(ingresoIdsToMarkSalida);
      setIngresos((prev) => {
        const updated = prev.map((item) =>
          markSet.has(item.id) ? { ...item, estadoUnidad: 'SALIDA' as const } : item
        );
        saveToLocalCache('ingresos', updated);
        return updated;
      });
    }

    const uid = requireOwnerUid();

    // Multi-user safe atomic Salida transaction (activates automatically after Etapa 2)
    if (dashboardStatsInitialized && skuObj) {
      try {
        const txSalida: SalidaItem = {
          ...newItem,
          ownerId: uid,
          operationId: salidaData.operationId || createOperationId('sal'),
        };
        const txRes = await executeSafeSalidaTransaction(db, {
          salida: txSalida,
          skuDocId: skuObj.id,
          targetIngresoIds: ingresoIdsToMarkSalida,
          actorName: currentUser?.nombre || currentUser?.username || 'Personal Almacén',
          shardCount: dashboardBaseDoc?.shardCount,
        });
        if (!txRes.alreadyApplied) {
          setCollectionCounts((prev) => ({ ...prev, salidas: prev.salidas + 1 }));
          logActivity({
            usuario: currentUser?.nombre || 'Personal Almacén',
            email: currentUser?.email || '',
            rol: currentUser?.role || 'Administrador',
            accion: 'SALIDA_STOCK',
            modulo: 'SALIDAS',
            registroAfectado: `${newItem.producto} (${newItem.sku})`,
            detalles: `Salida atómica registrada (Doc: ${newItem.documentoOc || '-'}, Cant: ${newItem.cantidad || 1}, Costo PEPS: S/ ${txRes.resolvedTotalCost.toFixed(2)}, IMEI: ${newItem.imei1 || '-'}, Serie: ${newItem.serie || '-'}).`,
          });
        }
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.CREATE, `salidas/${newItem.id}`);
        reportFirestoreWriteError('salidas', err);
        throw err;
      }
    }

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'salidas', newItem.id), withOwner(newItem, uid), { merge: true });
      for (const ingId of ingresoIdsToMarkSalida) {
        batch.set(
          doc(db, 'ingresos', ingId),
          { ownerId: uid, estadoUnidad: 'SALIDA', updatedAt: newItem.createdAt },
          { merge: true }
        );
      }
      if (skuObj) {
        batch.set(
          doc(db, 'skus', skuObj.id),
          {
            ownerId: uid,
            stockActual: increment(-(isCelularSalida ? 1 : requestedQty)),
            updatedAt: newItem.createdAt,
          },
          { merge: true }
        );
      }
      await batch.commit();
      setCollectionCounts((prev) => ({ ...prev, salidas: prev.salidas + 1 }));

      logActivity({
        usuario: currentUser?.nombre || 'Personal Almacén',
        email: currentUser?.email || '',
        rol: currentUser?.role || 'Administrador',
        accion: 'SALIDA_STOCK',
        modulo: 'SALIDAS',
        registroAfectado: `${newItem.producto} (${newItem.sku})`,
        detalles: `Salida de equipo registrada (Doc: ${newItem.documentoOc || '-'}, Cant: ${newItem.cantidad || 1}, IMEI: ${newItem.imei1 || '-'}, Serie: ${newItem.serie || '-'}).`,
      });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `salidas/${newItem.id}`);
      reportFirestoreWriteError('salidas', err);
    }
  };

  const updateSalida = async (id: string, updatedData: Partial<SalidaItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    if (dashboardStatsInitialized) {
      try {
        await executeSafeUpdateSalidaTransaction(db, {
          salidaId: id,
          updatedData,
          ownerId: uid,
          shardCount: dashboardBaseDoc?.shardCount,
        });
        setSalidas((prev) =>
          sortSalidasByDate(prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item)))
        );
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.UPDATE, `salidas/${id}`);
        reportFirestoreWriteError('salidas', err);
        throw err;
      }
    }
    setSalidas((prev) =>
      sortSalidasByDate(prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item)))
    );
    try {
      await setDoc(
        doc(db, 'salidas', id),
        cleanFirestoreData({ ...updatedData, updatedAt: new Date().toISOString() }),
        { merge: true }
      );
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `salidas/${id}`);
      reportFirestoreWriteError('salidas', err);
    }
  };

  const deleteSalida = async (id: string) => {
    assertAdminRole('eliminar registros de salidas');
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const salidaToDelete = salidas.find((s) => s.id === id);
    setSalidas((prev) => prev.filter((item) => item.id !== id));

    if (salidaToDelete?.ingresoId) {
      setIngresos((prev) =>
        prev.map((item) =>
          item.id === salidaToDelete.ingresoId ? { ...item, estadoUnidad: 'DISPONIBLE' as const } : item
        )
      );
    }

    const skuObjForDelete = salidaToDelete
      ? skus.find(
          (s) => s.sku.trim().toUpperCase() === (salidaToDelete.sku || '').trim().toUpperCase()
        )
      : undefined;

    // Multi-user safe atomic rollback transaction (activates automatically after Etapa 2)
    if (dashboardStatsInitialized && salidaToDelete && skuObjForDelete) {
      try {
        const res = await executeSafeDeleteSalidaTransaction(db, {
          salida: salidaToDelete,
          skuDocId: skuObjForDelete.id,
          actorName: currentUser?.nombre || currentUser?.username || 'Administrador',
          shardCount: dashboardBaseDoc?.shardCount,
        });
        if (res.restored) {
          setCollectionCounts((prev) => ({ ...prev, salidas: Math.max(0, prev.salidas - 1) }));
        }
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.DELETE, `salidas/${id}`);
        reportFirestoreWriteError('salidas', err);
        return;
      }
    }

    try {
      const batch = writeBatch(db);
      if (salidaToDelete?.ingresoId && !salidaToDelete.ingresoId.startsWith('synth-dev-')) {
        batch.set(
          doc(db, 'ingresos', salidaToDelete.ingresoId),
          { ownerId: uid, estadoUnidad: 'DISPONIBLE', updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }
      if (salidaToDelete && skuObjForDelete) {
        batch.set(
          doc(db, 'skus', skuObjForDelete.id),
          {
            ownerId: uid,
            stockActual: increment(Math.max(1, Number(salidaToDelete.cantidad) || 1)),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
      batch.delete(doc(db, 'salidas', id));
      await batch.commit();
      setCollectionCounts((prev) => ({ ...prev, salidas: Math.max(0, prev.salidas - 1) }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `salidas/${id}`);
      reportFirestoreWriteError('salidas', err);
    }
  };

  const restablecerIngresoADisponible = async (id: string) => {
    assertNotInMaintenanceLock();
    if (dashboardStatsInitialized) {
      throw new Error(
        'Operación legacy deshabilitada en modo PEPS atómico: use Anular Salida o Recuperación Forward para mantener sincronizados bloqueos y contadores.'
      );
    }
    const uid = requireOwnerUid();
    setIngresos((prev) =>
      prev.map((item) => (item.id === id ? { ...item, estadoUnidad: 'DISPONIBLE' as const } : item))
    );

    try {
      await setDoc(
        doc(db, 'ingresos', id),
        { ownerId: uid, estadoUnidad: 'DISPONIBLE', updatedAt: new Date().toISOString() },
        { merge: true }
      );
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `ingresos/${id}`);
    }
  };

  const reconciliarEstadosSalidas = async (): Promise<number> => {
    assertNotInMaintenanceLock();
    if (dashboardStatsInitialized) {
      throw new Error(
        'La reconciliación legacy de estados está deshabilitada en modo PEPS atómico. Utilice Recuperación Forward desde Configuración.'
      );
    }
    const uid = requireOwnerUid();
    const backupTimestamp = Date.now();
    const backupKey = `${STORAGE_KEY}_backup_reconciliacion_${backupTimestamp}`;

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(`${STORAGE_KEY}_backup_`) || k.includes('_backup_reconciliacion_'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}

    const { repairedIngresos } = reconcileHistoricalInventoryStates(
      ingresos,
      salidas,
      devoluciones
    );

    if (repairedIngresos.length === 0) {
      return 0;
    }

    const repairsMap = new Map<string, EstadoUnidad>();
    repairedIngresos.forEach((rep) => repairsMap.set(rep.id, rep.newEstado));

    setIngresos((prev) =>
      prev.map((item) =>
        repairsMap.has(item.id) ? { ...item, estadoUnidad: repairsMap.get(item.id)! } : item
      )
    );

    try {
      const CHUNK_SIZE = 390;
      const backupId = `backup-${backupTimestamp}`;
      const nowIso = new Date().toISOString();

      for (let i = 0; i < repairedIngresos.length; i += CHUNK_SIZE) {
        const chunk = repairedIngresos.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        if (i === 0) {
          batch.set(
            doc(db, 'backups_reconciliacion', backupId),
            withOwner(
              {
                timestamp: nowIso,
                usuario: currentUser?.nombre || 'Sistema de Inventario',
                totalIngresosCorregidos: repairedIngresos.length,
                cambios: repairedIngresos.slice(0, 50).map((r) => ({
                  id: r.id,
                  newEstado: r.newEstado,
                })),
              },
              uid
            )
          );
        }
        chunk.forEach((rep) => {
          batch.set(
            doc(db, 'ingresos', rep.id),
            { ownerId: uid, estadoUnidad: rep.newEstado, updatedAt: nowIso },
            { merge: true }
          );
        });
        await batch.commit();
      }

      logActivity({
        usuario: currentUser?.nombre || 'Sistema de Inventario',
        email: currentUser?.email || '',
        rol: currentUser?.role || 'Administrador',
        accion: 'RESTAURAR',
        modulo: 'INVENTARIO',
        registroAfectado: `${repairedIngresos.length} productos conciliados`,
        detalles: `Reconciliación ejecutada manualmente. ${repairedIngresos.length} estado(s) sincronizados (${backupKey}).`,
      });
    } catch (err: any) {
      reportFirestoreErrorContext(err, OperationType.WRITE, 'ingresos');
    }

    return repairedIngresos.length;
  };

  const addBulkSalidas = async (
    items: Omit<SalidaItem, 'id' | 'createdAt'>[],
    batchSummary?: Omit<DespachoMasivoRecord, 'id' | 'createdAt'>
  ): Promise<{ successCount: number; errors: string[]; loteId?: string }> => {
    assertNotInMaintenanceLock();
    if (!items || items.length === 0) return { successCount: 0, errors: [] };

    const errors: string[] = [];
    const validItems: SalidaItem[] = [];
    const now = new Date().toISOString();
    const matchedIngresoIds = new Set<string>();
    const affectedIngresoIds: string[] = [];
    const usedImeisInBatch = new Set<string>();
    const usedSeriesInBatch = new Set<string>();
    const skuCountInBatch = new Map<string, number>();

    // Build sets of already-dispatched ingresoIds from current salidas to guarantee no double dispatch
    const alreadyDispatchedIngresoIds = new Set<string>(
      salidas.map((s) => s.ingresoId).filter((id): id is string => Boolean(id))
    );

    // Map of active available units to verify real stock availability
    const availableUnitsSet = new Set<string>(
      inventoryUnits
        .filter((u) => u.estado === 'DISPONIBLE')
        .map((u) => u.ingresoId || u.id)
        .filter(Boolean)
    );

    const loteId =
      batchSummary?.codigoLote ||
      items[0]?.despachoLoteId ||
      `LOTE-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    const activeUserName = currentUser?.nombre || 'Personal Almacén';

    let idx = 0;
    for (const rawItem of items) {
      idx++;
      const skuCodeUpper = (rawItem.sku || '').trim().toUpperCase();
      if (!skuCodeUpper) {
        errors.push(`Fila ${idx}: SKU es requerido.`);
        continue;
      }

      // 1. Validate cumulative SKU stock availability
      const currentSkuStock = getCalculatedStock(skuCodeUpper);
      const usedForSku = skuCountInBatch.get(skuCodeUpper) || 0;
      if (currentSkuStock <= usedForSku) {
        errors.push(
          `Fila ${idx} (${skuCodeUpper}): Stock insuficiente (disponible: ${currentSkuStock}, solicitados en lote: ${usedForSku + 1}).`
        );
        continue;
      }

      // 2. Prevent duplicate IMEIs within the same batch
      const cleanImei1 = cleanSerialCode(rawItem.imei1);
      const cleanImei2 = cleanSerialCode(rawItem.imei2);
      if (cleanImei1 && usedImeisInBatch.has(cleanImei1)) {
        errors.push(`Fila ${idx} (${skuCodeUpper}): El IMEI ${rawItem.imei1} está duplicado en este despacho.`);
        continue;
      }
      if (cleanImei2 && usedImeisInBatch.has(cleanImei2)) {
        errors.push(`Fila ${idx} (${skuCodeUpper}): El IMEI 2 ${rawItem.imei2} está duplicado en este despacho.`);
        continue;
      }

      // 3. Prevent duplicate serials within the same batch
      const cleanSerie = cleanSerialCode(rawItem.serie);
      if (cleanSerie && !cleanImei1 && usedSeriesInBatch.has(cleanSerie)) {
        errors.push(`Fila ${idx} (${skuCodeUpper}): La serie ${rawItem.serie} está duplicada en este despacho.`);
        continue;
      }

      let targetIngresoId = rawItem.ingresoId || '';

      // Reject if explicit ingresoId was already matched in this batch or already dispatched
      if (targetIngresoId && (matchedIngresoIds.has(targetIngresoId) || alreadyDispatchedIngresoIds.has(targetIngresoId))) {
        errors.push(
          `Fila ${idx} (${skuCodeUpper}): La unidad ${rawItem.serie || rawItem.imei1 || targetIngresoId} ya fue despachada o seleccionada dos veces.`
        );
        continue;
      }

      if (!targetIngresoId) {
        const candidate = ingresos.find((ing) => {
          if (matchedIngresoIds.has(ing.id) || alreadyDispatchedIngresoIds.has(ing.id)) return false;
          if (availableUnitsSet.size > 0 && !availableUnitsSet.has(ing.id) && ing.estadoUnidad === 'SALIDA') return false;
          const ingI1 = cleanSerialCode(ing.imei1);
          const ingI2 = cleanSerialCode(ing.imei2);

          // Si el ingreso tiene IMEI o es celular: SOLO vincular si el IMEI coincide
          if (ingI1 || ingI2) {
            if (rawItem.imei1 && (matchImei(ing.imei1, rawItem.imei1) || matchImei(ing.imei2, rawItem.imei1))) return true;
            if (rawItem.imei2 && (matchImei(ing.imei1, rawItem.imei2) || matchImei(ing.imei2, rawItem.imei2))) return true;
            return false;
          }

          // Para productos SOLO_SERIE sin IMEI
          if (rawItem.serie && ing.serie && cleanSerialCode(ing.serie) === cleanSerialCode(rawItem.serie)) {
            const iSku = (ing.sku || '').trim().toUpperCase();
            if (!iSku || iSku === skuCodeUpper) return true;
          }
          return false;
        });
        if (candidate) {
          targetIngresoId = candidate.id;
        }

        // Fallback por SKU para categorías sin IMEI (electrohogar, TVs, laptops, accesorios)
        if (!targetIngresoId) {
          const fallbackCandidate = ingresos.find((ing) => {
            if (matchedIngresoIds.has(ing.id) || alreadyDispatchedIngresoIds.has(ing.id)) return false;
            const iSku = (ing.sku || '').trim().toUpperCase();
            const iProd = (ing.producto || '').trim().toUpperCase();
            const cleanIngI1 = cleanSerialCode(ing.imei1);
            const cleanIngI2 = cleanSerialCode(ing.imei2);
            if (cleanIngI1 || cleanIngI2) return false;
            return (iSku === skuCodeUpper || iProd === skuCodeUpper) && ing.estadoUnidad !== 'SALIDA';
          });
          if (fallbackCandidate) {
            targetIngresoId = fallbackCandidate.id;
          }
        }
      }

      if (targetIngresoId) {
        matchedIngresoIds.add(targetIngresoId);
        affectedIngresoIds.push(targetIngresoId);
      }

      if (cleanImei1) usedImeisInBatch.add(cleanImei1);
      if (cleanImei2) usedImeisInBatch.add(cleanImei2);
      if (cleanSerie) usedSeriesInBatch.add(cleanSerie);
      skuCountInBatch.set(skuCodeUpper, usedForSku + 1);

      const newItem: SalidaItem = {
        ...rawItem,
        sku: skuCodeUpper,
        ingresoId: targetIngresoId,
        cantidad: 1,
        usuario: rawItem.usuario || activeUserName,
        vendedor: rawItem.vendedor || activeUserName,
        despachoLoteId: rawItem.despachoLoteId || loteId,
        id: `sal-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        createdAt: now,
      };
      validItems.push(newItem);
    }

    if (validItems.length === 0) {
      return { successCount: 0, errors, loteId };
    }

    // 1. Optimistic update ONLY on legacy pre-READY path (post-READY updates strictly from confirmed atomic commits)
    if (!dashboardStatsInitialized) {
      setSalidas((prev) => {
        const updated = sortSalidasByDate([...validItems, ...prev]);
        saveToLocalCache('salidas', updated);
        return updated;
      });

      if (affectedIngresoIds.length > 0) {
        const affectedSet = new Set(affectedIngresoIds);
        setIngresos((prev) => {
          const updated = prev.map((item) =>
            affectedSet.has(item.id) ? { ...item, estadoUnidad: 'SALIDA' as const } : item
          );
          saveToLocalCache('ingresos', updated);
          return updated;
        });
      }
    }

    // Build optional permanent master dispatch document with real generated salidaIds
    let masterDoc: DespachoMasivoRecord | null = null;
    if (batchSummary) {
      const salidaIdByIngreso = new Map<string, string>();
      validItems.forEach((s) => {
        if (s.ingresoId) salidaIdByIngreso.set(s.ingresoId, s.id);
      });
      masterDoc = {
        ...batchSummary,
        id: `desp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        codigoLote: loteId,
        usuario: batchSummary.usuario || activeUserName,
        grupos: batchSummary.grupos.map((g) => ({
          ...g,
          unidades: g.unidades.map((u) => ({
            ...u,
            salidaId: u.salidaId || (u.ingresoId ? salidaIdByIngreso.get(u.ingresoId) : undefined),
          })),
        })),
        createdAt: now,
      };
    }

    const uid = requireOwnerUid();

    // Post-READY atomic bulk dispatch: commits every sale through executeSafeSalidaTransaction
    // (enforcing maintenanceWriteLock, dual-IMEI & SERIE locks, PEPS consumption, SKU & shard updates)
    if (dashboardStatsInitialized) {
      try {
        const txItems: Array<{ salida: SalidaItem; skuDocId: string; targetIngresoIds: string[] }> = [];
        for (const item of validItems) {
          const skuObj = skus.find(
            (s) => s.sku.trim().toUpperCase() === (item.sku || '').trim().toUpperCase()
          );
          if (skuObj) {
            txItems.push({
              salida: { ...item, ownerId: uid, operationId: createOperationId('sal') },
              skuDocId: skuObj.id,
              targetIngresoIds: item.ingresoId ? [item.ingresoId] : [],
            });
          }
        }

        const bulkRes = await executeSafeBulkSalidasTransaction(db, {
          items: txItems,
          masterDoc,
          ownerId: uid,
          actorName: activeUserName,
          shardCount: dashboardBaseDoc?.shardCount,
        });

        if (bulkRes.committedSalidas.length > 0) {
          setSalidas((prev) => sortSalidasByDate([...bulkRes.committedSalidas, ...prev]));
          if (bulkRes.committedIngresoIds.length > 0) {
            const committedSet = new Set(bulkRes.committedIngresoIds);
            setIngresos((prev) =>
              prev.map((item) =>
                committedSet.has(item.id) ? { ...item, estadoUnidad: 'SALIDA' as const } : item
              )
            );
          }
          setCollectionCounts((prev) => ({
            ...prev,
            salidas: prev.salidas + bulkRes.committedSalidas.length,
          }));
          logActivity({
            usuario: activeUserName,
            email: currentUser?.email || '',
            rol: currentUser?.role || 'Administrador',
            accion: 'SALIDA_STOCK',
            modulo: 'SALIDAS',
            registroAfectado: `${loteId} (${bulkRes.committedSalidas.length} unds atómicas)`,
            detalles: `Despacho masivo atómico registrado (${bulkRes.committedSalidas.length} salidas con bloqueos IMEI/Serie y contadores PEPS).`,
          });
        }

        return {
          successCount: bulkRes.committedSalidas.length,
          errors: [...errors, ...bulkRes.errors],
          loteId,
        };
      } catch (err: any) {
        reportFirestoreErrorContext(err, OperationType.WRITE, 'salidas');
        reportFirestoreWriteError('salidas', err);
        return {
          successCount: 0,
          errors: [...errors, `Error en despacho masivo atómico: ${err?.message || 'Error desconocido'}`],
          loteId,
        };
      }
    }

    // 2. Commit in chunks <= 190 items (pre-READY legacy path)
    try {
      const CHUNK_SIZE = 180;
      const skuDecrementById = new Map<string, number>();
      validItems.forEach((item) => {
        const skuObj = skus.find((s) => s.sku.trim().toUpperCase() === (item.sku || '').trim().toUpperCase());
        if (skuObj) {
          skuDecrementById.set(skuObj.id, (skuDecrementById.get(skuObj.id) || 0) + Math.max(1, Number(item.cantidad) || 1));
        }
      });

      for (let i = 0; i < validItems.length; i += CHUNK_SIZE) {
        const chunk = validItems.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          batch.set(doc(db, 'salidas', item.id), withOwner(item, uid), { merge: true });
          if (item.ingresoId) {
            batch.set(
              doc(db, 'ingresos', item.ingresoId),
              { ownerId: uid, estadoUnidad: 'SALIDA', updatedAt: now },
              { merge: true }
            );
          }
        });
        if (i === 0 && masterDoc) {
          batch.set(doc(db, 'despachos_masivos', masterDoc.id), withOwner(masterDoc, uid), { merge: true });
        }
        await batch.commit();
      }

      const skuDecEntries = Array.from(skuDecrementById.entries());
      for (let i = 0; i < skuDecEntries.length; i += 380) {
        const chunk = skuDecEntries.slice(i, i + 380);
        const batch = writeBatch(db);
        chunk.forEach(([skuId, dec]) => {
          batch.set(
            doc(db, 'skus', skuId),
            { ownerId: uid, stockActual: increment(-dec), updatedAt: now },
            { merge: true }
          );
        });
        await batch.commit();
      }
      setCollectionCounts((prev) => ({ ...prev, salidas: prev.salidas + validItems.length }));

      const groupSummaryText = masterDoc
        ? masterDoc.grupos
            .map(
              (g) =>
                `[${g.nombreGrupo}: ${g.cantidad}x ${g.producto} | ${g.plataformaVenta} | ${g.tipoVenta} ${g.documentoOc} | ${g.empresaFacturacion} | Venta S/ ${g.subtotalVenta.toFixed(2)} | Utilidad S/ ${g.utilidadGrupo.toFixed(2)}]`
            )
            .join(' ; ')
        : `Salida masiva exitosa de ${validItems.length} unidad(es) de inventario.`;

      logActivity({
        usuario: activeUserName,
        email: currentUser?.email || '',
        rol: currentUser?.role || 'Administrador',
        accion: 'SALIDA_STOCK',
        modulo: 'SALIDAS',
        registroAfectado: `${loteId} (${validItems.length} unds${masterDoc ? ` en ${masterDoc.totalGrupos} grupo(s)` : ''})`,
        detalles: groupSummaryText,
      });
    } catch (err: any) {
      reportFirestoreErrorContext(err, OperationType.WRITE, 'salidas');
      reportFirestoreWriteError('salidas', err);
      errors.push(`Error en persistencia Firestore: ${err.message || 'Error desconocido'}`);
    }

    return { successCount: validItems.length, errors, loteId };
  };

  // Devoluciones Actions (atomic writeBatch / post-READY transactions with maintenanceWriteLock guard)
  const addDevolucion = async (devolucionData: Omit<DevolucionItem, 'id' | 'createdAt'>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const nowIso = new Date().toISOString();
    const newItem: DevolucionItem = {
      ...devolucionData,
      ownerId: uid,
      id: `dev-${Date.now()}`,
      createdAt: nowIso,
    };

    const isAccepted =
      (newItem.estadoApelacion === 'ACEPTADO' ||
        newItem.dictamen === 'ACEPTADO' ||
        newItem.sumarStock === true) &&
      newItem.condicionProducto !== 'DAÑADO';

    const batch = writeBatch(db);
    const createdSku = stageModeloErroneoInBatch(batch, uid, newItem);

    let linkedIngreso: IngresoItem | null = null;
    if (isAccepted) {
      const targetSku = (newItem.skuErroneo || newItem.sku || '').trim().toUpperCase();
      const targetProd = (newItem.productoErroneo || newItem.modeloErroneo || newItem.productoCorrecto || '').trim().toUpperCase();
      const skuObj =
        createdSku ||
        skus.find(
          (s) =>
            s.sku.trim().toUpperCase() === targetSku ||
            s.producto.trim().toUpperCase() === targetProd
        );
      const prodName = newItem.productoErroneo || newItem.modeloErroneo || skuObj?.producto || newItem.productoCorrecto || newItem.sku || 'DEVOLUCIÓN';
      const finalSku = newItem.skuErroneo || skuObj?.sku || newItem.sku || 'SKU-DEV';
      const ingresoId = `ing-${newItem.id}`;

      linkedIngreso = {
        id: ingresoId,
        ownerId: uid,
        fechaIngreso: newItem.fechaIngreso || newItem.fechaDespacho || nowIso.split('T')[0],
        sku: finalSku,
        producto: prodName,
        categoria: newItem.categoria || skuObj?.categoria || 'DEVOLUCIONES',
        marca: newItem.marca || skuObj?.marca || 'GENERAL',
        proveedor: newItem.proveedor || newItem.plataformaVenta || 'DEVOLUCION',
        emision: newItem.tipoDocumento === 'FACTURA' ? 'FACTURADO' : 'LIBRE',
        empresaFacturado: (newItem.empresaFacturacion as any) || 'CORPORACION M&P',
        cantidad: 1,
        precioCompra: Number(newItem.precioCompra) || 0,
        serie: newItem.serie || '',
        imei1: newItem.imei1 || '',
        imei2: newItem.imei2 || '',
        tipoControl: newItem.imei1 ? 'IMEI_SERIE' : (newItem.serie ? 'SOLO_SERIE' : 'NINGUNO'),
        estadoUnidad: 'DISPONIBLE',
        esDevolucion: true,
        devolucionId: newItem.id,
        condicionProducto: newItem.condicionProducto || 'NUEVO',
        nroOrdenDevolucion: newItem.nroOrden || '',
        estadoListaBlanca: newItem.estadoListaBlanca,
        observaciones: `INGRESO POR DEVOLUCIÓN (Orden: ${newItem.nroOrden || '-'} - ${newItem.plataformaVenta}) [Condición: ${newItem.condicionProducto || 'NUEVO'}] [SKU Vendido: ${newItem.skuCorrecto || newItem.sku || '-'}] - ${newItem.observaciones || ''}`,
        createdAt: nowIso,
      };
      batch.set(doc(db, 'ingresos', ingresoId), withOwner(linkedIngreso, uid), { merge: true });
      if (skuObj && !createdSku) {
        batch.set(
          doc(db, 'skus', skuObj.id),
          { ownerId: uid, stockActual: increment(1), updatedAt: nowIso },
          { merge: true }
        );
      }
    }

    if (dashboardStatsInitialized && isAccepted && linkedIngreso) {
      const targetSkuUpper = (linkedIngreso.sku || '').trim().toUpperCase();
      const targetSkuObj =
        createdSku || skus.find((s) => s.sku.trim().toUpperCase() === targetSkuUpper);
      if (targetSkuObj) {
        try {
          if (createdSku) {
            await executeSafeCreateSkuTransaction(db, { skuItem: createdSku, ownerId: uid });
            setSkus((prev) => [createdSku, ...prev.filter((s) => s.id !== createdSku.id)]);
          }
          await setDoc(doc(db, 'devoluciones', newItem.id), withOwner(newItem, uid), { merge: true });
          await executeSafeDevolucionAStockTransaction(db, {
            devolucion: {
              ...newItem,
              estadoApelacion: 'ACEPTADO',
              dictamen: 'ACEPTADO',
              sumarStock: true,
              condicionProducto: newItem.condicionProducto || 'NUEVO',
            },
            ingresoFromDevolucion: { ...linkedIngreso, operationId: createOperationId('dev') },
            skuDocId: targetSkuObj.id,
            actorName: currentUser?.nombre || currentUser?.username || 'Usuario',
            shardCount: dashboardBaseDoc?.shardCount,
          });
          setIngresos((prev) =>
            sortIngresosByDate([linkedIngreso!, ...prev.filter((i) => i.id !== linkedIngreso!.id)])
          );
          setDevoluciones((prev) =>
            sortDevolucionesByDate([newItem, ...prev.filter((item) => item.id !== newItem.id)])
          );
          setCollectionCounts((prev) => ({
            ...prev,
            devoluciones: prev.devoluciones + 1,
            ingresos: prev.ingresos + 1,
            skus: createdSku ? prev.skus + 1 : prev.skus,
          }));
          return;
        } catch (err) {
          reportFirestoreErrorContext(err, OperationType.CREATE, `devoluciones/${newItem.id}`);
          reportFirestoreWriteError('devoluciones', err);
          throw err;
        }
      }
    }

    batch.set(doc(db, 'devoluciones', newItem.id), withOwner(newItem, uid), { merge: true });

    if (createdSku) {
      setSkus((prev) => [createdSku, ...prev.filter((s) => s.id !== createdSku.id)]);
    }
    if (linkedIngreso) {
      setIngresos((prev) => {
        const updated = sortIngresosByDate([linkedIngreso!, ...prev.filter((i) => i.id !== linkedIngreso!.id)]);
        saveToLocalCache('ingresos', updated);
        return updated;
      });
    }
    setDevoluciones((prev) => {
      const updated = sortDevolucionesByDate([newItem, ...prev.filter((item) => item.id !== newItem.id)]);
      saveToLocalCache('devoluciones', updated);
      return updated;
    });

    try {
      await batch.commit();
      setCollectionCounts((prev) => ({
        ...prev,
        devoluciones: prev.devoluciones + 1,
        ingresos: linkedIngreso ? prev.ingresos + 1 : prev.ingresos,
        skus: createdSku ? prev.skus + 1 : prev.skus,
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `devoluciones/${newItem.id}`);
      reportFirestoreWriteError('devoluciones', err);
    }
  };

  const updateDevolucion = async (id: string, updatedData: Partial<DevolucionItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const current = devoluciones.find((d) => d.id === id);
    const mergedDev = { ...current, ...updatedData } as DevolucionItem;
    const batch = writeBatch(db);
    const createdSku = current ? stageModeloErroneoInBatch(batch, uid, mergedDev) : null;

    batch.set(
      doc(db, 'devoluciones', id),
      cleanFirestoreData({ ...updatedData, updatedAt: new Date().toISOString() }),
      { merge: true }
    );

    const ingresoId = `ing-${id}`;
    const hasExistingLinkedIngreso = ingresos.some((i) => i.id === ingresoId);
    let updatedIngreso: Partial<IngresoItem> | null = null;
    let linkedSkuDocId: string | undefined;

    if (current && hasExistingLinkedIngreso) {
      const targetSku = (mergedDev.skuErroneo || mergedDev.sku || '').trim().toUpperCase();
      const targetProd = (mergedDev.productoErroneo || mergedDev.modeloErroneo || mergedDev.productoCorrecto || '').trim().toUpperCase();
      const skuObj =
        createdSku ||
        skus.find(
          (s) =>
            s.sku.trim().toUpperCase() === targetSku ||
            s.producto.trim().toUpperCase() === targetProd
        );
      linkedSkuDocId = skuObj?.id;
      const prodName = mergedDev.productoErroneo || mergedDev.modeloErroneo || skuObj?.producto || mergedDev.productoCorrecto || mergedDev.sku || 'DEVOLUCIÓN';
      const finalSku = mergedDev.skuErroneo || skuObj?.sku || mergedDev.sku || 'SKU-DEV';

      updatedIngreso = {
        fechaIngreso: mergedDev.fechaIngreso || mergedDev.fechaDespacho || new Date().toISOString().split('T')[0],
        sku: finalSku,
        producto: prodName,
        categoria: mergedDev.categoria || skuObj?.categoria || 'DEVOLUCIONES',
        marca: mergedDev.marca || skuObj?.marca || 'GENERAL',
        proveedor: mergedDev.proveedor || mergedDev.plataformaVenta || 'DEVOLUCION',
        emision: mergedDev.tipoDocumento === 'FACTURA' ? 'FACTURADO' : 'LIBRE',
        empresaFacturado: (mergedDev.empresaFacturacion as any) || 'CORPORACION M&P',
        precioCompra: Number(mergedDev.precioCompra) || 0,
        serie: mergedDev.serie || '',
        imei1: mergedDev.imei1 || '',
        imei2: mergedDev.imei2 || '',
        estadoListaBlanca: mergedDev.estadoListaBlanca,
        observaciones: `DEVOLUCIÓN (Orden: ${mergedDev.nroOrden || '-'}) [SKU Vendido: ${mergedDev.skuCorrecto || mergedDev.sku || '-'}] - ${mergedDev.observaciones || 'Ingreso por Devolución'}`,
        updatedAt: new Date().toISOString(),
      };
      if (!dashboardStatsInitialized) {
        batch.set(doc(db, 'ingresos', ingresoId), cleanFirestoreData(updatedIngreso), { merge: true });
      }
    }

    if (dashboardStatsInitialized && updatedIngreso && linkedSkuDocId) {
      try {
        if (createdSku) {
          await executeSafeCreateSkuTransaction(db, { skuItem: createdSku, ownerId: uid });
          setSkus((prev) => [createdSku, ...prev.filter((s) => s.id !== createdSku.id)]);
        }
        await executeSafeEditIngresoTransaction(db, {
          ingresoId,
          updatedData: updatedIngreso,
          skuDocId: linkedSkuDocId,
          shardCount: dashboardBaseDoc?.shardCount,
        });
        await setDoc(
          doc(db, 'devoluciones', id),
          cleanFirestoreData({ ...updatedData, updatedAt: new Date().toISOString() }),
          { merge: true }
        );
        setDevoluciones((prev) =>
          sortDevolucionesByDate(prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item)))
        );
        setIngresos((prev) =>
          sortIngresosByDate(prev.map((item) => (item.id === ingresoId ? { ...item, ...updatedIngreso! } : item)))
        );
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.UPDATE, `devoluciones/${id}`);
        reportFirestoreWriteError('devoluciones', err);
        throw err;
      }
    }

    if (createdSku) {
      setSkus((prev) => [createdSku, ...prev.filter((s) => s.id !== createdSku.id)]);
    }
    setDevoluciones((prev) => {
      const updated = sortDevolucionesByDate(prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item)));
      saveToLocalCache('devoluciones', updated);
      return updated;
    });
    if (updatedIngreso) {
      setIngresos((prev) => {
        const updated = sortIngresosByDate(prev.map((item) => (item.id === ingresoId ? { ...item, ...updatedIngreso! } : item)));
        saveToLocalCache('ingresos', updated);
        return updated;
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `devoluciones/${id}`);
      reportFirestoreWriteError('devoluciones', err);
    }
  };

  const updateDevolucionEstado = async (id: string, estadoApelacion: EstadoApelacion) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const current = devoluciones.find((d) => d.id === id);
    const batch = writeBatch(db);
    const createdSku = current
      ? stageModeloErroneoInBatch(batch, uid, { ...current, estadoApelacion })
      : null;

    batch.set(
      doc(db, 'devoluciones', id),
      cleanFirestoreData({ estadoApelacion, updatedAt: new Date().toISOString() }),
      { merge: true }
    );

    if (createdSku) {
      setSkus((prev) => [createdSku, ...prev.filter((s) => s.id !== createdSku.id)]);
    }
    setDevoluciones((prev) => {
      const updated = sortDevolucionesByDate(prev.map((item) => (item.id === id ? { ...item, estadoApelacion } : item)));
      saveToLocalCache('devoluciones', updated);
      return updated;
    });
    try {
      await batch.commit();
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `devoluciones/${id}`);
      reportFirestoreWriteError('devoluciones', err);
    }
  };

  const updateDevolucionCondicion = async (
    id: string,
    condicionProducto: EstadoCondicionProducto
  ) => {
    assertNotInMaintenanceLock();
    requireOwnerUid();
    setDevoluciones((prev) => {
      const updated = sortDevolucionesByDate(prev.map((item) => (item.id === id ? { ...item, condicionProducto } : item)));
      saveToLocalCache('devoluciones', updated);
      return updated;
    });
    try {
      await setDoc(
        doc(db, 'devoluciones', id),
        cleanFirestoreData({ condicionProducto, updatedAt: new Date().toISOString() }),
        { merge: true }
      );
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `devoluciones/${id}`);
      reportFirestoreWriteError('devoluciones', err);
    }
  };

  const deleteDevolucion = async (id: string) => {
    assertAdminRole('eliminar registros de devoluciones');
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const linkedIngresoId = `ing-${id}`;
    const linkedIngreso = ingresos.find((item) => item.id === linkedIngresoId);
    const skuObj = linkedIngreso
      ? skus.find((s) => s.sku.trim().toUpperCase() === (linkedIngreso.sku || '').trim().toUpperCase())
      : undefined;

    if (dashboardStatsInitialized) {
      try {
        const res = await executeSafeDeleteDevolucionTransaction(db, {
          devolucionId: id,
          skuDocId: skuObj?.id,
          shardCount: dashboardBaseDoc?.shardCount,
        });
        if (res.deleted) {
          setDevoluciones((prev) => prev.filter((item) => item.id !== id));
          if (res.deletedLinkedIngreso) {
            setIngresos((prev) => prev.filter((item) => item.id !== linkedIngresoId));
          }
          setCollectionCounts((prev) => ({
            ...prev,
            devoluciones: Math.max(0, prev.devoluciones - 1),
            ingresos: res.deletedLinkedIngreso ? Math.max(0, prev.ingresos - 1) : prev.ingresos,
          }));
        }
        return;
      } catch (err) {
        reportFirestoreErrorContext(err, OperationType.DELETE, `devoluciones/${id}`);
        reportFirestoreWriteError('devoluciones', err);
        throw err;
      }
    }

    setDevoluciones((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveToLocalCache('devoluciones', updated);
      return updated;
    });

    setIngresos((prev) => {
      const updated = prev.filter((item) => item.id !== linkedIngresoId);
      saveToLocalCache('ingresos', updated);
      return updated;
    });

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'devoluciones', id));
      if (linkedIngreso) {
        batch.delete(doc(db, 'ingresos', linkedIngresoId));
        if (linkedIngreso.estadoUnidad !== 'SALIDA' && skuObj) {
          batch.set(
            doc(db, 'skus', skuObj.id),
            { ownerId: uid, stockActual: increment(-1), updatedAt: new Date().toISOString() },
            { merge: true }
          );
        }
      }
      await batch.commit();
      setCollectionCounts((prev) => ({
        ...prev,
        devoluciones: Math.max(0, prev.devoluciones - 1),
        ingresos: linkedIngreso ? Math.max(0, prev.ingresos - 1) : prev.ingresos,
      }));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `devoluciones/${id}`);
      reportFirestoreWriteError('devoluciones', err);
    }
  };

  const ingresarDevolucionAStock = async (devolucionId: string) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const dev = devoluciones.find((d) => d.id === devolucionId);
    if (!dev) {
      return { success: false, message: 'Devolución no encontrada' };
    }

    const nowIso = new Date().toISOString();
    const batch = writeBatch(db);
    const updatedDevPatch: Partial<DevolucionItem> = {
      sumarStock: true,
      dictamen: 'ACEPTADO',
      estadoApelacion: 'ACEPTADO',
    };
    const createdSku = stageModeloErroneoInBatch(batch, uid, { ...dev, ...updatedDevPatch });

    const targetSku = (dev.skuErroneo || dev.sku || '').trim().toUpperCase();
    const targetProd = (dev.productoErroneo || dev.modeloErroneo || dev.productoCorrecto || '').trim().toUpperCase();
    const skuObj =
      createdSku ||
      skus.find(
        (s) =>
          s.sku.trim().toUpperCase() === targetSku ||
          s.producto.trim().toUpperCase() === targetProd
      );
    const prodName = dev.productoErroneo || dev.modeloErroneo || skuObj?.producto || dev.productoCorrecto || dev.sku || 'DEVOLUCIÓN';
    const finalSku = dev.skuErroneo || skuObj?.sku || dev.sku || 'SKU-DEV';
    const ingresoId = `ing-${dev.id}`;
    const alreadyHadIngreso = ingresos.some((i) => i.id === ingresoId);

    const linkedIngreso: IngresoItem = {
      id: ingresoId,
      ownerId: uid,
      fechaIngreso: dev.fechaIngreso || dev.fechaDespacho || nowIso.split('T')[0],
      sku: finalSku,
      producto: prodName,
      categoria: dev.categoria || skuObj?.categoria || 'DEVOLUCIONES',
      marca: dev.marca || skuObj?.marca || 'GENERAL',
      proveedor: dev.proveedor || dev.plataformaVenta || 'DEVOLUCION',
      emision: dev.tipoDocumento === 'FACTURA' ? 'FACTURADO' : 'LIBRE',
      empresaFacturado: (dev.empresaFacturacion as any) || 'CORPORACION M&P',
      cantidad: 1,
      precioCompra: Number(dev.precioCompra) || 0,
      serie: dev.serie || '',
      imei1: dev.imei1 || '',
      imei2: dev.imei2 || '',
      tipoControl: dev.imei1 ? 'IMEI_SERIE' : (dev.serie ? 'SOLO_SERIE' : 'NINGUNO'),
      estadoUnidad: 'DISPONIBLE',
      esDevolucion: true,
      devolucionId: dev.id,
      condicionProducto: dev.condicionProducto || 'NUEVO',
      nroOrdenDevolucion: dev.nroOrden || '',
      estadoListaBlanca: dev.estadoListaBlanca,
      observaciones: `INGRESO POR DEVOLUCIÓN (Orden: ${dev.nroOrden || '-'} - ${dev.plataformaVenta}) [Condición: ${dev.condicionProducto || 'NUEVO'}] [SKU Vendido: ${dev.skuCorrecto || dev.sku || '-'}] - ${dev.observaciones || ''}`,
      createdAt: nowIso,
    };

    // Multi-user safe atomic devolucion-to-stock transaction (activates automatically after Etapa 2)
    if (dashboardStatsInitialized && skuObj && !createdSku) {
      try {
        const txRes = await executeSafeDevolucionAStockTransaction(db, {
          devolucion: dev,
          ingresoFromDevolucion: linkedIngreso,
          skuDocId: skuObj.id,
          actorName: currentUser?.nombre || currentUser?.username || 'Administrador',
          shardCount: dashboardBaseDoc?.shardCount,
        });
        setDevoluciones((prev) =>
          sortDevolucionesByDate(prev.map((item) => (item.id === dev.id ? { ...item, ...updatedDevPatch } : item)))
        );
        if (!txRes.alreadyApplied) {
          setIngresos((prev) =>
            sortIngresosByDate([{ ...linkedIngreso, cantidadDisponible: 1 }, ...prev.filter((i) => i.id !== ingresoId)])
          );
          setCollectionCounts((prev) => ({ ...prev, ingresos: prev.ingresos + 1 }));
        }
        return {
          success: true,
          message: `Producto reingresado a inventario exitosamente con código ${finalSku}`,
          ingresoId,
        };
      } catch (err: any) {
        reportFirestoreErrorContext(err, OperationType.WRITE, `ingresos/${ingresoId}`);
        reportFirestoreWriteError('ingresos', err);
        return { success: false, message: err.message || 'Error al guardar en base de datos' };
      }
    }

    batch.set(
      doc(db, 'devoluciones', dev.id),
      cleanFirestoreData({ ...updatedDevPatch, updatedAt: nowIso }),
      { merge: true }
    );
    batch.set(doc(db, 'ingresos', ingresoId), withOwner(linkedIngreso, uid), { merge: true });
    if (skuObj && !createdSku && !alreadyHadIngreso) {
      batch.set(
        doc(db, 'skus', skuObj.id),
        { stockActual: increment(1), updatedAt: nowIso },
        { merge: true }
      );
    }

    if (createdSku) {
      setSkus((prev) => [createdSku, ...prev.filter((s) => s.id !== createdSku.id)]);
    }
    setDevoluciones((prev) => {
      const updated = sortDevolucionesByDate(prev.map((item) => (item.id === dev.id ? { ...item, ...updatedDevPatch } : item)));
      saveToLocalCache('devoluciones', updated);
      return updated;
    });
    setIngresos((prev) => {
      const updated = sortIngresosByDate([linkedIngreso, ...prev.filter((i) => i.id !== ingresoId)]);
      saveToLocalCache('ingresos', updated);
      return updated;
    });

    try {
      await batch.commit();
      if (!alreadyHadIngreso) {
        setCollectionCounts((prev) => ({ ...prev, ingresos: prev.ingresos + 1 }));
      }
      return { success: true, message: `Producto reingresado a inventario exitosamente con código ${finalSku}`, ingresoId };
    } catch (err: any) {
      reportFirestoreErrorContext(err, OperationType.WRITE, `ingresos/${ingresoId}`);
      reportFirestoreWriteError('ingresos', err);
      return { success: false, message: err.message || 'Error al guardar en base de datos' };
    }
  };

  // Ventas Directas Actions (atomic writeBatch + ownerId)
  const addVentaDirecta = async (
    ventaData: Omit<VentaDirectaItem, 'id' | 'createdAt'>,
    initialPayment?: {
      montoInicial?: number;
      metodoPago?: MetodoPagoVentaDirecta;
      nroOperacion?: string;
      observaciones?: string;
      fechaHora?: string;
    }
  ): Promise<{ success: boolean; venta?: VentaDirectaItem; abonoInicial?: AbonoVentaDirecta }> => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const nowIso = new Date().toISOString();
    const saleId = `vd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const dateDigits = (ventaData.fechaPedido || nowIso.split('T')[0]).replace(/[^0-9]/g, '').slice(2, 8);
    const shortRand = String(Date.now()).slice(-4);
    const codigoVenta = (ventaData.codigoVenta || '').trim() || `VD-${dateDigits}-${shortRand}`;

    const totalVenta = Math.max(0, roundCurrency(Number(ventaData.precioVenta) || 0));
    const cantidad = Math.max(1, Number(ventaData.cantidad) || 1);
    const precioUnitario =
      ventaData.precioUnitario !== undefined && Number(ventaData.precioUnitario) > 0
        ? roundCurrency(Number(ventaData.precioUnitario))
        : roundCurrency(totalVenta / cantidad);

    const rawInicial =
      initialPayment?.montoInicial !== undefined
        ? Number(initialPayment.montoInicial)
        : Number(ventaData.montoInicial) || 0;
    const montoInicial = Math.max(0, Math.min(totalVenta, roundCurrency(rawInicial)));
    const saldoPendiente = Math.max(0, roundCurrency(totalVenta - montoInicial));
    const metodoPago: MetodoPagoVentaDirecta =
      initialPayment?.metodoPago || ventaData.metodoPago || 'EFECTIVO';

    const estadoCalculado: EstadoPagoDirecta =
      totalVenta > 0 && saldoPendiente <= 0.009
        ? 'CANCELADO'
        : montoInicial > 0.009
        ? 'PAGO PARCIAL'
        : 'PENDIENTE';

    const actorName = currentUser?.nombre || currentUser?.username || 'Sistema';
    const actorRole = currentUser?.role || 'Vendedor';
    const fechaHoraInicial = initialPayment?.fechaHora || nowIso;

    const newItem: VentaDirectaItem = {
      ...ventaData,
      ownerId: uid,
      id: saleId,
      codigoVenta,
      cantidad,
      precioUnitario,
      precioVenta: totalVenta,
      metodoPago,
      montoInicial,
      montoPagado: montoInicial,
      saldoPendiente,
      estadoPago: estadoCalculado,
      fechaUltimoAbono: montoInicial > 0 ? fechaHoraInicial : undefined,
      cantidadAbonos: montoInicial > 0 ? 1 : 0,
      usaControlAbonos: true,
      usuarioRegistro: actorName,
      createdAt: nowIso,
    };

    let abonoInicial: AbonoVentaDirecta | undefined;
    if (montoInicial > 0.009) {
      abonoInicial = {
        id: `abono-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ownerId: uid,
        ventaId: saleId,
        fechaHora: fechaHoraInicial,
        monto: montoInicial,
        metodoPago,
        nroOperacion: (initialPayment?.nroOperacion || '').trim(),
        observaciones:
          (initialPayment?.observaciones || '').trim() ||
          (saldoPendiente <= 0.009 ? 'Pago total al registrar venta' : 'Adelanto inicial'),
        usuario: actorName,
        usuarioRol: actorRole,
        tipoMovimiento: 'ADELANTO_INICIAL',
        createdAt: nowIso,
      };
    }

    setVentasDirectas((prev) => {
      const updated = [newItem, ...prev.filter((item) => item.id !== newItem.id)];
      saveToLocalCache('ventasDirectas', updated);
      return updated;
    });

    if (abonoInicial) {
      setVentasDirectasAbonos((prev) => {
        const updated = [...prev.filter((a) => a.id !== abonoInicial!.id), abonoInicial!];
        saveToLocalCache('ventasDirectasAbonos', updated);
        return updated;
      });
    }

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'ventasDirectas', newItem.id), withOwner(newItem, uid), { merge: true });
      if (abonoInicial) {
        batch.set(
          doc(db, 'ventasDirectasAbonos', abonoInicial.id),
          withOwner(abonoInicial, uid),
          { merge: true }
        );
      }
      await batch.commit();
      setCollectionCounts((prev) => ({ ...prev, ventasDirectas: prev.ventasDirectas + 1 }));

      logActivity({
        usuario: actorName,
        email: currentUser?.email,
        rol: actorRole,
        accion: 'VENTA_DIRECTA',
        modulo: 'Ventas Directas',
        registroAfectado: `${codigoVenta} - ${newItem.cliente}`,
        detalles: `Venta directa registrada por S/ ${totalVenta.toFixed(2)}. Adelanto inicial: S/ ${montoInicial.toFixed(2)} (${metodoPago}). Saldo: S/ ${saldoPendiente.toFixed(2)} [${estadoCalculado}].`,
      });
      return { success: true, venta: newItem, abonoInicial };
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `ventasDirectas/${newItem.id}`);
      reportFirestoreWriteError('ventasDirectas', err);
      return { success: false, venta: newItem, abonoInicial };
    }
  };

  const updateVentaDirecta = async (id: string, updatedData: Partial<VentaDirectaItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const existing = ventasDirectas.find((v) => v.id === id);
    const abonosDeVenta = ventasDirectasAbonos.filter((a) => a.ventaId === id);

    let mergedPatch: Partial<VentaDirectaItem> = { ...updatedData };
    if (existing) {
      const candidate: VentaDirectaItem = { ...existing, ...updatedData };
      if (abonosDeVenta.length > 0 || candidate.usaControlAbonos) {
        const summary = computeVentaPaymentSummary(candidate, abonosDeVenta);
        mergedPatch = {
          ...mergedPatch,
          montoPagado: summary.totalAbonado,
          saldoPendiente: summary.saldoPendiente,
          estadoPago: summary.estadoCalculado,
          fechaUltimoAbono: summary.fechaUltimoAbono || undefined,
          cantidadAbonos: summary.abonosOrdenados.length,
        };
      }
    }

    setVentasDirectas((prev) => {
      const updated = prev.map((item) => (item.id === id ? { ...item, ...mergedPatch } : item));
      saveToLocalCache('ventasDirectas', updated);
      return updated;
    });
    try {
      await setDoc(
        doc(db, 'ventasDirectas', id),
        cleanFirestoreData({ ...mergedPatch, updatedAt: new Date().toISOString() }),
        { merge: true }
      );
      const isOnlyDispatchToggle =
        typeof updatedData.despachado === 'boolean' &&
        Object.keys(updatedData).every((k) =>
          ['despachado', 'fechaDespacho', 'despachadoPor'].includes(k)
        );
      logActivity({
        usuario: currentUser?.nombre || currentUser?.username || 'Sistema',
        email: currentUser?.email,
        rol: currentUser?.role || 'Administrador',
        accion: 'EDITAR',
        modulo: 'Ventas Directas',
        registroAfectado: `${existing?.codigoVenta || existing?.nroDocumento || id} - ${mergedPatch.cliente || existing?.cliente || ''}`,
        detalles: isOnlyDispatchToggle
          ? updatedData.despachado
            ? 'Venta directa marcada como DESPACHADA.'
            : 'Despacho de venta directa desmarcado (pendiente de despacho).'
          : 'Actualización de datos de venta directa (sin alterar historial de abonos).',
      });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `ventasDirectas/${id}`);
      reportFirestoreWriteError('ventasDirectas', err);
    }
  };

  const addAbonoVentaDirecta = async (params: {
    ventaId: string;
    monto: number;
    metodoPago: MetodoPagoVentaDirecta;
    fechaHora?: string;
    nroOperacion?: string;
    observaciones?: string;
  }): Promise<{
    success: boolean;
    error?: string;
    abono?: AbonoVentaDirecta;
    newStatus?: EstadoPagoDirecta;
  }> => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const venta = ventasDirectas.find((v) => v.id === params.ventaId);
    if (!venta) {
      return { success: false, error: 'No se encontró la venta seleccionada.' };
    }

    const monto = roundCurrency(Number(params.monto));
    if (!Number.isFinite(monto) || monto <= 0) {
      return { success: false, error: 'El monto del abono debe ser mayor a S/ 0.00.' };
    }

    // Ensure existing abonos are loaded for this sale before computing running balance
    const existingAbonos = await loadAbonosForVenta(params.ventaId);
    const currentSummary = computeVentaPaymentSummary(venta, existingAbonos);

    if (currentSummary.saldoPendiente <= 0.009) {
      return { success: false, error: 'Esta venta ya se encuentra cancelada al 100%.' };
    }

    if (monto > currentSummary.saldoPendiente + 0.009) {
      return {
        success: false,
        error: `El abono (S/ ${monto.toFixed(2)}) supera el saldo pendiente actual (S/ ${currentSummary.saldoPendiente.toFixed(2)}).`,
      };
    }

    const nowIso = new Date().toISOString();
    const actorName = currentUser?.nombre || currentUser?.username || 'Sistema';
    const actorRole = currentUser?.role || 'Vendedor';

    const newAbono: AbonoVentaDirecta = {
      id: `abono-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: uid,
      ventaId: venta.id,
      fechaHora: params.fechaHora && params.fechaHora.trim() ? params.fechaHora.trim() : nowIso,
      monto,
      metodoPago: params.metodoPago,
      nroOperacion: (params.nroOperacion || '').trim(),
      observaciones: (params.observaciones || '').trim(),
      usuario: actorName,
      usuarioRol: actorRole,
      tipoMovimiento: 'ABONO',
      createdAt: nowIso,
    };

    const nextAbonos = [...existingAbonos, newAbono];
    const nextSummary = computeVentaPaymentSummary(
      { ...venta, usaControlAbonos: true },
      nextAbonos
    );

    const parentSummaryUpdate: Partial<VentaDirectaItem> = {
      montoPagado: nextSummary.totalAbonado,
      saldoPendiente: nextSummary.saldoPendiente,
      estadoPago: nextSummary.estadoCalculado,
      fechaUltimoAbono: nextSummary.fechaUltimoAbono || newAbono.fechaHora,
      cantidadAbonos: nextSummary.abonosOrdenados.length,
      usaControlAbonos: true,
    };

    setVentasDirectasAbonos((prev) => {
      const updated = [...prev.filter((a) => a.id !== newAbono.id), newAbono];
      saveToLocalCache('ventasDirectasAbonos', updated);
      return updated;
    });

    setVentasDirectas((prev) => {
      const updated = prev.map((item) =>
        item.id === venta.id ? { ...item, ...parentSummaryUpdate } : item
      );
      saveToLocalCache('ventasDirectas', updated);
      return updated;
    });

    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'ventasDirectasAbonos', newAbono.id),
        withOwner(newAbono, uid),
        { merge: true }
      );
      batch.set(
        doc(db, 'ventasDirectas', venta.id),
        cleanFirestoreData({ ...parentSummaryUpdate, updatedAt: nowIso }),
        { merge: true }
      );
      await batch.commit();

      logActivity({
        usuario: actorName,
        email: currentUser?.email,
        rol: actorRole,
        accion: 'VENTA_DIRECTA',
        modulo: 'Ventas Directas - Abonos',
        registroAfectado: `${venta.codigoVenta || venta.nroDocumento || venta.id} - ${venta.cliente}`,
        detalles: `Abono #${nextSummary.abonosOrdenados.length} registrado por S/ ${monto.toFixed(2)} (${params.metodoPago}${newAbono.nroOperacion ? ` • Op: ${newAbono.nroOperacion}` : ''}). Total abonado: S/ ${nextSummary.totalAbonado.toFixed(2)}. Saldo pendiente: S/ ${nextSummary.saldoPendiente.toFixed(2)} [${nextSummary.estadoCalculado}].`,
      });
      return { success: true, abono: newAbono, newStatus: nextSummary.estadoCalculado };
    } catch (err: any) {
      reportFirestoreErrorContext(err, OperationType.WRITE, `ventasDirectasAbonos/${newAbono.id}`);
      reportFirestoreWriteError('ventasDirectasAbonos', err);
      return {
        success: false,
        error: err?.message || 'Error al guardar el abono en la base de datos.',
      };
    }
  };

  const addBulkVentasDirectas = async (
    items: Array<{
      venta: Omit<VentaDirectaItem, 'id' | 'createdAt'>;
      initialPayment?: {
        montoInicial?: number;
        metodoPago?: MetodoPagoVentaDirecta;
        nroOperacion?: string;
        observaciones?: string;
        fechaHora?: string;
      };
    }>
  ): Promise<{ successCount: number; abonosCount: number; errors: string[] }> => {
    if (!items || items.length === 0) {
      return { successCount: 0, abonosCount: 0, errors: [] };
    }

    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const actorName = currentUser?.nombre || currentUser?.username || 'Sistema';
    const actorRole = currentUser?.role || 'Vendedor';
    const baseTs = Date.now();

    const newVentas: VentaDirectaItem[] = [];
    const newAbonos: AbonoVentaDirecta[] = [];
    const errors: string[] = [];

    items.forEach((entry, idx) => {
      const ventaData = entry.venta;
      const initialPayment = entry.initialPayment;
      const nowIso = new Date(baseTs + idx).toISOString();
      const rand = Math.random().toString(36).slice(2, 6);
      const saleId = `vd-${baseTs}-${idx}-${rand}`;
      const dateDigits = (ventaData.fechaPedido || nowIso.split('T')[0])
        .replace(/[^0-9]/g, '')
        .slice(2, 8);
      const seqSuffix = `${String(baseTs).slice(-3)}${String(idx + 1).padStart(2, '0')}`;
      const codigoVenta = (ventaData.codigoVenta || '').trim() || `VD-${dateDigits}-${seqSuffix}`;

      const totalVenta = Math.max(0, roundCurrency(Number(ventaData.precioVenta) || 0));
      const cantidad = Math.max(1, Number(ventaData.cantidad) || 1);
      const precioUnitario =
        ventaData.precioUnitario !== undefined && Number(ventaData.precioUnitario) > 0
          ? roundCurrency(Number(ventaData.precioUnitario))
          : roundCurrency(totalVenta / cantidad);

      const rawInicial =
        initialPayment?.montoInicial !== undefined
          ? Number(initialPayment.montoInicial)
          : Number(ventaData.montoInicial) || 0;
      const montoInicial = Math.max(0, Math.min(totalVenta, roundCurrency(rawInicial)));
      const saldoPendiente = Math.max(0, roundCurrency(totalVenta - montoInicial));
      const metodoPago: MetodoPagoVentaDirecta =
        initialPayment?.metodoPago || ventaData.metodoPago || 'EFECTIVO';

      const estadoCalculado: EstadoPagoDirecta =
        totalVenta > 0 && saldoPendiente <= 0.009
          ? 'CANCELADO'
          : montoInicial > 0.009
          ? 'PAGO PARCIAL'
          : 'PENDIENTE';

      const fechaHoraInicial = initialPayment?.fechaHora || nowIso;

      const newVenta: VentaDirectaItem = {
        ...ventaData,
        ownerId: uid,
        id: saleId,
        codigoVenta,
        cantidad,
        precioUnitario,
        precioVenta: totalVenta,
        metodoPago,
        montoInicial,
        montoPagado: montoInicial,
        saldoPendiente,
        estadoPago: estadoCalculado,
        fechaUltimoAbono: montoInicial > 0 ? fechaHoraInicial : undefined,
        cantidadAbonos: montoInicial > 0 ? 1 : 0,
        usaControlAbonos: true,
        usuarioRegistro: actorName,
        createdAt: nowIso,
      };
      newVentas.push(newVenta);

      if (montoInicial > 0.009) {
        newAbonos.push({
          id: `abono-${baseTs}-${idx}-${rand}`,
          ownerId: uid,
          ventaId: saleId,
          fechaHora: fechaHoraInicial,
          monto: montoInicial,
          metodoPago,
          nroOperacion: (initialPayment?.nroOperacion || '').trim(),
          observaciones:
            (initialPayment?.observaciones || '').trim() ||
            (saldoPendiente <= 0.009
              ? 'Pago total al registrar venta masiva'
              : 'Adelanto inicial (registro masivo)'),
          usuario: actorName,
          usuarioRol: actorRole,
          tipoMovimiento: 'ADELANTO_INICIAL',
          createdAt: nowIso,
        });
      }
    });

    setVentasDirectas((prev) => {
      const existingIds = new Set(newVentas.map((v) => v.id));
      const updated = [...newVentas, ...prev.filter((item) => !existingIds.has(item.id))];
      saveToLocalCache('ventasDirectas', updated);
      return updated;
    });

    if (newAbonos.length > 0) {
      setVentasDirectasAbonos((prev) => {
        const existingIds = new Set(newAbonos.map((a) => a.id));
        const updated = [...prev.filter((a) => !existingIds.has(a.id)), ...newAbonos];
        saveToLocalCache('ventasDirectasAbonos', updated);
        return updated;
      });
    }

    // Persist to Firestore in atomic writeBatch chunks (parent sale always batched with/before its abono)
    try {
      const ops: Array<{ col: 'ventasDirectas' | 'ventasDirectasAbonos'; id: string; data: any }> = [];
      newVentas.forEach((v) => ops.push({ col: 'ventasDirectas', id: v.id, data: v }));
      newAbonos.forEach((a) => ops.push({ col: 'ventasDirectasAbonos', id: a.id, data: a }));

      const CHUNK_SIZE = 400;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const chunk = ops.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((op) => {
          batch.set(doc(db, op.col, op.id), withOwner(op.data, uid), { merge: true });
        });
        await batch.commit();
      }
      setCollectionCounts((prev) => ({
        ...prev,
        ventasDirectas: prev.ventasDirectas + newVentas.length,
      }));

      const sumTotal = roundCurrency(newVentas.reduce((s, v) => s + v.precioVenta, 0));
      const sumAbonos = roundCurrency(newAbonos.reduce((s, a) => s + a.monto, 0));

      logActivity({
        usuario: actorName,
        email: currentUser?.email,
        rol: actorRole,
        accion: 'VENTA_DIRECTA',
        modulo: 'Ventas Directas (Masivo)',
        registroAfectado: `Lote de ${newVentas.length} ventas directas`,
        detalles: `Registro masivo de ${newVentas.length} ventas directas por S/ ${sumTotal.toFixed(2)}. Adelantos iniciales registrados: ${newAbonos.length} por S/ ${sumAbonos.toFixed(2)}.`,
      });
    } catch (err: any) {
      reportFirestoreErrorContext(err, OperationType.WRITE, 'ventasDirectas');
      reportFirestoreWriteError('ventasDirectas', err);
      errors.push(err?.message || 'Error al sincronizar el lote en la base de datos.');
    }

    return {
      successCount: newVentas.length,
      abonosCount: newAbonos.length,
      errors,
    };
  };

  const deleteVentaDirecta = async (id: string) => {
    assertAdminRole('eliminar ventas directas');
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const existing = ventasDirectas.find((v) => v.id === id);
    setVentasDirectas((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveToLocalCache('ventasDirectas', updated);
      return updated;
    });
    setVentasDirectasAbonos((prev) => {
      const updated = prev.filter((a) => a.ventaId !== id);
      saveToLocalCache('ventasDirectasAbonos', updated);
      return updated;
    });
    try {
      // Find any child payment records for this sale and batch-delete them with the parent
      const childSnap = await getDocs(
        query(
          collection(db, 'ventasDirectasAbonos'),
          where('ventaId', '==', id),
          limit(200)
        )
      );
      const batch = writeBatch(db);
      batch.delete(doc(db, 'ventasDirectas', id));
      childSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      setCollectionCounts((prev) => ({
        ...prev,
        ventasDirectas: Math.max(0, prev.ventasDirectas - 1),
      }));

      logActivity({
        usuario: currentUser?.nombre || currentUser?.username || 'Sistema',
        email: currentUser?.email,
        rol: currentUser?.role || 'Administrador',
        accion: 'ELIMINAR',
        modulo: 'Ventas Directas',
        registroAfectado: `${existing?.codigoVenta || existing?.nroDocumento || id} - ${existing?.cliente || ''}`,
        detalles: `Venta directa y ${childSnap.size} abono(s) asociados eliminados.`,
      });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `ventasDirectas/${id}`);
      reportFirestoreWriteError('ventasDirectas', err);
    }
  };

  // Proveedores Actions
  const addProveedor = async (provData: Omit<ProveedorItem, 'id' | 'createdAt'>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const newItem: ProveedorItem = {
      ...provData,
      ownerId: uid,
      id: `prov-${Date.now()}`,
      createdAt: new Date().toISOString().split('T')[0],
    };
    setProveedores((prev) => {
      const updated = [newItem, ...prev.filter((item) => item.id !== newItem.id)];
      saveToLocalCache('proveedores', updated);
      return updated;
    });
    try {
      await setDoc(doc(db, 'proveedores', newItem.id), withOwner(newItem, uid), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `proveedores/${newItem.id}`);
      reportFirestoreWriteError('proveedores', err);
    }
  };

  const updateProveedor = async (id: string, updatedData: Partial<ProveedorItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    setProveedores((prev) => {
      const updated = prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item));
      saveToLocalCache('proveedores', updated);
      return updated;
    });
    try {
      await setDoc(doc(db, 'proveedores', id), cleanFirestoreData(updatedData), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `proveedores/${id}`);
      reportFirestoreWriteError('proveedores', err);
    }
  };

  const deleteProveedor = async (id: string) => {
    assertAdminRole('eliminar proveedores');
    assertNotInMaintenanceLock();
    setProveedores((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveToLocalCache('proveedores', updated);
      return updated;
    });
    try {
      await deleteDoc(doc(db, 'proveedores', id));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `proveedores/${id}`);
      reportFirestoreWriteError('proveedores', err);
    }
  };

  // Clientes Actions
  const addCliente = async (clienteData: Omit<ClienteItem, 'id' | 'createdAt'>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    const newItem: ClienteItem = {
      ...clienteData,
      ownerId: uid,
      id: `cli-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setClientes((prev) => {
      const updated = [newItem, ...prev.filter((c) => c.id !== newItem.id)];
      saveToLocalCache('clientes', updated);
      return updated;
    });
    try {
      await setDoc(doc(db, 'clientes', newItem.id), withOwner(newItem, uid), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `clientes/${newItem.id}`);
      reportFirestoreWriteError('clientes', err);
    }
    logActivity({
      usuario: currentUser?.nombre || 'Administrador',
      email: currentUser?.email,
      rol: currentUser?.role,
      accion: 'CREAR',
      modulo: 'Clientes',
      registroAfectado: newItem.nombre,
      detalles: `Registro de nuevo cliente: ${newItem.nombre} (${newItem.rucDni})`,
    });
  };

  const updateCliente = async (id: string, updatedData: Partial<ClienteItem>) => {
    assertNotInMaintenanceLock();
    const uid = requireOwnerUid();
    setClientes((prev) => {
      const updated = prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item));
      saveToLocalCache('clientes', updated);
      return updated;
    });
    try {
      await setDoc(doc(db, 'clientes', id), cleanFirestoreData(updatedData), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `clientes/${id}`);
      reportFirestoreWriteError('clientes', err);
    }
    logActivity({
      usuario: currentUser?.nombre || 'Administrador',
      email: currentUser?.email,
      rol: currentUser?.role,
      accion: 'EDITAR',
      modulo: 'Clientes',
      registroAfectado: updatedData.nombre || id,
      detalles: `Actualización de cliente ID: ${id}`,
    });
  };

  const deleteCliente = async (id: string) => {
    assertAdminRole('eliminar clientes');
    assertNotInMaintenanceLock();
    const itemToDelete = clientes.find((c) => c.id === id);
    setClientes((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveToLocalCache('clientes', updated);
      return updated;
    });
    try {
      await deleteDoc(doc(db, 'clientes', id));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `clientes/${id}`);
      reportFirestoreWriteError('clientes', err);
    }
    logActivity({
      usuario: currentUser?.nombre || 'Administrador',
      email: currentUser?.email,
      rol: currentUser?.role,
      accion: 'ELIMINAR',
      modulo: 'Clientes',
      registroAfectado: itemToDelete?.nombre || id,
      detalles: `Eliminación de cliente: ${itemToDelete?.nombre || id}`,
    });
  };

  // System Users & Config Actions (strictly Admin-only in client & Firestore Security Rules)
  const updateUserRole = async (uid: string, newRole: 'Administrador' | 'Vendedor') => {
    assertAdminRole('modificar roles de usuarios');
    const targetUser = systemUsers.find((u) => u.uid === uid);
    if (
      targetUser?.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL &&
      newRole !== 'Administrador'
    ) {
      throw new Error('No se puede degradar el rol de la cuenta Administrador Principal.');
    }
    setSystemUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, role: newRole } : u))
    );
    try {
      await setDoc(doc(db, 'users', uid), { role: newRole }, { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `users/${uid}`);
      reportFirestoreWriteError('users', err);
      throw err;
    }
    logActivity({
      usuario: currentUser?.nombre || 'Administrador',
      email: currentUser?.email,
      rol: currentUser?.role,
      accion: 'CONFIGURACION',
      modulo: 'Usuarios',
      registroAfectado: targetUser?.email || uid,
      detalles: `Cambio de rol de usuario a: ${newRole}`,
    });
  };

  const toggleUserStatus = async (uid: string, makeActive: boolean) => {
    assertAdminRole('activar o desactivar cuentas de usuarios');
    const targetUser = systemUsers.find((u) => u.uid === uid);
    if (
      targetUser?.email?.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL &&
      !makeActive
    ) {
      throw new Error('No se puede desactivar la cuenta Administrador Principal.');
    }
    setSystemUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, activo: makeActive } : u))
    );
    try {
      await setDoc(doc(db, 'users', uid), { activo: makeActive }, { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `users/${uid}`);
      reportFirestoreWriteError('users', err);
      throw err;
    }
    logActivity({
      usuario: currentUser?.nombre || 'Administrador',
      email: currentUser?.email,
      rol: currentUser?.role,
      accion: 'CONFIGURACION',
      modulo: 'Usuarios',
      registroAfectado: targetUser?.email || uid,
      detalles: `Usuario ${makeActive ? 'aprobado y activado' : 'suspendido/desactivado'}`,
    });
  };

  const createSystemUser = async (params: {
    nombre: string;
    username: string;
    email: string;
    password: string;
    role: 'Administrador' | 'Vendedor';
  }): Promise<{ success: boolean; error?: string; loginEmail?: string; username?: string }> => {
    try {
      assertAdminRole('crear cuentas de usuario');
      const cleanNombre = params.nombre.trim();
      const rawUsernameInput = params.username.trim().startsWith('@')
        ? params.username.trim().slice(1)
        : params.username.trim();
      const cleanUsername = normalizeUsername(rawUsernameInput);
      const rawEmail = (params.email || '').trim().toLowerCase();

      if (!cleanNombre) {
        return { success: false, error: 'Ingresa el nombre completo del trabajador.' };
      }
      if (!isValidUsername(cleanUsername)) {
        return {
          success: false,
          error:
            'El nombre de usuario debe tener entre 3 y 32 caracteres (solo letras minúsculas, números, punto, guion o guion bajo).',
        };
      }
      if (!rawEmail) {
        return {
          success: false,
          error:
            'El correo electrónico real es obligatorio para crear la cuenta y habilitar la recuperación de contraseña.',
        };
      }
      if (!isValidRealEmail(rawEmail)) {
        return {
          success: false,
          error:
            'Ingresa un correo electrónico real con formato válido (ej: vendedor@empresa.com). No se permiten correos internos.',
        };
      }
      if (params.password.length < 8) {
        return {
          success: false,
          error: 'La contraseña inicial debe tener al menos 8 caracteres.',
        };
      }

      // Prevent duplicate usernames
      const existingUsernameSnap = await getDoc(doc(db, 'auth_usernames', cleanUsername));
      if (existingUsernameSnap.exists()) {
        return {
          success: false,
          error: `El nombre de usuario "@${cleanUsername}" ya está registrado. Elige otro.`,
        };
      }

      const loginEmail = rawEmail;

      // Provision account directly in Firebase Auth via isolated secondary app (zero password in Firestore!)
      const { uid } = await provisionEmailPasswordAccount({
        email: loginEmail,
        password: params.password,
        displayName: cleanNombre,
        sendVerification: true,
      });

      const nowIso = new Date().toISOString();
      const newProfile: SystemUserItem = {
        uid,
        ownerId: uid,
        username: cleanUsername,
        nombre: cleanNombre,
        email: loginEmail,
        role: params.role,
        activo: true,
        createdBy: currentUser?.email || currentUser?.nombre || 'Administrador',
        createdAt: nowIso,
      };

      const usernameDoc: AuthUsernameDoc = {
        username: cleanUsername,
        loginEmail,
        uid,
        updatedAt: nowIso,
      };

      await Promise.all([
        setDoc(doc(db, 'users', uid), cleanFirestoreData(newProfile)),
        setDoc(doc(db, 'auth_usernames', cleanUsername), cleanFirestoreData(usernameDoc)),
      ]);

      setSystemUsers((prev) => [newProfile, ...prev.filter((u) => u.uid !== uid)]);

      logActivity({
        usuario: currentUser?.nombre || 'Administrador',
        email: currentUser?.email,
        uid: currentUser?.uid,
        rol: currentUser?.role,
        accion: 'CONFIGURACION',
        modulo: 'Usuarios',
        registroAfectado: cleanUsername,
        detalles: `Cuenta individual creada para ${cleanNombre} (@${cleanUsername} / ${loginEmail}) con rol ${params.role}.`,
      });

      return { success: true, loginEmail, username: cleanUsername };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/email-already-in-use') {
        return {
          success: false,
          error: 'Ese correo electrónico o usuario ya está registrado en Firebase Authentication.',
        };
      }
      if (code === 'auth/weak-password') {
        return {
          success: false,
          error: 'La contraseña es demasiado débil. Usa al menos 8 caracteres combinando letras y números.',
        };
      }
      if (code === 'auth/operation-not-allowed') {
        return {
          success: false,
          error:
            'El proveedor Correo electrónico/Contraseña aún no está habilitado en Firebase Console (Authentication → Sign-in method).',
        };
      }
      reportFirestoreErrorContext(err, OperationType.CREATE, 'users');
      return { success: false, error: err?.message || 'No se pudo crear la cuenta de usuario.' };
    }
  };

  const sendAdminPasswordReset = async (
    uid: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      assertAdminRole('enviar restablecimiento de contraseña');
      const target = systemUsers.find((u) => u.uid === uid);
      const targetEmail = (target?.email || '').trim().toLowerCase();
      if (!targetEmail || isInternalUsernameEmail(targetEmail)) {
        return {
          success: false,
          error:
            'Esta cuenta fue creada solo con nombre de usuario (sin correo personal). Asigna una cuenta con correo electrónico real para enviar enlaces de restablecimiento.',
        };
      }
      await sendPasswordResetEmail(auth, targetEmail);
      const nowIso = new Date().toISOString();
      await setDoc(
        doc(db, 'users', uid),
        { passwordResetRequestedAt: nowIso },
        { merge: true }
      ).catch(() => {});
      setSystemUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, passwordResetRequestedAt: nowIso } : u))
      );
      logActivity({
        usuario: currentUser?.nombre || 'Administrador',
        email: currentUser?.email,
        uid: currentUser?.uid,
        rol: currentUser?.role,
        accion: 'CONFIGURACION',
        modulo: 'Usuarios',
        registroAfectado: targetEmail,
        detalles: `Enlace de restablecimiento de contraseña enviado a ${targetEmail}.`,
      });
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'No se pudo enviar el correo de restablecimiento.',
      };
    }
  };

  const updateEmpresaConfig = async (newConfig: EmpresaConfig) => {
    assertAdminRole('modificar la configuración de la empresa');
    const uid = requireOwnerUid();
    const scopedConfig: EmpresaConfig = { ...newConfig, ownerId: uid };
    setEmpresaConfig(scopedConfig);
    safeLocalSet(`${STORAGE_KEY}_empresa_config`, JSON.stringify(scopedConfig));
    try {
      await setDoc(doc(db, 'configuracion', 'empresa'), withOwner(scopedConfig, uid), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.WRITE, 'configuracion/empresa');
      reportFirestoreWriteError('configuracion', err);
    }
    logActivity({
      usuario: currentUser?.nombre || 'Administrador',
      email: currentUser?.email,
      rol: currentUser?.role,
      accion: 'CONFIGURACION',
      modulo: 'Empresa',
      registroAfectado: newConfig.nombreEmpresa,
      detalles: 'Actualización de configuración de empresa',
    });
  };

  // Firebase Auth Integration (Exclusively Email/Password + Username; zero Google Sign-In)
  const loginWithEmailOrUsername = async (
    identifier: string,
    password: string
  ): Promise<{ success: boolean; pending?: boolean; error?: string }> => {
    try {
      if (!password) {
        return { success: false, error: 'Ingresa tu contraseña.' };
      }
      const { email: loginEmail } = await resolveIdentifierToLoginEmail(identifier);
      const result = await signInWithEmailAndPassword(auth, loginEmail, password);
      const { session, pending } = await resolveAndProvisionPasswordProfile(result.user);

      if (!session) {
        setCurrentUser(null);
        setPendingAuthUser(pending);
        return {
          success: false,
          pending: true,
          error:
            pending?.reason === 'UNVERIFIED_ADMIN_EMAIL'
              ? 'Debes verificar tu correo electrónico de Administrador antes de acceder. Revisa tu bandeja de entrada.'
              : pending?.reason === 'SUSPENDED'
                ? 'Tu cuenta ha sido bloqueada temporalmente por el Administrador.'
                : 'Tu cuenta está pendiente de aprobación por el Administrador.',
        };
      }

      setPendingAuthUser(null);
      setCurrentUser(session);
      safeLocalSet(`${STORAGE_KEY}_user`, JSON.stringify(session));
      safeLocalSet(`${STORAGE_KEY}_last_active`, Date.now().toString());
      lastActivityRef.current = Date.now();
      setSecondsRemaining(inactivityMinutes * 60);
      setSessionExpiredMessage(null);

      logActivity({
        usuario: session.nombre,
        email: session.email,
        uid: session.uid,
        rol: session.role,
        accion: 'LOGIN',
        modulo: 'Autenticación',
        registroAfectado: session.username || session.email || session.nombre,
        detalles: `Inicio de sesión individual con Email/Password (${session.role}).`,
      });

      return { success: true };
    } catch (error: any) {
      const code = String(error?.code || '');
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        return {
          success: false,
          error: 'Correo/usuario o contraseña incorrectos. Verifica tus credenciales.',
        };
      }
      if (code === 'auth/user-disabled') {
        return {
          success: false,
          error: 'Esta cuenta se encuentra deshabilitada en el servidor de autenticación.',
        };
      }
      if (code === 'auth/too-many-requests') {
        return {
          success: false,
          error: 'Demasiados intentos fallidos. Espera unos minutos o restablece tu contraseña.',
        };
      }
      if (code === 'auth/operation-not-allowed') {
        return {
          success: false,
          error:
            'El acceso con Correo electrónico y Contraseña debe habilitarse en Firebase Console (Authentication → Sign-in method → Email/Password).',
        };
      }
      return { success: false, error: error?.message || 'Error al iniciar sesión.' };
    }
  };

  const registerFirstAccessAccount = async (params: {
    email: string;
    password: string;
    nombre: string;
  }): Promise<{
    success: boolean;
    pending?: boolean;
    needsVerification?: boolean;
    error?: string;
    info?: string;
  }> => {
    try {
      const cleanEmail = params.email.trim().toLowerCase();
      const cleanNombre = params.nombre.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { success: false, error: 'Ingresa un correo electrónico válido.' };
      }
      if (!cleanNombre) {
        return { success: false, error: 'Ingresa tu nombre completo.' };
      }
      if (params.password.length < 8) {
        return { success: false, error: 'La contraseña debe tener al menos 8 caracteres.' };
      }

      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
      await updateProfile(cred.user, { displayName: cleanNombre }).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});

      const { session, pending } = await resolveAndProvisionPasswordProfile(cred.user);
      if (session) {
        setPendingAuthUser(null);
        setCurrentUser(session);
        return { success: true };
      }
      setCurrentUser(null);
      setPendingAuthUser(pending);

      if (cleanEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
        return {
          success: false,
          pending: true,
          needsVerification: true,
          info: `Cuenta del Administrador creada. Enviamos un enlace de verificación a ${cleanEmail}. Haz clic en el enlace y luego presiona "Ya verifiqué mi correo".`,
        };
      }
      return {
        success: false,
        pending: true,
        info: 'Cuenta registrada correctamente. Solicita al Administrador que apruebe y active tu acceso.',
      };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/email-already-in-use') {
        return {
          success: false,
          error: 'Este correo ya está registrado. Inicia sesión o usa "¿Olvidaste tu contraseña?".',
        };
      }
      if (code === 'auth/weak-password') {
        return {
          success: false,
          error: 'La contraseña es demasiado débil. Usa al menos 8 caracteres.',
        };
      }
      if (code === 'auth/operation-not-allowed') {
        return {
          success: false,
          error:
            'El proveedor Email/Password aún no está habilitado en Firebase Console (Authentication → Sign-in method).',
        };
      }
      return { success: false, error: err?.message || 'No se pudo crear la cuenta.' };
    }
  };

  const requestPasswordReset = async (
    identifier: string
  ): Promise<{ success: boolean; error?: string; info?: string }> => {
    try {
      const { email: loginEmail } = await resolveIdentifierToLoginEmail(identifier);
      if (isInternalUsernameEmail(loginEmail)) {
        return {
          success: false,
          error:
            'Esta cuenta no tiene un correo electrónico personal asociado. Solicita asistencia al Administrador.',
        };
      }
      await sendPasswordResetEmail(auth, loginEmail);
      return {
        success: true,
        info: `Si existe una cuenta asociada a ${loginEmail}, recibirás un correo con el enlace seguro para restablecer tu contraseña.`,
      };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/invalid-email') {
        return { success: false, error: 'Ingresa un correo electrónico o usuario válido.' };
      }
      return {
        success: false,
        error: err?.message || 'No se pudo enviar el correo de restablecimiento.',
      };
    }
  };

  const changeOwnPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      if (!auth.currentUser || !auth.currentUser.email) {
        return { success: false, error: 'Debes iniciar sesión para cambiar tu contraseña.' };
      }
      if (newPassword.length < 8) {
        return {
          success: false,
          error: 'La nueva contraseña debe tener al menos 8 caracteres.',
        };
      }
      const cred = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, newPassword);
      logActivity({
        usuario: currentUser?.nombre || auth.currentUser.email,
        email: currentUser?.email || auth.currentUser.email,
        uid: auth.currentUser.uid,
        rol: currentUser?.role,
        accion: 'CONFIGURACION',
        modulo: 'Seguridad',
        registroAfectado: currentUser?.username || auth.currentUser.email,
        detalles: 'El usuario actualizó su propia contraseña en Firebase Authentication.',
      });
      return { success: true };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        return { success: false, error: 'La contraseña actual es incorrecta.' };
      }
      if (code === 'auth/weak-password') {
        return { success: false, error: 'La nueva contraseña es demasiado débil.' };
      }
      return { success: false, error: err?.message || 'No se pudo actualizar la contraseña.' };
    }
  };

  // Marcas & Categorias Actions (ownerId + atomic SKU cascade batches)
  const addMarca = async (nombre: string) => {
    assertNotInMaintenanceLock();
    if (!nombre.trim()) return;
    const uid = requireOwnerUid();
    const cleanName = nombre.trim().toUpperCase();
    if (marcas.some((m) => m.nombre.trim().toUpperCase() === cleanName)) return;
    const newItem: MarcaItem = {
      id: `mar-${Date.now()}`,
      ownerId: uid,
      nombre: cleanName,
    };
    setMarcas((prev) => {
      const updated = [newItem, ...prev.filter((item) => item.id !== newItem.id)];
      saveToLocalCache('marcas', updated);
      return updated;
    });
    try {
      await setDoc(doc(db, 'marcas', newItem.id), withOwner(newItem, uid), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `marcas/${newItem.id}`);
      reportFirestoreWriteError('marcas', err);
    }
  };

  const updateMarca = async (id: string, nuevoNombre: string) => {
    assertNotInMaintenanceLock();
    if (!nuevoNombre.trim()) return;
    const uid = requireOwnerUid();
    const cleanName = nuevoNombre.trim().toUpperCase();
    const oldMarca = marcas.find((m) => m.id === id);
    const oldName = oldMarca?.nombre;

    setMarcas((prev) => {
      const updated = prev.map((m) => (m.id === id ? { ...m, nombre: cleanName } : m));
      saveToLocalCache('marcas', updated);
      return updated;
    });

    const affectedSkus =
      oldName && oldName.trim().toUpperCase() !== cleanName
        ? skus.filter((s) => s.marca.trim().toUpperCase() === oldName.trim().toUpperCase())
        : [];

    if (affectedSkus.length > 0) {
      setSkus((prev) => {
        const updated = prev.map((s) =>
          s.marca.trim().toUpperCase() === oldName!.trim().toUpperCase()
            ? { ...s, marca: cleanName }
            : s
        );
        saveToLocalCache('skus', updated);
        return updated;
      });
    }

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'marcas', id), cleanFirestoreData({ nombre: cleanName }), { merge: true });
      const nowIso = new Date().toISOString();
      affectedSkus.slice(0, 380).forEach((s) => {
        batch.set(
          doc(db, 'skus', s.id),
          { marca: cleanName, updatedAt: nowIso },
          { merge: true }
        );
      });
      await batch.commit();
      for (let i = 380; i < affectedSkus.length; i += 380) {
        const extraBatch = writeBatch(db);
        affectedSkus.slice(i, i + 380).forEach((s) => {
          extraBatch.set(
            doc(db, 'skus', s.id),
            { marca: cleanName, updatedAt: nowIso },
            { merge: true }
          );
        });
        await extraBatch.commit();
      }
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `marcas/${id}`);
      reportFirestoreWriteError('marcas', err);
    }
  };

  const deleteMarca = async (id: string) => {
    assertAdminRole('eliminar marcas');
    assertNotInMaintenanceLock();
    setMarcas((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveToLocalCache('marcas', updated);
      return updated;
    });
    try {
      await deleteDoc(doc(db, 'marcas', id));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `marcas/${id}`);
      reportFirestoreWriteError('marcas', err);
    }
  };

  const addCategoria = async (nombre: string) => {
    assertNotInMaintenanceLock();
    if (!nombre.trim()) return;
    const uid = requireOwnerUid();
    const cleanName = nombre.trim().toUpperCase();
    if (categorias.some((c) => c.nombre.trim().toUpperCase() === cleanName)) return;
    const newItem: CategoriaItem = {
      id: `cat-${Date.now()}`,
      ownerId: uid,
      nombre: cleanName,
    };
    setCategorias((prev) => {
      const updated = [newItem, ...prev.filter((item) => item.id !== newItem.id)];
      saveToLocalCache('categorias', updated);
      return updated;
    });
    try {
      await setDoc(doc(db, 'categorias', newItem.id), withOwner(newItem, uid), { merge: true });
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.CREATE, `categorias/${newItem.id}`);
      reportFirestoreWriteError('categorias', err);
    }
  };

  const updateCategoria = async (id: string, nuevoNombre: string) => {
    assertNotInMaintenanceLock();
    if (!nuevoNombre.trim()) return;
    const uid = requireOwnerUid();
    const cleanName = nuevoNombre.trim().toUpperCase();
    const oldCat = categorias.find((c) => c.id === id);
    const oldName = oldCat?.nombre;

    setCategorias((prev) => {
      const updated = prev.map((c) => (c.id === id ? { ...c, nombre: cleanName } : c));
      saveToLocalCache('categorias', updated);
      return updated;
    });

    const affectedSkus =
      oldName && oldName.trim().toUpperCase() !== cleanName
        ? skus.filter((s) => s.categoria.trim().toUpperCase() === oldName.trim().toUpperCase())
        : [];

    if (affectedSkus.length > 0) {
      setSkus((prev) => {
        const updated = prev.map((s) =>
          s.categoria.trim().toUpperCase() === oldName!.trim().toUpperCase()
            ? { ...s, categoria: cleanName }
            : s
        );
        saveToLocalCache('skus', updated);
        return updated;
      });
    }

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'categorias', id), cleanFirestoreData({ nombre: cleanName }), { merge: true });
      const nowIso = new Date().toISOString();
      affectedSkus.slice(0, 380).forEach((s) => {
        batch.set(
          doc(db, 'skus', s.id),
          { categoria: cleanName, updatedAt: nowIso },
          { merge: true }
        );
      });
      await batch.commit();
      for (let i = 380; i < affectedSkus.length; i += 380) {
        const extraBatch = writeBatch(db);
        affectedSkus.slice(i, i + 380).forEach((s) => {
          extraBatch.set(
            doc(db, 'skus', s.id),
            { categoria: cleanName, updatedAt: nowIso },
            { merge: true }
          );
        });
        await extraBatch.commit();
      }
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.UPDATE, `categorias/${id}`);
      reportFirestoreWriteError('categorias', err);
    }
  };

  const deleteCategoria = async (id: string) => {
    assertAdminRole('eliminar categorías');
    assertNotInMaintenanceLock();
    setCategorias((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      saveToLocalCache('categorias', updated);
      return updated;
    });
    try {
      await deleteDoc(doc(db, 'categorias', id));
    } catch (err) {
      reportFirestoreErrorContext(err, OperationType.DELETE, `categorias/${id}`);
      reportFirestoreWriteError('categorias', err);
    }
  };

  // Safe refresh & local cache reset (NEVER overwrites live Firestore collections with static seed JSON)
  const resetToDefaultData = async () => {
    setSearchTerm('');
    await refreshData();
  };

  const exportDataToCSV = (customSkus?: SKUItem[]) => {
    const listToExport = customSkus || skus;
    const headers = [
      'SKU',
      'Producto',
      'Categoría',
      'Marca',
      'Stock Disponible',
      'Stock Mínimo',
      'Estado Stock',
      'Precio Venta (S/)',
      'Precio Pase (S/)',
      'Valor Total Venta (S/)'
    ];

    const rows = listToExport.map((s) => {
      const stock = getCalculatedStock(s.sku);
      let estado = 'Normal';
      if (stock <= 0) estado = 'Agotado';
      else if (stock <= s.stockMinimo) estado = 'Stock Bajo';

      const valorTotal = stock * (s.precioVenta || 0);

      return [
        `"${(s.sku || '').replace(/"/g, '""')}"`,
        `"${(s.producto || '').replace(/"/g, '""')}"`,
        `"${(s.categoria || '').replace(/"/g, '""')}"`,
        `"${(s.marca || '').replace(/"/g, '""')}"`,
        stock,
        s.stockMinimo,
        `"${estado}"`,
        (s.precioVenta || 0).toFixed(2),
        (s.precioPase || 0).toFixed(2),
        valorTotal.toFixed(2)
      ];
    });

    const csvContent =
      '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `Inventario_General_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Quota-efficient sync check: flushes pending writes, verifies server with 1 lightweight read,
  // and only re-attaches listeners if they had previously disconnected/errored (never burns 7,000+ reads per click)
  const refreshData = async () => {
    setIsSyncing(true);
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      // 1. Ensure network is enabled and flush any pending local writes (0 read units)
      await enableNetwork(db).catch(() => {});
      await Promise.race([
        waitForPendingWrites(db),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]).catch(() => {});

      // 2. Verify live server reachability using a single 1-doc read before doing anything else
      const conn = await testFirestoreConnection();
      if (!conn.ok) {
        const quotaHit = isQuotaError({
          code: conn.errorCode,
          message: conn.errorMessage,
        });
        if (quotaHit) {
          quotaExceededRef.current = true;
        }
        const formatted = formatFirestoreSyncError({
          code: conn.errorCode,
          message: conn.errorMessage,
        });
        setSyncError(formatted);
        setSyncStatus(quotaHit ? 'quota_exceeded' : 'offline_cache');
        return;
      }

      quotaExceededRef.current = false;

      // 3. Only re-attach real-time listeners if any core stream was previously stuck in cache or error
      const coreEntries = ['skus', 'ingresos', 'salidas', 'ventasDirectas']
        .map((k) => collectionSyncMetaRef.current[k])
        .filter((e): e is { fromCache: boolean; hasPendingWrites: boolean; error: string | null } => Boolean(e));
      const needsReattach =
        coreEntries.length === 0 || coreEntries.some((e) => e.fromCache || e.error);

      if (needsReattach) {
        setListenerEpoch((n) => n + 1);
      }

      // 4. Refresh lightweight reference collections & server counts
      await loadReferenceCollections();
      if (activeUid) {
        await loadCollectionCounts(activeUid);
      }

      setHasPendingWrites(false);
      setIsFromCache(false);
      setSyncError(null);
      setSyncStatus('live');
      setLastSyncTime(new Date());
    } catch (err) {
      const quotaHit = isQuotaError(err);
      if (quotaHit) {
        quotaExceededRef.current = true;
        console.warn('Firestore daily read quota reached during sync check.');
      } else {
        console.warn('Sync check notice:', err);
      }
      const formatted = formatFirestoreSyncError(err);
      setSyncError(formatted);
      setSyncStatus(quotaHit ? 'quota_exceeded' : navigator.onLine ? 'error' : 'offline_cache');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <InventoryContext.Provider
      value={{
        skus,
        ingresos,
        salidas,
        devoluciones,
        ventasDirectas,
        ventasDirectasAbonos,
        proveedores,
        marcas,
        categorias,
        clientes,
        auditLogs,
        systemUsers,
        empresaConfig,

        collectionCounts,
        paginationState,
        loadMoreSkus,
        loadMoreIngresos,
        loadMoreSalidas,
        loadMoreDevoluciones,
        loadMoreVentasDirectas,
        loadMoreAuditLogs,
        loadAbonosForVenta,
        loadAvailableUnitsForSku,

        loadedModules,
        activateModule,
        dashboardBaseDoc,
        dashboardShards,
        dashboardStatsInitialized,
        maintenanceWriteLock,
        dashboardFinancialSummary,
        runAdminPepsSimulation,
        createAdminFullBackup,

        addCliente,
        updateCliente,
        deleteCliente,

        updateUserRole,
        toggleUserStatus,
        createSystemUser,
        sendAdminPasswordReset,
        updateEmpresaConfig,

        loginWithEmailOrUsername,
        registerFirstAccessAccount,
        requestPasswordReset,
        changeOwnPassword,
        resendVerificationEmail,
        recheckPendingApproval,

        isSyncing,
        syncStatus,
        syncError,
        hasPendingWrites,
        isFromCache,
        isOnline,
        lastSyncTime,
        refreshData,

        searchTerm,
        setSearchTerm,

        inventoryUnits,
        getAvailableUnits,
        validateIngresoRealTime,
        validateSalidaRealTime,

        getCalculatedStock,

        addSku,
        updateSku,
        updateSkuPrices,
        deleteSkuDefinitive,

        addIngreso,
        addBulkIngresos,
        updateIngreso,
        deleteIngreso,
        restablecerIngresoADisponible,
        reconciliarEstadosSalidas,

        addSalida,
        addBulkSalidas,
        updateSalida,
        deleteSalida,

        addDevolucion,
        updateDevolucion,
        updateDevolucionEstado,
        updateDevolucionCondicion,
        deleteDevolucion,
        ingresarDevolucionAStock,

        addVentaDirecta,
        addBulkVentasDirectas,
        updateVentaDirecta,
        deleteVentaDirecta,
        addAbonoVentaDirecta,

        addProveedor,
        updateProveedor,
        deleteProveedor,

        addMarca,
        updateMarca,
        deleteMarca,
        addCategoria,
        updateCategoria,
        deleteCategoria,

        resetToDefaultData,
        exportDataToCSV,

        authReady,
        currentUser,
        pendingAuthUser,
        loginUser,
        logoutUser,

        sessionExpiredMessage,
        clearSessionExpiredMessage,
        inactivityMinutes,
        setInactivityMinutes,
        secondsRemaining,
        resetInactivityTimer,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
};

export const useInventory = () => {
  const context = useContext(InventoryContext);
  if (!context) {
    throw new Error('useInventory must be used within an InventoryProvider');
  }
  return context;
};
