import React from 'react';
import { ChevronLeft, ChevronRight, ArrowUp, CloudDownload, Loader2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

interface PaginationProps {
  currentPage: number;
  totalItems: number;
  itemsPerPage?: number;
  onPageChange: (page: number) => void;
  onItemsPerPageChange?: (itemsPerPage: number) => void;
  labelEntries?: string;
  showScrollTop?: boolean;
  hasMoreFromServer?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  serverTotalCount?: number;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalItems,
  itemsPerPage = 10,
  onPageChange,
  onItemsPerPageChange,
  labelEntries = 'registros',
  showScrollTop = true,
  hasMoreFromServer = false,
  isLoadingMore = false,
  onLoadMore,
  serverTotalCount,
}) => {
  const { isDark } = useTheme();
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalItems);
  const showServerCount =
    typeof serverTotalCount === 'number' && serverTotalCount > totalItems;

  const handleItemsPerPageChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = Number(e.target.value);
    if (onItemsPerPageChange) {
      onItemsPerPageChange(val);
      onPageChange(1);
    }
  };

  const handleScrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getPageNumbers = (): (number | string)[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (currentPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages];
    }

    if (currentPage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }

    return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
  };

  const pages = getPageNumbers();

  return (
    <div className="flex flex-col md:flex-row items-center justify-between gap-4 py-3 px-1 text-xs">
      {/* Left side: Showing count + Mostrar items per page selector */}
      <div className={`flex flex-wrap items-center gap-4 ${isDark ? 'text-slate-300' : 'text-[#5B6B82]'}`}>
        <div className="tabular-nums">
          Mostrando{' '}
          <strong className={`font-bold ${isDark ? 'text-white' : 'text-[#1B2149]'}`}>{startItem}</strong> -{' '}
          <strong className={`font-bold ${isDark ? 'text-white' : 'text-[#1B2149]'}`}>{endItem}</strong> de{' '}
          <strong className={`font-bold ${isDark ? 'text-white' : 'text-[#1B2149]'}`}>
            {totalItems.toLocaleString()}
          </strong>{' '}
          {labelEntries}
          {showServerCount && (
            <span className="ml-1.5 opacity-80">
              (total nube: {serverTotalCount!.toLocaleString()})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className={isDark ? 'text-slate-400 font-medium' : 'text-[#73849A] font-medium'}>Mostrar:</span>
          <select
            value={itemsPerPage}
            onChange={handleItemsPerPageChange}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer outline-none transition border ${
              isDark
                ? 'bg-[#10192e] border-slate-700/80 text-white focus:border-[#20A6A1]'
                : 'bg-[#F4FBFC] border-[#D5E7EB] text-[#1B2149] focus:border-[#199B98]'
            }`}
          >
            <option value={5}>5 por pág.</option>
            <option value={10}>10 por pág.</option>
            <option value={15}>15 por pág.</option>
            <option value={20}>20 por pág.</option>
            <option value={50}>50 por pág.</option>
            <option value={100}>100 por pág.</option>
          </select>
        </div>

        {hasMoreFromServer && onLoadMore && (
          <button
            type="button"
            onClick={onLoadMore}
            disabled={isLoadingMore}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold text-xs border transition cursor-pointer disabled:opacity-50 ${
              isDark
                ? 'bg-[#10192e] border-[#20A6A1]/40 text-[#4FD1C5] hover:bg-[#199B98]/20'
                : 'bg-[#EAF7F9] border-[#199B98]/30 text-[#137C79] hover:bg-[#D8F1F4]'
            }`}
          >
            {isLoadingMore ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CloudDownload className="w-3.5 h-3.5" />
            )}
            <span>{isLoadingMore ? 'Cargando...' : 'Cargar más'}</span>
          </button>
        )}
      </div>

      {/* Right side: Pill Page Controls + Scroll to Top Button */}
      <div className="flex items-center gap-3">
        <div
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border ${
            isDark
              ? 'bg-[#10192e] border-slate-700/60 text-slate-300'
              : 'bg-white border-[#DCECF0] text-[#5B6B82] shadow-xs'
          }`}
        >
          {/* Previous Button */}
          <button
            type="button"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            title="Página Anterior"
            className={`p-1.5 rounded-full transition-colors ${
              currentPage === 1
                ? 'opacity-35 cursor-not-allowed'
                : isDark
                  ? 'text-slate-300 hover:text-white hover:bg-slate-800/60 cursor-pointer'
                  : 'text-[#5B6B82] hover:text-[#199B98] hover:bg-[#EAF7F9] cursor-pointer'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Page numbers */}
          {pages.map((p, idx) => {
            if (p === '...') {
              return (
                <span key={`ellipsis-${idx}`} className="px-1.5 opacity-55 font-semibold select-none">
                  ...
                </span>
              );
            }

            const pageNum = p as number;
            const isActive = pageNum === currentPage;

            return (
              <button
                key={`page-${pageNum}`}
                type="button"
                onClick={() => onPageChange(pageNum)}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-all duration-150 cursor-pointer tabular-nums ${
                  isActive
                    ? 'btn-brand-teal bg-[#199B98] text-white font-bold shadow-sm'
                    : isDark
                      ? 'text-slate-300 hover:text-white hover:bg-slate-800/60 font-medium'
                      : 'text-[#4B5D74] hover:text-[#199B98] hover:bg-[#EAF7F9] font-semibold'
                }`}
              >
                <span className={isActive ? 'keep-white' : ''}>{pageNum}</span>
              </button>
            );
          })}

          {/* Next Button */}
          <button
            type="button"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            title="Página Siguiente"
            className={`p-1.5 rounded-full transition-colors ${
              currentPage === totalPages
                ? 'opacity-35 cursor-not-allowed'
                : isDark
                  ? 'text-slate-300 hover:text-white hover:bg-slate-800/60 cursor-pointer'
                  : 'text-[#5B6B82] hover:text-[#199B98] hover:bg-[#EAF7F9] cursor-pointer'
            }`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Scroll To Top Button */}
        {showScrollTop && (
          <button
            type="button"
            onClick={handleScrollToTop}
            title="Volver Arriba"
            className="btn-brand-teal p-2.5 bg-[#20A6A1] hover:bg-[#168A86] active:scale-95 text-white rounded-full shadow-sm transition-all cursor-pointer flex items-center justify-center"
          >
            <ArrowUp className="w-4 h-4 stroke-[2.5] keep-white" />
          </button>
        )}
      </div>
    </div>
  );
};
