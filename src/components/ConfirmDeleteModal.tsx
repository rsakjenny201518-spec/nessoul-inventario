import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  isOpen,
  title,
  message,
  onConfirm,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
      <div className="bg-[#0d1527] rounded-2xl shadow-2xl border border-[#1d293d] w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-slate-200">
        <div className="bg-rose-600 text-white p-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5" />
            <h3 className="font-bold text-base">{title}</h3>
          </div>
          <button
            id="close-delete-modal-btn"
            onClick={onClose}
            className="text-rose-200 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs text-slate-300 leading-relaxed font-medium">{message}</p>
          <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 text-[11px] text-rose-300 font-semibold">
            ⚠️ Advertencia: Esta eliminación es definitiva e irreversible. El producto o registro no podrá ser restaurado.
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              id="cancel-delete-confirm-btn"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              id="submit-delete-confirm-btn"
              onClick={() => {
                onConfirm();
                onClose();
              }}
              className="px-5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition cursor-pointer shadow-md"
            >
              Eliminar Definitivamente
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
