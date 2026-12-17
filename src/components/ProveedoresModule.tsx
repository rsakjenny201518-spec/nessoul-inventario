import React, { useState, useEffect, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { ProveedorItem } from '../types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { Pagination } from './Pagination';
import { Users, Plus, Edit, Trash2, Search, Building2, Phone, MapPin, CreditCard } from 'lucide-react';

export const ProveedoresModule: React.FC = () => {
  const { proveedores, addProveedor, updateProveedor, deleteProveedor } = useInventory();

  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, itemsPerPage]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProveedorItem | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form state
  const [empresa, setEmpresa] = useState('');
  const [rucDni, setRucDni] = useState('');
  const [celular, setCelular] = useState('');
  const [direccion, setDireccion] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setEmpresa('');
    setRucDni('');
    setCelular('');
    setDireccion('');
    setIsFormOpen(false);
  };

  const handleEditClick = (item: ProveedorItem) => {
    setEditingId(item.id);
    setEmpresa(item.empresa);
    setRucDni(item.rucDni);
    setCelular(item.celular);
    setDireccion(item.direccion);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!empresa || !rucDni) return;

    const payload = {
      empresa,
      rucDni,
      celular,
      direccion,
    };

    if (editingId) {
      updateProveedor(editingId, payload);
    } else {
      addProveedor(payload);
    }

    resetForm();
  };

  const filteredProveedores = useMemo(() => {
    const q = (searchQuery || '').toLowerCase().trim();
    if (!q) return proveedores;
    return proveedores.filter((item) => {
      const emp = (item.empresa || '').toLowerCase();
      const ruc = (item.rucDni || '').toLowerCase();
      const cel = (item.celular || '').toLowerCase();
      const dir = (item.direccion || '').toLowerCase();
      return (
        emp.includes(q) ||
        ruc.includes(q) ||
        cel.includes(q) ||
        dir.includes(q)
      );
    });
  }, [proveedores, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#0d1527] p-5 rounded-2xl border border-[#1d293d] shadow-md flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-purple-500/10 text-purple-400 rounded-xl border border-purple-500/20">
              <Users className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">Módulo de Proveedores</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Directorio de empresas proveedoras de mercadería y componentes.
          </p>
        </div>

        <button
          id="toggle-proveedor-form-btn"
          onClick={() => {
            if (isFormOpen) {
              resetForm();
            } else {
              setIsFormOpen(true);
            }
          }}
          className="px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {isFormOpen ? 'Cerrar Formulario' : 'Registrar Nuevo Proveedor'}
        </button>
      </div>

      {/* Form Collapsible */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#0d1527] p-6 rounded-2xl border border-[#1d293d] shadow-md space-y-4 animate-in fade-in zoom-in-95 duration-150 text-slate-200"
        >
          <div className="flex items-center justify-between border-b border-[#1d293d] pb-3">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <Building2 className="w-4 h-4 text-purple-400" />
              {editingId ? 'Editar Empresa Proveedora' : 'Formulario de Registro de Proveedor'}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* EMPRESA */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">EMPRESA</label>
              <input
                id="prov-empresa-input"
                type="text"
                required
                placeholder="Razón Social / Nombre Comercial"
                value={empresa}
                onChange={(e) => setEmpresa(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-semibold text-white placeholder-slate-500 focus:ring-2 focus:ring-purple-500 outline-none"
              />
            </div>

            {/* RUC / DNI */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">RUC / DNI</label>
              <input
                id="prov-ruc-dni-input"
                type="text"
                required
                placeholder="Ej. 20601234567"
                value={rucDni}
                onChange={(e) => setRucDni(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-mono font-bold text-white placeholder-slate-500 focus:ring-2 focus:ring-purple-500 outline-none"
              />
            </div>

            {/* CELULAR */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">CELULAR</label>
              <input
                id="prov-celular-input"
                type="text"
                required
                placeholder="Ej. 987654321"
                value={celular}
                onChange={(e) => setCelular(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-purple-500 outline-none"
              />
            </div>

            {/* DIRECCION */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">DIRECCIÓN</label>
              <input
                id="prov-direccion-input"
                type="text"
                required
                placeholder="Av / Calle / Av Fiscal"
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                className="w-full px-3 py-2 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-purple-500 outline-none"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              id="cancel-prov-form-btn"
              onClick={resetForm}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs rounded-xl transition cursor-pointer border border-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              id="submit-prov-form-btn"
              className="px-6 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
            >
              {editingId ? 'Guardar Cambios' : 'Registrar Proveedor'}
            </button>
          </div>
        </form>
      )}

      {/* Proveedores Table */}
      <div className="bg-[#0d1527] rounded-2xl border border-[#1d293d] shadow-md overflow-hidden">
        <div className="p-4 border-b border-[#1d293d] bg-[#11192e] flex flex-col sm:flex-row gap-3 items-center justify-between">
          <p className="text-xs font-bold text-slate-300">Proveedores Registrados</p>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="search-proveedores-input"
              type="text"
              placeholder="Buscar por empresa, RUC, celular..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#0b1324] border border-slate-700/80 rounded-xl text-xs font-medium text-white placeholder-slate-500 focus:ring-2 focus:ring-purple-500 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="bg-[#11192e] uppercase text-[11px] font-bold text-slate-300 tracking-wider border-b border-[#1d293d]">
              <tr>
                <th className="px-4 py-3.5 font-bold">Empresa</th>
                <th className="px-4 py-3.5 font-bold">RUC / DNI</th>
                <th className="px-4 py-3.5 font-bold">Celular</th>
                <th className="px-4 py-3.5 font-bold">Dirección</th>
                <th className="px-4 py-3.5 font-bold text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d293d]">
              {filteredProveedores.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400 text-xs">
                    No hay proveedores registrados.
                  </td>
                </tr>
              ) : (
                filteredProveedores
                  .slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
                  .map((item) => (
                  <tr key={item.id} className="hover:bg-[#11192e]/60 transition-colors">
                    <td className="px-4 py-3.5 font-bold text-white flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-purple-400 shrink-0" />
                      {item.empresa}
                    </td>
                    <td className="px-4 py-3.5 font-mono font-bold text-slate-300">
                      {item.rucDni}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-300">
                      <span className="flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-slate-400" /> {item.celular}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-400 max-w-xs truncate">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" /> {item.direccion}
                      </span>
                    </td>

                    {/* Acciones */}
                    <td className="px-4 py-3.5 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          id={`edit-prov-btn-${item.id}`}
                          onClick={() => handleEditClick(item)}
                          className="p-1.5 text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Editar Proveedor"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          id={`delete-prov-btn-${item.id}`}
                          onClick={() => setDeleteTarget(item)}
                          className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar Proveedor"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredProveedores.length > 0 && (
          <div className="px-4 pb-2 border-t border-[#1d293d] bg-[#11192e]/40">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredProveedores.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              labelEntries="registros"
            />
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        isOpen={!!deleteTarget}
        title="Eliminar Proveedor"
        message={`¿Desea eliminar la empresa proveedora "${deleteTarget?.empresa}" (RUC/DNI: ${deleteTarget?.rucDni})?`}
        onConfirm={() => {
          if (deleteTarget) {
            deleteProveedor(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
};
