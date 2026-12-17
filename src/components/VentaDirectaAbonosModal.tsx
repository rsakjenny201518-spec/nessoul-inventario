import React, { useState, useEffect, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { MetodoPagoVentaDirecta, VentaDirectaItem } from '../types';
import {
  METODOS_PAGO_VENTA_DIRECTA,
  computeVentaPaymentSummary,
  downloadVentaAbonosExcel,
  formatFechaHoraAbono,
  formatMoney,
  getLocalDateTimeInputValue,
  getVentaCodigoDisplay,
  printVentaAbonosReceipt,
  roundCurrency,
} from '../utils/ventasDirectasPagos';
import {
  X,
  Wallet,
  PlusCircle,
  CheckCircle2,
  Clock,
  AlertCircle,
  Printer,
  Download,
  User,
  Phone,
  CreditCard,
  Calendar,
  ShieldCheck,
  Receipt,
  FileSpreadsheet,
} from 'lucide-react';

interface VentaDirectaAbonosModalProps {
  ventaId: string | null;
  onClose: () => void;
}

export const VentaDirectaAbonosModal: React.FC<VentaDirectaAbonosModalProps> = ({
  ventaId,
  onClose,
}) => {
  const {
    ventasDirectas,
    ventasDirectasAbonos,
    addAbonoVentaDirecta,
    loadAbonosForVenta,
    currentUser,
  } = useInventory();

  const venta: VentaDirectaItem | undefined = useMemo(
    () => (ventaId ? ventasDirectas.find((v) => v.id === ventaId) : undefined),
    [ventaId, ventasDirectas]
  );

  const abonosDeVenta = useMemo(
    () => (ventaId ? ventasDirectasAbonos.filter((a) => a.ventaId === ventaId) : []),
    [ventaId, ventasDirectasAbonos]
  );

  const summary = useMemo(
    () => (venta ? computeVentaPaymentSummary(venta, abonosDeVenta) : null),
    [venta, abonosDeVenta]
  );

  // New Abono form state
  const [fechaHora, setFechaHora] = useState<string>(() => getLocalDateTimeInputValue());
  const [monto, setMonto] = useState<string>('');
  const [metodoPago, setMetodoPago] = useState<MetodoPagoVentaDirecta>('YAPE');
  const [nroOperacion, setNroOperacion] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isLoadingAbonos, setIsLoadingAbonos] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!ventaId) return;
    setFechaHora(getLocalDateTimeInputValue());
    setMonto('');
    setMetodoPago(venta?.metodoPago || 'YAPE');
    setNroOperacion('');
    setObservaciones('');
    setErrorMsg(null);
    setSuccessMsg(null);

    let active = true;
    setIsLoadingAbonos(true);
    loadAbonosForVenta(ventaId)
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingAbonos(false);
      });
    return () => {
      active = false;
    };
  }, [ventaId, loadAbonosForVenta]);

  if (!ventaId || !venta || !summary) return null;

  const codigo = getVentaCodigoDisplay(venta);
  const productoTitulo = venta.producto
    ? `${venta.producto} — ${venta.modelo}`
    : venta.modelo;

  const montoNumerico = roundCurrency(parseFloat(monto) || 0);
  const saldoPreview = Math.max(0, roundCurrency(summary.saldoPendiente - montoNumerico));
  const excedeSaldo = montoNumerico > summary.saldoPendiente + 0.009;

  const handleRegisterAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!Number.isFinite(montoNumerico) || montoNumerico <= 0) {
      setErrorMsg('Ingresa un monto de abono válido mayor a S/ 0.00.');
      return;
    }

    if (excedeSaldo) {
      setErrorMsg(
        `El monto ingresado (${formatMoney(montoNumerico)}) supera el saldo pendiente (${formatMoney(
          summary.saldoPendiente
        )}).`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const isoDate = fechaHora ? new Date(fechaHora).toISOString() : new Date().toISOString();
      const result = await addAbonoVentaDirecta({
        ventaId: venta.id,
        monto: montoNumerico,
        metodoPago,
        fechaHora: Number.isNaN(Date.parse(isoDate)) ? new Date().toISOString() : isoDate,
        nroOperacion: nroOperacion.trim(),
        observaciones: observaciones.trim(),
      });

      if (!result.success) {
        setErrorMsg(result.error || 'No se pudo registrar el abono.');
      } else {
        setMonto('');
        setNroOperacion('');
        setObservaciones('');
        setFechaHora(getLocalDateTimeInputValue());
        setSuccessMsg(
          result.newStatus === 'CANCELADO'
            ? `Abono de ${formatMoney(montoNumerico)} registrado. La venta cambió automáticamente a CANCELADO.`
            : `Abono de ${formatMoney(montoNumerico)} registrado correctamente. Historial y saldo actualizados.`
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const statusBadgeClass =
    summary.estadoCalculado === 'CANCELADO'
      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
      : summary.estadoCalculado === 'PAGO PARCIAL'
      ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
      : 'bg-rose-500/15 text-rose-400 border border-rose-500/30';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#0d1527] border border-[#1d293d] rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#11192e] border-b border-[#1d293d] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-sky-500/10 text-sky-400 rounded-xl border border-sky-500/20 shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="text-base font-bold text-white">
                  Historial de Abonos y Control de Pagos
                </h2>
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/30">
                  {codigo}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${statusBadgeClass}`}>
                  {summary.estadoCalculado}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {productoTitulo} {summary.cantidad > 1 ? `(${summary.cantidad} uds.)` : ''} • {venta.ventaEmpresa}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center">
            <button
              type="button"
              onClick={() => printVentaAbonosReceipt(venta, summary)}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="Imprimir comprobante y estado de cuenta"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={() => downloadVentaAbonosExcel(venta, summary)}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="Descargar reporte de abonos en Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Descargar Reporte
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
              title="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Client & Sale Info Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#0b1324] border border-[#1b2842] rounded-2xl p-4 text-xs">
            <div className="flex items-start gap-2.5">
              <User className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-slate-400">Cliente</p>
                <p className="font-bold text-white truncate">{venta.cliente}</p>
                <p className="text-[11px] font-mono text-slate-400">
                  DNI/RUC: {venta.rucDni || '-'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Phone className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-slate-400">Contacto / Vendedor</p>
                <p className="font-bold text-white">{venta.celularCliente || 'Sin celular'}</p>
                <p className="text-[11px] text-slate-400 truncate">
                  Vend: {venta.vendedor || '-'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Receipt className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-slate-400">Venta y Documento</p>
                <p className="font-bold text-white">
                  {venta.documento} {venta.nroDocumento ? `• ${venta.nroDocumento}` : ''}
                </p>
                <p className="text-[11px] text-slate-400">
                  Fecha: {venta.fechaPedido} • Cant: {summary.cantidad}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Calendar className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-slate-400">Último Abono</p>
                <p className="font-bold text-white">
                  {formatFechaHoraAbono(summary.fechaUltimoAbono)}
                </p>
                <p className="text-[11px] text-slate-400">
                  {summary.abonosOrdenados.length} movimiento(s) registrado(s)
                </p>
              </div>
            </div>
          </div>

          {/* Consolidated Block Detail (if sale groups multiple models/series) */}
          {Array.isArray(venta.itemsDetalle) && venta.itemsDetalle.length > 1 && (
            <div className="bg-[#0b1324] border border-emerald-500/25 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                  Equipos incluidos en este Bloque ({summary.cantidad} uds.)
                </p>
                <span className="text-[11px] text-slate-400 font-mono">
                  {venta.itemsDetalle.length} serie(s) / línea(s)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
                {venta.itemsDetalle.map((det, idx) => (
                  <div
                    key={`mod-det-${idx}`}
                    className="px-3 py-2 rounded-xl bg-[#0d1527] border border-[#1d293d] flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">
                        {idx + 1}. {det.modelo || det.producto}
                        {det.cantidad > 1 ? ` (x${det.cantidad})` : ''}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 truncate">
                        {det.serie ? `S: ${det.serie}` : ''}
                        {det.imei1 ? `${det.serie ? ' • ' : ''}IMEI: ${det.imei1}` : ''}
                        {!det.serie && !det.imei1 ? det.categoria || '-' : ''}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-emerald-400 shrink-0">
                      {formatMoney(det.subtotal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Debt & Payment Progress Cards */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-3.5">
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  Total de Venta
                </p>
                <p className="text-xl font-extrabold text-white mt-1 font-mono">
                  {formatMoney(summary.totalVenta)}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {summary.cantidad} x {formatMoney(summary.precioUnitario)}
                </p>
              </div>

              <div className="bg-[#0b1324] border border-emerald-500/30 rounded-2xl p-3.5">
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  Total Abonado
                </p>
                <p className="text-xl font-extrabold text-emerald-400 mt-1 font-mono">
                  {formatMoney(summary.totalAbonado)}
                </p>
                <p className="text-[10px] text-emerald-400/80 mt-0.5">
                  Dinero recibido acumulado
                </p>
              </div>

              <div
                className={`bg-[#0b1324] border rounded-2xl p-3.5 ${
                  summary.saldoPendiente > 0
                    ? 'border-rose-500/40'
                    : 'border-emerald-500/30'
                }`}
              >
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  Saldo Pendiente
                </p>
                <p
                  className={`text-xl font-extrabold mt-1 font-mono ${
                    summary.saldoPendiente > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {formatMoney(summary.saldoPendiente)}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {summary.saldoPendiente > 0 ? 'Por cobrar al cliente' : 'Deuda saldada'}
                </p>
              </div>

              <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl p-3.5">
                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  Porcentaje Pagado
                </p>
                <p className="text-xl font-extrabold text-sky-400 mt-1 font-mono">
                  {summary.porcentajePagado.toFixed(1)}%
                </p>
                <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden mt-1.5">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      summary.estadoCalculado === 'CANCELADO'
                        ? 'bg-emerald-500'
                        : summary.estadoCalculado === 'PAGO PARCIAL'
                        ? 'bg-amber-400'
                        : 'bg-rose-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, summary.porcentajePagado))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Feedback messages */}
          {errorMsg && (
            <div className="p-3 bg-rose-500/15 border border-rose-500/30 rounded-xl flex items-center gap-2 text-xs text-rose-400 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-xs text-emerald-400 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Register New Abono Form OR Paid Banner */}
          {summary.saldoPendiente > 0.009 ? (
            <form
              onSubmit={handleRegisterAbono}
              className="bg-[#0b1324] border border-sky-500/30 rounded-2xl p-4 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1d293d] pb-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                  <PlusCircle className="w-4 h-4" />
                  Registrar Nuevo Abono (Movimiento #{summary.abonosOrdenados.length + 1})
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMonto(summary.saldoPendiente.toFixed(2))}
                    className="px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-lg text-[11px] font-bold transition cursor-pointer"
                  >
                    Saldar todo ({formatMoney(summary.saldoPendiente)})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Fecha y Hora *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={fechaHora}
                    onChange={(e) => setFechaHora(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#0d1527] border border-slate-700 rounded-xl text-xs font-medium text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Monto Abonado (S/) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={summary.saldoPendiente}
                    required
                    placeholder="Ej. 300.00"
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700 rounded-xl text-xs font-extrabold font-mono text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Método de Pago *
                  </label>
                  <select
                    required
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value as MetodoPagoVentaDirecta)}
                    className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700 rounded-xl text-xs font-bold text-white outline-none focus:border-sky-500 cursor-pointer"
                  >
                    {METODOS_PAGO_VENTA_DIRECTA.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    N° Operación / Comprobante
                  </label>
                  <input
                    type="text"
                    placeholder="Opcional (Ej. OP-94812)"
                    value={nroOperacion}
                    onChange={(e) => setNroOperacion(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700 rounded-xl text-xs font-mono text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Observaciones
                  </label>
                  <input
                    type="text"
                    placeholder="Nota del pago (opcional)"
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0d1527] border border-slate-700 rounded-xl text-xs text-white outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#1d293d]/80">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-slate-400">
                    Registrado por:{' '}
                    <strong className="text-white">
                      {currentUser?.nombre || currentUser?.username || 'Sistema'}
                    </strong>
                  </span>
                  {montoNumerico > 0 && !excedeSaldo && (
                    <span className="px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-400 font-semibold">
                      Saldo tras abono:{' '}
                      <strong className="font-mono">{formatMoney(saldoPreview)}</strong>
                      {saldoPreview <= 0.009 ? ' → Pasará a CANCELADO' : ''}
                    </span>
                  )}
                  {excedeSaldo && (
                    <span className="text-rose-400 font-bold">
                      El monto excede el saldo pendiente ({formatMoney(summary.saldoPendiente)})
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || montoNumerico <= 0 || excedeSaldo}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <CreditCard className="w-4 h-4" />
                  {isSubmitting ? 'Guardando Abono...' : 'Registrar Abono'}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                <div>
                  <p className="text-xs font-extrabold text-emerald-400 uppercase tracking-wide">
                    Venta Cancelada al 100%
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    El cliente completó el pago total de {formatMoney(summary.totalVenta)}. El saldo pendiente es S/ 0.00.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => printVentaAbonosReceipt(venta, summary)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Comprobante
              </button>
            </div>
          )}

          {/* HISTORIAL DE ABONOS Table */}
          <div className="bg-[#0b1324] border border-[#1b2842] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-[#11192e] border-b border-[#1d293d] flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-white uppercase tracking-wider flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-400" />
                HISTORIAL DE ABONOS ({summary.movimientosConSaldo.length})
                {isLoadingAbonos && (
                  <span className="text-[10px] font-medium normal-case text-sky-400 animate-pulse">
                    Sincronizando...
                  </span>
                )}
              </h3>
              <span className="text-[11px] text-slate-400">
                Orden cronológico • Movimientos inmutables
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-200">
                <thead className="bg-[#0d1527] text-[10px] uppercase font-bold text-slate-400 border-b border-[#1d293d]">
                  <tr>
                    <th className="px-3 py-2.5 text-center">#</th>
                    <th className="px-3 py-2.5">Movimiento</th>
                    <th className="px-3 py-2.5">Fecha y Hora</th>
                    <th className="px-3 py-2.5">Método</th>
                    <th className="px-3 py-2.5">N° Operación</th>
                    <th className="px-3 py-2.5 text-right">Monto Abonado</th>
                    <th className="px-3 py-2.5 text-right">Acumulado</th>
                    <th className="px-3 py-2.5 text-right">Saldo Restante</th>
                    <th className="px-3 py-2.5">Usuario</th>
                    <th className="px-3 py-2.5">Observaciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d293d]">
                  {summary.movimientosConSaldo.length > 0 ? (
                    summary.movimientosConSaldo.map((m) => (
                      <tr key={m.abono.id} className="hover:bg-[#11192e]/60 transition-colors">
                        <td className="px-3 py-2.5 text-center font-mono font-bold text-slate-400">
                          {m.numeroMovimiento}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                              m.abono.tipoMovimiento === 'ADELANTO_INICIAL'
                                ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                                : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            }`}
                          >
                            {m.etiquetaMovimiento}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-300 font-medium">
                          {formatFechaHoraAbono(m.abono.fechaHora)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-bold text-slate-200">
                          {m.abono.metodoPago}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-sky-400">
                          {m.abono.nroOperacion || '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono font-extrabold text-emerald-400">
                          + {formatMoney(m.abono.monto)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono font-semibold text-white">
                          {formatMoney(m.acumulado)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right whitespace-nowrap font-mono font-bold ${
                            m.saldoRestante > 0 ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {formatMoney(m.saldoRestante)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-300 font-semibold">
                          {m.abono.usuario || '-'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-400 max-w-[200px] truncate" title={m.abono.observaciones || ''}>
                          {m.abono.observaciones || '-'}
                        </td>
                      </tr>
                    ))
                  ) : summary.esHistoricoCanceladoSinDetalle ? (
                    <tr>
                      <td className="px-3 py-3 text-center font-mono text-slate-400">1</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          Pago histórico completo
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-300">
                        {venta.fechaPedido}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-300">
                        {venta.metodoPago || '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-mono text-slate-400">
                        {venta.nroDocumento || '-'}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono font-extrabold text-emerald-400">
                        {formatMoney(summary.totalAbonado)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono font-semibold text-white">
                        {formatMoney(summary.totalAbonado)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono font-bold text-emerald-400">
                        S/ 0.00
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-300">
                        {venta.vendedor || '-'}
                      </td>
                      <td className="px-3 py-3 text-slate-400">
                        Registro histórico cancelado anteriormente
                      </td>
                    </tr>
                  ) : (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-400 text-xs">
                        Esta venta todavía no tiene abonos registrados. Usa el formulario superior para registrar el primer pago.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="bg-[#11192e] border-t border-[#1d293d] font-bold text-xs">
                  <tr>
                    <td colSpan={5} className="px-3 py-2.5 text-right uppercase text-[11px] text-slate-400">
                      Resumen Total de Pagos:
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-extrabold text-emerald-400 whitespace-nowrap">
                      {formatMoney(summary.totalAbonado)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-[11px] text-slate-400 whitespace-nowrap">
                      Saldo:
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-extrabold whitespace-nowrap ${
                        summary.saldoPendiente > 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {formatMoney(summary.saldoPendiente)}
                    </td>
                    <td colSpan={2} className="px-3 py-2.5 text-right text-[11px] text-slate-400">
                      {summary.porcentajePagado.toFixed(1)}% pagado
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Security / Integrity Note */}
          <div className="bg-[#09101f] border border-[#1b2842] rounded-xl p-3 flex items-center gap-2.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Cada abono se registra como un movimiento independiente en la base de datos compartida de NESSOUL, conservando intactos todos los pagos anteriores y el usuario que registró cada operación.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
