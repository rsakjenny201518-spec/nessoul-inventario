import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { OperationType, reportFirestoreErrorContext } from '../lib/firestoreError';
import { AuditLogItem, TipoAccionAuditoria } from '../types';

export interface LogActivityParams {
  usuario: string;
  email?: string;
  uid?: string;
  rol?: string;
  accion: TipoAccionAuditoria;
  modulo: string;
  registroAfectado: string;
  detalles: string;
  datosAnteriores?: any;
  datosNuevos?: any;
}

const clampStr = (value: string | undefined | null, maxLen: number): string => {
  if (!value) return '';
  const str = String(value);
  return str.length > maxLen ? str.slice(0, maxLen) : str;
};

export async function logActivity(params: LogActivityParams): Promise<void> {
  const currentUid =
    auth.currentUser?.uid ||
    params.uid ||
    (params.usuario
      ? `local_${params.usuario.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
      : '');
  if (!currentUid) {
    return;
  }

  const timestamp = new Date().toISOString();
  const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const fechaHora = new Date().toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    dateStyle: 'short',
    timeStyle: 'medium',
  });

  const auditEntry: AuditLogItem = {
    id,
    ownerId: currentUid,
    timestamp: clampStr(timestamp, 64),
    fechaHora: clampStr(fechaHora, 64),
    usuario: clampStr(params.usuario || auth.currentUser?.displayName || 'Usuario', 120),
    email: clampStr(params.email || auth.currentUser?.email || '', 160),
    uid: clampStr(currentUid, 128),
    rol: clampStr(params.rol || 'Vendedor', 40),
    accion: params.accion,
    modulo: clampStr(params.modulo, 80),
    registroAfectado: clampStr(params.registroAfectado, 240),
    detalles: clampStr(params.detalles, 1000),
  };

  try {
    await setDoc(doc(db, 'audit_logs', id), auditEntry);
  } catch (error) {
    reportFirestoreErrorContext(error, OperationType.CREATE, `audit_logs/${id}`);
  }
}
