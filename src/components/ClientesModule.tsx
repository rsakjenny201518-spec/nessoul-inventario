import React, { useState, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { ClienteItem } from '../types';
import {
  Users,
  Search,
  Plus,
  Edit2,
  Trash2,
  Phone,
  Mail,
  MapPin,
  Building,
  UserCheck,
  X,
  Check,
} from 'lucide-react';

export const ClientesModule: React.FC = () => {
  const { clientes, addCliente, updateCliente, deleteCliente, currentUser } = useInventory();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCliente, setEditingCliente] = useState<ClienteItem | null>(null);

  // Form state
  const [nombre, setNombre] = useState('');
  const [rucDni, setRucDni] = useState('');
  const [celular, setCelular] = useState('');
  const [email, setEmail] = useState('');
  const [direccion, setDireccion] = useState('');

  const isAdmin = currentUser?.role === 'Administrador';

  const filteredClientes = useMemo(() => {
    const term = (searchTerm || '').toLowerCase().trim();
    if (!term) return clientes;
    return clientes.filter((c) => {
      const nom = (c.nombre || '').toLowerCase();
      const ruc = (c.rucDni || '').toLowerCase();
      const cel = (c.celular || '').toLowerCase();
      const em = (c.email || '').toLowerCase();
      const dir = (c.direccion || '').toLowerCase();
      return (
        nom.includes(term) ||
        ruc.includes(term) ||
        cel.includes(term) ||
        em.includes(term) ||
        dir.includes(term)
      );
    });
  }, [clientes, searchTerm]);

  const handleOpenAdd = () => {
    setEditingCliente(null);
    setNombre('');
    setRucDni('');
    setCelular('');
    setEmail('');
    setDireccion('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (c: ClienteItem) => {
    setEditingCliente(c);
    setNombre(c.nombre);
    setRucDni(c.rucDni);
    setCelular(c.celular || '');
    setEmail(c.email || '');
    setDireccion(c.direccion || '');
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return;

    if (editingCliente) {
      updateCliente(editingCliente.id, {
        nombre: nombre.trim(),
        rucDni: rucDni.trim(),
        celular: celular.trim(),
        email: email.trim(),
        direccion: direccion.trim(),
      });
    } else {
      addCliente({
        nombre: nombre.trim(),
        rucDni: rucDni.trim(),
        celular: celular.trim(),
        email: email.trim(),
        direccion: direccion.trim(),
      });
    }

    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400 shadow-md">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-white tracking-wide">
              Directorio de Clientes
            </h1>
            <p className="text-xs text-slate-400">
              Gestión centralizada de compradores, clientes con RUC o DNI y empresas
            </p>
          </div>
        </div>

        <button
          onClick={handleOpenAdd}
          className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-xl shadow-lg transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nuevo Cliente
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-4 shadow-xl flex items-center justify-between gap-4">
        <div className="relative w-full max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por Nombre, RUC, DNI, teléfono o email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-[#070b14] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-purple-500"
          />
        </div>
        <span className="text-xs text-slate-400 font-mono">
          Total: {filteredClientes.length} clientes
        </span>
      </div>

      {/* Grid of Clients */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredClientes.map((c) => (
          <div
            key={c.id}
            className="bg-[#0d1527] border border-slate-800/80 rounded-2xl p-5 shadow-lg flex flex-col justify-between hover:border-purple-500/30 transition group"
          >
            <div>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center font-bold text-sm">
                    {c.nombre.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-white group-hover:text-purple-300 transition">
                      {c.nombre}
                    </h3>
                    <p className="text-[11px] font-mono text-purple-400">
                      RUC/DNI: {c.rucDni || 'S/D'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition">
                  <button
                    onClick={() => handleOpenEdit(c)}
                    className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-cyan-400 rounded-lg transition"
                    title="Editar cliente"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => {
                        if (confirm(`¿Eliminar al cliente ${c.nombre}?`)) {
                          deleteCliente(c.id);
                        }
                      }}
                      className="p-1.5 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 rounded-lg transition"
                      title="Eliminar cliente"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2 mt-4 text-xs text-slate-300">
                {c.celular && (
                  <div className="flex items-center gap-2 text-slate-400">
                    <Phone className="w-3.5 h-3.5 text-slate-500" />
                    <span>{c.celular}</span>
                  </div>
                )}
                {c.email && (
                  <div className="flex items-center gap-2 text-slate-400">
                    <Mail className="w-3.5 h-3.5 text-slate-500" />
                    <span className="truncate">{c.email}</span>
                  </div>
                )}
                {c.direccion && (
                  <div className="flex items-center gap-2 text-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-slate-500" />
                    <span className="truncate">{c.direccion}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/80 text-[10px] text-slate-500 flex justify-between items-center">
              <span>Registrado: {c.createdAt || 'Reciente'}</span>
              <span className="font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                Activo
              </span>
            </div>
          </div>
        ))}

        {filteredClientes.length === 0 && (
          <div className="col-span-full bg-[#0d1527] border border-slate-800/80 rounded-2xl p-12 text-center text-slate-400">
            <Users className="w-10 h-10 mx-auto text-slate-600 mb-3" />
            <p className="font-bold text-sm text-slate-300">No hay clientes registrados</p>
            <p className="text-xs text-slate-500 mt-1">
              Agrega tu primer cliente con el botón "Nuevo Cliente" para vincularlo a ventas directas.
            </p>
          </div>
        )}
      </div>

      {/* Modal Add/Edit */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0d1527] border border-slate-700 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-purple-400" />
                {editingCliente ? 'Editar Cliente' : 'Registrar Nuevo Cliente'}
              </h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nombre / Razón Social *
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej: Distribuidora Lima SAC / Juan Pérez"
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    RUC / DNI
                  </label>
                  <input
                    type="text"
                    value={rucDni}
                    onChange={(e) => setRucDni(e.target.value)}
                    placeholder="Ej: 20601234567"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Celular / Teléfono
                  </label>
                  <input
                    type="text"
                    value={celular}
                    onChange={(e) => setCelular(e.target.value)}
                    placeholder="Ej: 999888777"
                    className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Correo Electrónico
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Ej: ventas@cliente.com"
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Dirección
                </label>
                <input
                  type="text"
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
                  placeholder="Ej: Av. Wilson 1234, Lima"
                  className="w-full px-3 py-2 bg-[#070b14] border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-xl shadow-lg transition cursor-pointer"
                >
                  {editingCliente ? 'Guardar Cambios' : 'Registrar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
