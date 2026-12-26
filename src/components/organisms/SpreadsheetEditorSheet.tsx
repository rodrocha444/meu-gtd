import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import { NoteFolderBadge } from '../atoms/NoteFolderBadge';
import { SpreadsheetToolbar } from '../molecules/SpreadsheetToolbar';
import { SpreadsheetFormulaBar } from '../molecules/SpreadsheetFormulaBar';
import { SpreadsheetSheetTabs } from '../molecules/SpreadsheetSheetTabs';
import {
  SpreadsheetCellMenu,
  type CellMenuPosition,
} from '../molecules/SpreadsheetCellMenu';
import {
  colIndexToLetter,
  computeRangeStats,
  coordToRef,
  createBlankSheet,
  createTemplateSheet,
  csvToSheet,
  DEFAULT_COL_WIDTH,
  deleteColAt,
  deleteRowAt,
  evaluateSheet,
  insertColAt,
  insertRowAt,
  isCoordInRange,
  MAX_COL_WIDTH,
  MIN_COL_WIDTH,
  normalizeRange,
  parseWorkbook,
  serializeWorkbook,
  sheetToCsv,
  sortSheetByColumn,
} from '../../utils/spreadsheet';
import type { UINote, UINoteFolder } from '../../types/note';
import type {
  CellAlign,
  CellCoord,
  CellFormatType,
  CellRange,
  SpreadsheetCell,
  SpreadsheetCellStyle,
  SpreadsheetSheet,
  SpreadsheetTemplateId,
  SpreadsheetWorkbook,
} from '../../types/spreadsheet';

interface SpreadsheetEditorSheetProps {
  note: UINote | null;
  isOpen: boolean;
  folders: UINoteFolder[];
  onClose: () => void;
  onUpdateNote: (
    noteId: string,
    updates: Partial<Pick<UINote, 'title' | 'content' | 'folderId' | 'isPinned'>>
  ) => void;
  onDeleteNote: (note: UINote) => void;
}

const MAX_HISTORY = 40;
const MIN_ZOOM = 50;
const MAX_ZOOM = 200;
const ZOOM_STORAGE_KEY = 'meu_gtd_spreadsheet_zoom';

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(z)));
}

export const SpreadsheetEditorSheet: React.FC<SpreadsheetEditorSheetProps> = ({
  note,
  isOpen,
  folders,
  onClose,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [title, setTitle] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [workbook, setWorkbook] = useState<SpreadsheetWorkbook>(() =>
    parseWorkbook(note?.content)
  );
  const [undoStack, setUndoStack] = useState<SpreadsheetWorkbook[]>([]);
  const [redoStack, setRedoStack] = useState<SpreadsheetWorkbook[]>([]);

  const [activeCell, setActiveCell] = useState<CellCoord>({ row: 0, col: 0 });
  const [selectionRange, setSelectionRange] = useState<CellRange>({
    start: { row: 0, col: 0 },
    end: { row: 0, col: 0 },
  });
  const [isDraggingSelect, setIsDraggingSelect] = useState(false);
  const [isContourDragging, setIsContourDragging] = useState(false);
  const [cellMenuPos, setCellMenuPos] = useState<CellMenuPosition | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  useEffect(() => {
    return () => cancelLongPress();
  }, [cancelLongPress]);

  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);

  const [zoom, setZoom] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(ZOOM_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_ZOOM && saved <= MAX_ZOOM) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 100;
  });

  const handleChangeZoom = useCallback((nextZoom: number) => {
    const clamped = clampZoom(nextZoom);
    setZoom(clamped);
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const pinchRef = useRef<{ initialDist: number; initialZoom: number } | null>(
    null
  );

  // Arrastar pela alça do contorno da seleção (mouse + touch)
  const startContourDrag = useCallback(
    (anchor: CellCoord, e: React.MouseEvent | React.TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      void NativeBridge.hapticLightImpact();
      setIsContourDragging(true);

      const updateFromPoint = (clientX: number, clientY: number) => {
        const container = gridContainerRef.current;
        if (container) {
          const rect = container.getBoundingClientRect();
          const edgeThreshold = 28;
          const scrollStep = 12;
          if (clientY > rect.bottom - edgeThreshold) container.scrollTop += scrollStep;
          else if (clientY < rect.top + edgeThreshold) container.scrollTop -= scrollStep;
          if (clientX > rect.right - edgeThreshold) container.scrollLeft += scrollStep;
          else if (clientX < rect.left + edgeThreshold) container.scrollLeft -= scrollStep;
        }

        const el = document.elementFromPoint(clientX, clientY);
        const cellTd = el?.closest('[data-cell-row][data-cell-col]') as HTMLElement | null;
        if (!cellTd) return;
        const r = Number(cellTd.getAttribute('data-cell-row'));
        const c = Number(cellTd.getAttribute('data-cell-col'));
        if (Number.isFinite(r) && Number.isFinite(c)) {
          setSelectionRange({ start: anchor, end: { row: r, col: c } });
        }
      };

      const handleMouseMove = (ev: MouseEvent) => {
        updateFromPoint(ev.clientX, ev.clientY);
      };

      const handleTouchMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!t) return;
        ev.preventDefault();
        updateFromPoint(t.clientX, t.clientY);
      };

      const cleanup = () => {
        setIsContourDragging(false);
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', cleanup);
        window.removeEventListener('touchmove', handleTouchMove);
        window.removeEventListener('touchend', cleanup);
        window.removeEventListener('touchcancel', cleanup);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', cleanup);
      window.addEventListener('touchmove', handleTouchMove, { passive: false });
      window.addEventListener('touchend', cleanup);
      window.addEventListener('touchcancel', cleanup);
    },
    []
  );

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const resizingColRef = useRef<{
    col: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Sincroniza estado ao abrir outra planilha
  useEffect(() => {
    if (note) {
      setTitle(note.title);
      setIsPinned(note.isPinned);
      setWorkbook(parseWorkbook(note.content));
      setUndoStack([]);
      setRedoStack([]);
      setActiveCell({ row: 0, col: 0 });
      setSelectionRange({ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } });
      setEditingCell(null);
      setEditDraft('');
      setShowSearch(false);
      setSearchQuery('');
    }
  }, [note?.id]);

  // Finaliza seleção por arrasto no mouseup global
  useEffect(() => {
    if (!isDraggingSelect) return;
    const handleMouseUp = () => setIsDraggingSelect(false);
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, [isDraggingSelect]);

  const activeSheet: SpreadsheetSheet = useMemo(() => {
    return (
      workbook.sheets.find((s) => s.id === workbook.activeSheetId) ??
      workbook.sheets[0] ??
      createBlankSheet('Planilha 1')
    );
  }, [workbook]);

  const evaluated = useMemo(() => evaluateSheet(activeSheet), [activeSheet]);

  const activeRef = coordToRef(activeCell.row, activeCell.col);
  const activeCellObj = activeSheet.cells[activeRef];
  const activeStyle: SpreadsheetCellStyle = activeCellObj?.style ?? {};

  const selectionStats = useMemo(
    () => computeRangeStats(selectionRange, evaluated),
    [selectionRange, evaluated]
  );

  // Resultados da busca na aba ativa
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: CellCoord[] = [];
    for (let r = 0; r < activeSheet.rowCount; r++) {
      for (let c = 0; c < activeSheet.colCount; c++) {
        const ref = coordToRef(r, c);
        const raw = activeSheet.cells[ref]?.raw ?? '';
        const disp = evaluated[ref]?.display ?? '';
        if (
          raw.toLowerCase().includes(q) ||
          disp.toLowerCase().includes(q)
        ) {
          matches.push({ row: r, col: c });
        }
      }
    }
    return matches;
  }, [searchQuery, activeSheet, evaluated]);

  const searchMatchSet = useMemo(() => {
    const s = new Set<string>();
    for (const m of searchMatches) s.add(coordToRef(m.row, m.col));
    return s;
  }, [searchMatches]);

  // Persiste alterações do workbook com histórico de desfazer
  const commitWorkbook = useCallback(
    (next: SpreadsheetWorkbook, recordHistory = true) => {
      if (!note) return;
      if (recordHistory) {
        setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), workbook]);
        setRedoStack([]);
      }
      setWorkbook(next);
      onUpdateNote(note.id, { content: serializeWorkbook(next) });
    },
    [note, onUpdateNote, workbook]
  );

  const updateActiveSheet = useCallback(
    (updater: (sheet: SpreadsheetSheet) => SpreadsheetSheet, recordHistory = true) => {
      const nextSheets = workbook.sheets.map((s) =>
        s.id === activeSheet.id ? updater(s) : s
      );
      commitWorkbook({ ...workbook, sheets: nextSheets }, recordHistory);
    },
    [workbook, activeSheet.id, commitWorkbook]
  );

  const handleUndo = useCallback(() => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev || !note) return;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, workbook]);
    setWorkbook(prev);
    onUpdateNote(note.id, { content: serializeWorkbook(prev) });
  }, [undoStack, workbook, note, onUpdateNote]);

  const handleRedo = useCallback(() => {
    const next = redoStack[redoStack.length - 1];
    if (!next || !note) return;
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, workbook]);
    setWorkbook(next);
    onUpdateNote(note.id, { content: serializeWorkbook(next) });
  }, [redoStack, workbook, note, onUpdateNote]);

  // Edição de célula
  const setCellRaw = useCallback(
    (coord: CellCoord, rawValue: string) => {
      const ref = coordToRef(coord.row, coord.col);
      const existing = activeSheet.cells[ref];
      if ((existing?.raw ?? '') === rawValue) return;

      updateActiveSheet((sheet) => {
        const nextCells = { ...sheet.cells };
        if (!rawValue && !existing?.style) {
          delete nextCells[ref];
        } else {
          nextCells[ref] = {
            raw: rawValue,
            style: existing?.style,
          };
        }
        return { ...sheet, cells: nextCells };
      });
    },
    [activeSheet.cells, updateActiveSheet]
  );

  const startEditing = useCallback(
    (coord: CellCoord, initialText?: string) => {
      const ref = coordToRef(coord.row, coord.col);
      const currentRaw = activeSheet.cells[ref]?.raw ?? '';
      setEditingCell(coord);
      setEditDraft(initialText !== undefined ? initialText : currentRaw);
      setTimeout(() => {
        inlineInputRef.current?.focus();
      }, 0);
    },
    [activeSheet.cells]
  );

  const commitInlineEdit = useCallback(
    (moveDown = false) => {
      if (!editingCell) return;
      setCellRaw(editingCell, editDraft);
      const target = editingCell;
      setEditingCell(null);
      if (moveDown) {
        const nextRow = Math.min(activeSheet.rowCount - 1, target.row + 1);
        const nextCoord = { row: nextRow, col: target.col };
        setActiveCell(nextCoord);
        setSelectionRange({ start: nextCoord, end: nextCoord });
      }
      gridContainerRef.current?.focus();
    },
    [editingCell, editDraft, setCellRaw, activeSheet.rowCount]
  );

  const cancelInlineEdit = useCallback(() => {
    setEditingCell(null);
    gridContainerRef.current?.focus();
  }, []);

  // Estilização aplicada a todo o intervalo selecionado
  const applyStyleToSelection = useCallback(
    (styleUpdater: (prev: SpreadsheetCellStyle) => SpreadsheetCellStyle) => {
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(selectionRange);
      updateActiveSheet((sheet) => {
        const nextCells = { ...sheet.cells };
        for (let r = minRow; r <= maxRow; r++) {
          for (let c = minCol; c <= maxCol; c++) {
            const ref = coordToRef(r, c);
            const prevCell: SpreadsheetCell = nextCells[ref] ?? { raw: '' };
            const nextStyle = styleUpdater(prevCell.style ?? {});
            let nextRaw = prevCell.raw;
            if (nextStyle.format === 'checkbox' && !nextRaw) {
              nextRaw = 'FALSE';
            }
            nextCells[ref] = { raw: nextRaw, style: nextStyle };
          }
        }
        return { ...sheet, cells: nextCells };
      });
    },
    [selectionRange, updateActiveSheet]
  );

  const handleToggleStyle = useCallback(
    (key: 'bold' | 'italic' | 'strike') => {
      const nextVal = !activeStyle[key];
      applyStyleToSelection((prev) => ({ ...prev, [key]: nextVal }));
    },
    [activeStyle, applyStyleToSelection]
  );

  const handleSetAlign = useCallback(
    (align: CellAlign) => {
      applyStyleToSelection((prev) => ({ ...prev, align }));
    },
    [applyStyleToSelection]
  );

  const handleSetFormat = useCallback(
    (format: CellFormatType) => {
      applyStyleToSelection((prev) => ({ ...prev, format }));
    },
    [applyStyleToSelection]
  );

  const handleSetTextColor = useCallback(
    (textColor: string | undefined) => {
      applyStyleToSelection((prev) => ({ ...prev, textColor }));
    },
    [applyStyleToSelection]
  );

  const handleSetBgColor = useCallback(
    (bgColor: string | undefined) => {
      applyStyleToSelection((prev) => ({ ...prev, bgColor }));
    },
    [applyStyleToSelection]
  );

  const handleClearFormatting = useCallback(() => {
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(selectionRange);
    updateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const ref = coordToRef(r, c);
          const prevCell = nextCells[ref];
          if (!prevCell) continue;
          if (!prevCell.raw) {
            delete nextCells[ref];
          } else {
            nextCells[ref] = { raw: prevCell.raw };
          }
        }
      }
      return { ...sheet, cells: nextCells };
    });
  }, [selectionRange, updateActiveSheet]);

  const clearSelectedValues = useCallback(() => {
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(selectionRange);
    updateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const ref = coordToRef(r, c);
          const prevCell = nextCells[ref];
          if (!prevCell) continue;
          if (prevCell.style) {
            nextCells[ref] = { raw: '', style: prevCell.style };
          } else {
            delete nextCells[ref];
          }
        }
      }
      return { ...sheet, cells: nextCells };
    });
  }, [selectionRange, updateActiveSheet]);

  const clearSelectedAll = useCallback(() => {
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(selectionRange);
    updateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          delete nextCells[coordToRef(r, c)];
        }
      }
      return { ...sheet, cells: nextCells };
    });
    showToast('Células apagadas');
  }, [selectionRange, updateActiveSheet, showToast]);

  const fillSelectionFromActive = useCallback(() => {
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(selectionRange);
    const sourceRef = coordToRef(minRow, minCol);
    const sourceCell = activeSheet.cells[sourceRef];
    updateActiveSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const ref = coordToRef(r, c);
          if (sourceCell) {
            nextCells[ref] = {
              raw: sourceCell.raw,
              style: sourceCell.style ? { ...sourceCell.style } : undefined,
            };
          } else {
            delete nextCells[ref];
          }
        }
      }
      return { ...sheet, cells: nextCells };
    });
    showToast('Intervalo preenchido');
  }, [selectionRange, activeSheet.cells, updateActiveSheet, showToast]);

  // Copiar, Recortar e Colar (TSV compatível com Excel / Google Sheets)
  const handleCopySelection = useCallback(() => {
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(selectionRange);
    const lines: string[] = [];
    for (let r = minRow; r <= maxRow; r++) {
      const cols: string[] = [];
      for (let c = minCol; c <= maxCol; c++) {
        const ref = coordToRef(r, c);
        cols.push(activeSheet.cells[ref]?.raw ?? '');
      }
      lines.push(cols.join('\t'));
    }
    const text = lines.join('\n');
    void navigator.clipboard?.writeText(text);
    showToast('Células copiadas');
  }, [selectionRange, activeSheet.cells, showToast]);

  const handleCutSelection = useCallback(() => {
    handleCopySelection();
    clearSelectedValues();
    showToast('Células recortadas');
  }, [handleCopySelection, clearSelectedValues, showToast]);

  const openCellMenuForCoord = useCallback(
    (coord: CellCoord, clientX: number, clientY: number) => {
      if (!isCoordInRange(coord, selectionRange)) {
        setActiveCell(coord);
        setSelectionRange({ start: coord, end: coord });
      }
      setCellMenuPos({ x: clientX, y: clientY });
    },
    [selectionRange]
  );

  const handlePasteText = useCallback(
    (text: string) => {
      if (!text) return;
      const rows = text.replace(/\r\n/g, '\n').split('\n');
      if (rows.length > 1 && rows[rows.length - 1] === '') rows.pop();

      updateActiveSheet((sheet) => {
        const nextCells = { ...sheet.cells };
        let maxR = sheet.rowCount;
        let maxC = sheet.colCount;

        rows.forEach((line, rOffset) => {
          const cols = line.split('\t');
          cols.forEach((val, cOffset) => {
            const r = activeCell.row + rOffset;
            const c = activeCell.col + cOffset;
            if (r + 1 > maxR) maxR = r + 1;
            if (c + 1 > maxC) maxC = c + 1;
            const ref = coordToRef(r, c);
            const prev = nextCells[ref];
            nextCells[ref] = { raw: val, style: prev?.style };
          });
        });

        return {
          ...sheet,
          rowCount: maxR,
          colCount: maxC,
          cells: nextCells,
        };
      });
      showToast('Dados colados');
    },
    [activeCell, updateActiveSheet, showToast]
  );

  const handlePasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (text) {
        handlePasteText(text);
      } else {
        showToast('Área de transferência vazia');
      }
    } catch {
      showToast('Use Ctrl/⌘+V para colar');
    }
  }, [handlePasteText, showToast]);

  const zoomScale = zoom / 100;

  // Redimensionamento de largura de coluna (compensando nível de zoom)
  const handleStartColResize = (col: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startWidth = activeSheet.colWidths?.[col] ?? DEFAULT_COL_WIDTH;
    resizingColRef.current = { col, startX: e.clientX, startWidth };

    const handleMove = (ev: MouseEvent) => {
      if (!resizingColRef.current) return;
      const dx = (ev.clientX - resizingColRef.current.startX) / zoomScale;
      const nextWidth = Math.max(
        MIN_COL_WIDTH,
        Math.min(MAX_COL_WIDTH, Math.round(resizingColRef.current.startWidth + dx))
      );
      setWorkbook((prev) => ({
        ...prev,
        sheets: prev.sheets.map((s) =>
          s.id === activeSheet.id
            ? {
                ...s,
                colWidths: { ...(s.colWidths ?? {}), [resizingColRef.current!.col]: nextWidth },
              }
            : s
        ),
      }));
    };

    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      if (resizingColRef.current && note) {
        setWorkbook((latest) => {
          onUpdateNote(note.id, { content: serializeWorkbook(latest) });
          return latest;
        });
      }
      resizingColRef.current = null;
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  // Navegação por teclado na grade
  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCell) return;

    const isMod = e.metaKey || e.ctrlKey;

    if (isMod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      handleToggleStyle('bold');
      return;
    }
    if (isMod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      handleToggleStyle('italic');
      return;
    }
    if (isMod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      handleCopySelection();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      handleCutSelection();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setShowSearch(true);
      return;
    }
    if (isMod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      handleChangeZoom(zoom + 10);
      return;
    }
    if (isMod && e.key === '-') {
      e.preventDefault();
      handleChangeZoom(zoom - 10);
      return;
    }
    if (isMod && e.key === '0') {
      e.preventDefault();
      handleChangeZoom(100);
      return;
    }

    const move = (dRow: number, dCol: number, extend: boolean) => {
      e.preventDefault();
      const target = extend ? selectionRange.end : activeCell;
      const nextRow = Math.max(0, Math.min(activeSheet.rowCount - 1, target.row + dRow));
      const nextCol = Math.max(0, Math.min(activeSheet.colCount - 1, target.col + dCol));
      const nextCoord = { row: nextRow, col: nextCol };
      if (extend) {
        setSelectionRange({ start: selectionRange.start, end: nextCoord });
      } else {
        setActiveCell(nextCoord);
        setSelectionRange({ start: nextCoord, end: nextCoord });
      }
    };

    if (e.key === 'ArrowUp') return move(-1, 0, e.shiftKey);
    if (e.key === 'ArrowDown') return move(1, 0, e.shiftKey);
    if (e.key === 'ArrowLeft') return move(0, -1, e.shiftKey);
    if (e.key === 'ArrowRight') return move(0, 1, e.shiftKey);
    if (e.key === 'Tab') return move(0, e.shiftKey ? -1 : 1, false);

    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      if (activeStyle.format === 'checkbox') {
        const cur = activeCellObj?.raw?.toUpperCase() === 'TRUE';
        setCellRaw(activeCell, cur ? 'FALSE' : 'TRUE');
      } else {
        startEditing(activeCell);
      }
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      clearSelectedValues();
      return;
    }

    if (e.key === ' ' && activeStyle.format === 'checkbox') {
      e.preventDefault();
      const cur = activeCellObj?.raw?.toUpperCase() === 'TRUE';
      setCellRaw(activeCell, cur ? 'FALSE' : 'TRUE');
      return;
    }

    // Qualquer caractere imprimível inicia edição imediata
    if (!isMod && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      startEditing(activeCell, e.key);
    }
  };

  // Operações de Abas
  const handleSelectSheet = (sheetId: string) => {
    setEditingCell(null);
    setActiveCell({ row: 0, col: 0 });
    setSelectionRange({ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } });
    commitWorkbook({ ...workbook, activeSheetId: sheetId }, false);
  };

  const handleAddSheet = () => {
    const nextNum = workbook.sheets.length + 1;
    const newSheet = createBlankSheet(`Planilha ${nextNum}`);
    commitWorkbook({
      ...workbook,
      activeSheetId: newSheet.id,
      sheets: [...workbook.sheets, newSheet],
    });
    setActiveCell({ row: 0, col: 0 });
    setSelectionRange({ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } });
  };

  const handleRenameSheet = (sheetId: string, newName: string) => {
    commitWorkbook({
      ...workbook,
      sheets: workbook.sheets.map((s) =>
        s.id === sheetId ? { ...s, name: newName } : s
      ),
    });
  };

  const handleDuplicateSheet = (sheetId: string) => {
    const source = workbook.sheets.find((s) => s.id === sheetId);
    if (!source) return;
    const copy: SpreadsheetSheet = {
      ...source,
      id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${source.name} (cópia)`,
      cells: JSON.parse(JSON.stringify(source.cells)),
      colWidths: source.colWidths ? { ...source.colWidths } : {},
    };
    commitWorkbook({
      ...workbook,
      activeSheetId: copy.id,
      sheets: [...workbook.sheets, copy],
    });
    showToast(`Aba "${copy.name}" criada`);
  };

  const handleDeleteSheet = (sheetId: string) => {
    if (workbook.sheets.length <= 1) return;
    const remaining = workbook.sheets.filter((s) => s.id !== sheetId);
    const firstRemaining = remaining[0];
    if (!firstRemaining) return;
    const nextActive =
      workbook.activeSheetId === sheetId
        ? firstRemaining.id
        : workbook.activeSheetId;
    commitWorkbook({
      ...workbook,
      activeSheetId: nextActive,
      sheets: remaining,
    });
  };

  // Exportar / Importar CSV e PDF
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const { exportSheetsToPdf } = await import('../../utils/spreadsheetPdfExport');
      await exportSheetsToPdf({
        title: title.trim() || activeSheet.name || 'Planilha',
        sheets: [activeSheet],
        evaluatedBySheetId: { [activeSheet.id]: evaluated },
      });
      showToast('Arquivo PDF exportado');
    } catch (err) {
      console.error('[Spreadsheet PDF Export]', err);
      showToast('Erro ao gerar PDF');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportAllPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const { exportWorkbookToPdf } = await import('../../utils/spreadsheetPdfExport');
      await exportWorkbookToPdf(
        title.trim() || activeSheet.name || 'Planilha',
        workbook
      );
      showToast(`PDF exportado (${workbook.sheets.length} abas)`);
    } catch (err) {
      console.error('[Spreadsheet PDF Export All]', err);
      showToast('Erro ao gerar PDF');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportCsv = () => {
    const csv = sheetToCsv(activeSheet, evaluated);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (title.trim() || activeSheet.name || 'planilha').replace(
      /[^\w\s-]/g,
      ''
    );
    a.href = url;
    a.download = `${safeName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Arquivo CSV exportado');
  };

  const handleImportCsv = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!text.trim()) return;
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'Importada';
      const imported = csvToSheet(text, baseName);
      commitWorkbook({
        ...workbook,
        activeSheetId: imported.id,
        sheets: [...workbook.sheets, imported],
      });
      setActiveCell({ row: 0, col: 0 });
      setSelectionRange({ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } });
      showToast(`CSV importado em "${imported.name}"`);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleApplyTemplate = (templateId: SpreadsheetTemplateId) => {
    const tplSheet = createTemplateSheet(templateId);
    // Se a aba atual está completamente vazia e é a única aba, substitui ela; senão adiciona nova aba
    const isCurrentEmpty = Object.keys(activeSheet.cells).length === 0;
    if (isCurrentEmpty && workbook.sheets.length === 1) {
      commitWorkbook({
        ...workbook,
        activeSheetId: tplSheet.id,
        sheets: [tplSheet],
      });
    } else {
      commitWorkbook({
        ...workbook,
        activeSheetId: tplSheet.id,
        sheets: [...workbook.sheets, tplSheet],
      });
    }
    setActiveCell({ row: 0, col: 0 });
    setSelectionRange({ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } });
    showToast(`Modelo "${tplSheet.name}" aplicado`);
  };

  const jumpToSearchMatch = (idx: number) => {
    if (searchMatches.length === 0) return;
    const wrapped = (idx + searchMatches.length) % searchMatches.length;
    const coord = searchMatches[wrapped];
    if (!coord) return;
    setSearchMatchIdx(wrapped);
    setActiveCell(coord);
    setSelectionRange({ start: coord, end: coord });
  };

  if (!isOpen || !note) return null;

  const currentFolder = note.folderId
    ? folders.find((f) => f.id === note.folderId) ?? null
    : null;

  const formulaBarValue =
    editingCell &&
    editingCell.row === activeCell.row &&
    editingCell.col === activeCell.col
      ? editDraft
      : activeCellObj?.raw ?? '';

  const scaledHeaderHeight = Math.round(32 * zoomScale);
  const scaledRowHeight = Math.round(36 * zoomScale);
  const scaledRowColWidth = Math.round(44 * zoomScale);
  const scaledFontRem = Number((0.875 * zoomScale).toFixed(3));
  const scaledHeaderFontRem = Number((0.75 * zoomScale).toFixed(3));
  const scaledCheckboxPx = Math.max(14, Math.round(20 * zoomScale));
  const selBounds = normalizeRange(selectionRange);

  const handleGridWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 10 : -10;
      handleChangeZoom(zoom + delta);
    }
  };

  const handleGridTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      pinchRef.current = { initialDist: dist, initialZoom: zoom };
    }
  };

  const handleGridTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (pinchRef.current.initialDist > 0) {
        const ratio = dist / pinchRef.current.initialDist;
        handleChangeZoom(pinchRef.current.initialZoom * ratio);
      }
    }
  };

  const handleGridTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchRef.current = null;
    }
  };

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom:
          'max(0.25rem, calc(var(--safe-bottom, 0px) - var(--keyboard-height, 0px)))',
      }}
      className="w-full h-full flex flex-col bg-zinc-950 overflow-hidden"
    >
        {/* =====================================================================
            CABEÇALHO DA PÁGINA DEDICADA DA PLANILHA
            ===================================================================== */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-zinc-800/80 bg-zinc-950 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              aria-label="Voltar para Anotações"
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onClose();
              }}
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center justify-center gap-1.5 text-xs font-medium active:scale-95 transition-all shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Voltar</span>
            </button>

            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                onUpdateNote(note.id, { title: e.target.value });
              }}
              placeholder="Nome da planilha..."
              className="flex-1 min-w-0 bg-transparent text-base sm:text-lg font-bold text-zinc-100 placeholder-zinc-600 focus:outline-hidden truncate"
            />

            {currentFolder && (
              <div className="hidden sm:block shrink-0">
                <NoteFolderBadge
                  name={currentFolder.name}
                  color={currentFolder.color}
                  size="sm"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label={isPinned ? 'Desafixar planilha' : 'Fixar planilha'}
              onClick={() => {
                const nextPin = !isPinned;
                setIsPinned(nextPin);
                void NativeBridge.hapticLightImpact();
                onUpdateNote(note.id, { isPinned: nextPin });
              }}
              className={`min-w-11 min-h-11 md:min-w-9 md:min-h-9 px-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium transition-all active:scale-95 ${
                isPinned
                  ? 'text-amber-400 bg-amber-400/10 border border-amber-400/30'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label="Excluir planilha"
              onClick={() => onDeleteNote(note)}
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-red-400 hover:bg-zinc-800 active:scale-95 transition-all"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* =====================================================================
            BARRA DE FERRAMENTAS
            ===================================================================== */}
        <SpreadsheetToolbar
          activeStyle={activeStyle}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          freezeHeaderRow={Boolean(activeSheet.freezeHeaderRow)}
          showSearch={showSearch}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onToggleStyle={handleToggleStyle}
          onSetAlign={handleSetAlign}
          onSetFormat={handleSetFormat}
          onSetTextColor={handleSetTextColor}
          onSetBgColor={handleSetBgColor}
          onClearFormatting={handleClearFormatting}
          onInsertRow={() => {
            updateActiveSheet((s) => insertRowAt(s, activeCell.row + 1));
            showToast('Linha inserida');
          }}
          onDeleteRow={() => {
            updateActiveSheet((s) => deleteRowAt(s, activeCell.row));
            setActiveCell((prev) => ({
              row: Math.max(0, Math.min(activeSheet.rowCount - 2, prev.row)),
              col: prev.col,
            }));
            showToast('Linha removida');
          }}
          onInsertCol={() => {
            updateActiveSheet((s) => insertColAt(s, activeCell.col + 1));
            showToast('Coluna inserida');
          }}
          onDeleteCol={() => {
            updateActiveSheet((s) => deleteColAt(s, activeCell.col));
            setActiveCell((prev) => ({
              row: prev.row,
              col: Math.max(0, Math.min(activeSheet.colCount - 2, prev.col)),
            }));
            showToast('Coluna removida');
          }}
          onSortColumn={(dir) => {
            updateActiveSheet((s) =>
              sortSheetByColumn(s, activeCell.col, dir, evaluated)
            );
            showToast(
              `Coluna ${colIndexToLetter(activeCell.col)} ordenada (${
                dir === 'asc' ? 'A→Z' : 'Z→A'
              })`
            );
          }}
          onToggleFreezeHeader={() => {
            updateActiveSheet((s) => ({
              ...s,
              freezeHeaderRow: !s.freezeHeaderRow,
            }));
          }}
          onToggleSearch={() => setShowSearch((prev) => !prev)}
          onExportCsv={handleExportCsv}
          onExportPdf={() => {
            void handleExportPdf();
          }}
          onExportAllPdf={() => {
            void handleExportAllPdf();
          }}
          sheetCount={workbook.sheets.length}
          isExportingPdf={isExportingPdf}
          onImportCsv={handleImportCsv}
          onApplyTemplate={handleApplyTemplate}
        />

        {/* Barra de busca condicional */}
        {showSearch && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-zinc-950 border-b border-zinc-800/80 shrink-0">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  jumpToSearchMatch(searchMatchIdx + (e.shiftKey ? -1 : 1));
                } else if (e.key === 'Escape') {
                  setShowSearch(false);
                }
              }}
              placeholder="Buscar texto, número ou fórmula..."
              className="flex-1 min-w-0 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-hidden"
            />
            {searchQuery.trim() && (
              <span className="text-2xs font-mono text-zinc-400 shrink-0">
                {searchMatches.length > 0
                  ? `${(searchMatchIdx % searchMatches.length) + 1}/${searchMatches.length}`
                  : '0/0'}
              </span>
            )}
            <button
              type="button"
              aria-label="Resultado anterior"
              onClick={() => jumpToSearchMatch(searchMatchIdx - 1)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Próximo resultado"
              onClick={() => jumpToSearchMatch(searchMatchIdx + 1)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Fechar busca"
              onClick={() => setShowSearch(false)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* =====================================================================
            BARRA DE FÓRMULAS
            ===================================================================== */}
        <SpreadsheetFormulaBar
          activeRef={activeRef}
          value={formulaBarValue}
          onChange={(nextVal) => {
            if (
              !editingCell ||
              editingCell.row !== activeCell.row ||
              editingCell.col !== activeCell.col
            ) {
              setEditingCell(activeCell);
            }
            setEditDraft(nextVal);
          }}
          onCommit={() => {
            if (editingCell) {
              setCellRaw(editingCell, editDraft);
              setEditingCell(null);
            }
          }}
          onCancel={cancelInlineEdit}
          onInsertFormulaSnippet={(snippet) => {
            setEditingCell(activeCell);
            setEditDraft(snippet);
            setCellRaw(activeCell, snippet);
            setEditingCell(null);
          }}
        />

        {/* =====================================================================
            GRADE INTERATIVA DA PLANILHA (Com Zoom por Dimensões Reais)
            ===================================================================== */}
        <div
          ref={gridContainerRef}
          tabIndex={0}
          onKeyDown={handleGridKeyDown}
          onWheel={handleGridWheel}
          onTouchStart={handleGridTouchStart}
          onTouchMove={handleGridTouchMove}
          onTouchEnd={handleGridTouchEnd}
          onPaste={(e) => {
            if (editingCell) return;
            const pasted = e.clipboardData.getData('text/plain');
            if (pasted) {
              e.preventDefault();
              handlePasteText(pasted);
            }
          }}
          className="relative flex-1 min-h-0 overflow-auto native-scroll-container bg-zinc-950 focus:outline-hidden"
        >
          <table className="border-collapse table-fixed w-max min-w-full">
            <thead className="sticky top-0 z-20">
              <tr>
                {/* Canto superior esquerdo (selecionar tudo) */}
                <th
                  style={{
                    width: `${scaledRowColWidth}px`,
                    minWidth: `${scaledRowColWidth}px`,
                    height: `${scaledHeaderHeight}px`,
                    fontSize: `${scaledHeaderFontRem}rem`,
                  }}
                  onClick={() => {
                    setActiveCell({ row: 0, col: 0 });
                    setSelectionRange({
                      start: { row: 0, col: 0 },
                      end: {
                        row: activeSheet.rowCount - 1,
                        col: activeSheet.colCount - 1,
                      },
                    });
                  }}
                  className="sticky left-0 z-30 bg-zinc-900 border-r border-b border-zinc-800 text-zinc-500 font-semibold cursor-pointer hover:bg-zinc-800 select-none"
                >
                  #
                </th>

                {Array.from({ length: activeSheet.colCount }, (_, colIdx) => {
                  const baseWidth =
                    activeSheet.colWidths?.[colIdx] ?? DEFAULT_COL_WIDTH;
                  const width = Math.round(baseWidth * zoomScale);
                  const isColSelected =
                    colIdx >= Math.min(selectionRange.start.col, selectionRange.end.col) &&
                    colIdx <= Math.max(selectionRange.start.col, selectionRange.end.col);

                  return (
                    <th
                      key={colIdx}
                      style={{
                        width: `${width}px`,
                        minWidth: `${width}px`,
                        height: `${scaledHeaderHeight}px`,
                        fontSize: `${scaledHeaderFontRem}rem`,
                      }}
                      onClick={() => {
                        setEditingCell(null);
                        setActiveCell({ row: 0, col: colIdx });
                        setSelectionRange({
                          start: { row: 0, col: colIdx },
                          end: { row: activeSheet.rowCount - 1, col: colIdx },
                        });
                      }}
                      className={`relative px-2 text-center font-semibold border-r border-b border-zinc-800 cursor-pointer select-none transition-colors ${
                        isColSelected
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800/80'
                      }`}
                    >
                      <span>{colIndexToLetter(colIdx)}</span>
                      {/* Alça de redimensionamento da coluna */}
                      <div
                        onMouseDown={(e) => handleStartColResize(colIdx, e)}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-0 right-0 w-2 h-full cursor-col-resize hover:bg-emerald-400/60 transition-colors"
                      />
                    </th>
                  );
                })}

                {/* Botão rápido +Coluna */}
                <th
                  style={{ height: `${scaledHeaderHeight}px` }}
                  className="w-10 min-w-10 bg-zinc-900/80 border-b border-zinc-800 p-0"
                >
                  <button
                    type="button"
                    aria-label="Adicionar coluna"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      updateActiveSheet((s) => ({
                        ...s,
                        colCount: s.colCount + 1,
                      }));
                    }}
                    className="w-full h-full flex items-center justify-center text-zinc-500 hover:text-emerald-400 hover:bg-zinc-800 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </th>
              </tr>
            </thead>

            <tbody>
              {Array.from({ length: activeSheet.rowCount }, (_, rowIdx) => {
                const isFrozenHeader =
                  Boolean(activeSheet.freezeHeaderRow) && rowIdx === 0;
                const isRowSelected =
                  rowIdx >= Math.min(selectionRange.start.row, selectionRange.end.row) &&
                  rowIdx <= Math.max(selectionRange.start.row, selectionRange.end.row);

                return (
                  <tr
                    key={rowIdx}
                    style={
                      isFrozenHeader
                        ? { top: `${scaledHeaderHeight}px` }
                        : undefined
                    }
                    className={
                      isFrozenHeader
                        ? 'sticky z-10 shadow-md shadow-black/40'
                        : undefined
                    }
                  >
                    {/* Número da linha */}
                    <td
                      style={{
                        width: `${scaledRowColWidth}px`,
                        minWidth: `${scaledRowColWidth}px`,
                        height: `${scaledRowHeight}px`,
                        fontSize: `${scaledHeaderFontRem}rem`,
                      }}
                      onClick={() => {
                        setEditingCell(null);
                        setActiveCell({ row: rowIdx, col: 0 });
                        setSelectionRange({
                          start: { row: rowIdx, col: 0 },
                          end: { row: rowIdx, col: activeSheet.colCount - 1 },
                        });
                      }}
                      className={`sticky left-0 z-10 text-center font-mono border-r border-b border-zinc-800 cursor-pointer select-none transition-colors ${
                        isRowSelected
                          ? 'bg-emerald-500/20 text-emerald-300 font-semibold'
                          : 'bg-zinc-900 text-zinc-500 hover:bg-zinc-800/80'
                      }`}
                    >
                      {rowIdx + 1}
                    </td>

                    {Array.from({ length: activeSheet.colCount }, (_, colIdx) => {
                      const ref = coordToRef(rowIdx, colIdx);
                      const cell = activeSheet.cells[ref];
                      const ev = evaluated[ref];
                      const style = cell?.style;
                      const baseWidth =
                        activeSheet.colWidths?.[colIdx] ?? DEFAULT_COL_WIDTH;
                      const width = Math.round(baseWidth * zoomScale);

                      const isActive =
                        activeCell.row === rowIdx && activeCell.col === colIdx;
                      const isInSelection = isCoordInRange(
                        { row: rowIdx, col: colIdx },
                        selectionRange
                      );
                      const isEditing =
                        editingCell?.row === rowIdx &&
                        editingCell?.col === colIdx;
                      const isSearchMatch = searchMatchSet.has(ref);

                      const isSelTop = isInSelection && rowIdx === selBounds.minRow;
                      const isSelBottom = isInSelection && rowIdx === selBounds.maxRow;
                      const isSelLeft = isInSelection && colIdx === selBounds.minCol;
                      const isSelRight = isInSelection && colIdx === selBounds.maxCol;
                      const isMultiSelection =
                        selBounds.minRow !== selBounds.maxRow ||
                        selBounds.minCol !== selBounds.maxCol;
                      const isSelTopLeft = isSelTop && isSelLeft && isMultiSelection;
                      const isSelBottomRight = isSelBottom && isSelRight;

                      const selectionShadows: string[] = [];
                      if (isSelTop) selectionShadows.push('inset 0 2px 0 0 #34d399');
                      if (isSelBottom) selectionShadows.push('inset 0 -2px 0 0 #34d399');
                      if (isSelLeft) selectionShadows.push('inset 2px 0 0 0 #34d399');
                      if (isSelRight) selectionShadows.push('inset -2px 0 0 0 #34d399');

                      const resolvedAlign: CellAlign =
                        style?.align ??
                        (style?.format === 'checkbox'
                          ? 'center'
                          : ev?.isNumeric
                          ? 'right'
                          : 'left');

                      const alignClass =
                        resolvedAlign === 'right'
                          ? 'text-right justify-end'
                          : resolvedAlign === 'center'
                          ? 'text-center justify-center'
                          : 'text-left justify-start';

                      const bgStyle =
                        style?.bgColor ??
                        (isFrozenHeader ? '#18181b' : undefined);

                      return (
                        <td
                          key={colIdx}
                          data-cell-row={rowIdx}
                          data-cell-col={colIdx}
                          style={{
                            width: `${width}px`,
                            minWidth: `${width}px`,
                            height: `${scaledRowHeight}px`,
                            backgroundColor: bgStyle,
                            boxShadow:
                              selectionShadows.length > 0
                                ? selectionShadows.join(', ')
                                : undefined,
                          }}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            if (
                              editingCell &&
                              (editingCell.row !== rowIdx ||
                                editingCell.col !== colIdx)
                            ) {
                              commitInlineEdit(false);
                            }
                            const coord = { row: rowIdx, col: colIdx };
                            if (e.shiftKey) {
                              setSelectionRange({
                                start: selectionRange.start,
                                end: coord,
                              });
                            } else {
                              setActiveCell(coord);
                              setSelectionRange({ start: coord, end: coord });
                              setIsDraggingSelect(true);
                            }
                          }}
                          onMouseEnter={() => {
                            if (isDraggingSelect) {
                              setSelectionRange({
                                start: selectionRange.start,
                                end: { row: rowIdx, col: colIdx },
                              });
                            }
                          }}
                          onDoubleClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openCellMenuForCoord(
                              { row: rowIdx, col: colIdx },
                              e.clientX,
                              e.clientY
                            );
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openCellMenuForCoord(
                              { row: rowIdx, col: colIdx },
                              e.clientX,
                              e.clientY
                            );
                          }}
                          onTouchStart={(e) => {
                            if (e.touches.length !== 1) {
                              cancelLongPress();
                              return;
                            }
                            const t = e.touches[0];
                            if (!t) return;
                            cancelLongPress();
                            longPressStartRef.current = {
                              x: t.clientX,
                              y: t.clientY,
                            };
                            const touchX = t.clientX;
                            const touchY = t.clientY;
                            longPressTimerRef.current = window.setTimeout(() => {
                              void NativeBridge.hapticMediumImpact();
                              openCellMenuForCoord(
                                { row: rowIdx, col: colIdx },
                                touchX,
                                touchY
                              );
                              longPressTimerRef.current = null;
                            }, 450);
                          }}
                          onTouchMove={(e) => {
                            if (!longPressStartRef.current) return;
                            const t = e.touches[0];
                            if (!t) return;
                            if (
                              Math.abs(t.clientX - longPressStartRef.current.x) > 10 ||
                              Math.abs(t.clientY - longPressStartRef.current.y) > 10
                            ) {
                              cancelLongPress();
                            }
                          }}
                          onTouchEnd={cancelLongPress}
                          onTouchCancel={cancelLongPress}
                          className={`relative p-0 border-r border-b border-zinc-800/80 ${
                            isInSelection && !isActive
                              ? 'bg-emerald-500/12'
                              : isSearchMatch
                              ? 'ring-1 ring-inset ring-amber-400/80 bg-amber-500/15'
                              : ''
                          }`}
                        >
                          {/* Alça de puxar no canto inferior direito da seleção */}
                          {isSelBottomRight && !editingCell && (
                            <div
                              aria-label="Puxar para selecionar mais células"
                              onMouseDown={(e) =>
                                startContourDrag(
                                  { row: selBounds.minRow, col: selBounds.minCol },
                                  e
                                )
                              }
                              onTouchStart={(e) =>
                                startContourDrag(
                                  { row: selBounds.minRow, col: selBounds.minCol },
                                  e
                                )
                              }
                              className={`absolute -bottom-[6px] -right-[6px] z-20 w-5 h-5 flex items-center justify-center cursor-crosshair touch-none ${
                                isContourDragging ? 'pointer-events-none' : ''
                              }`}
                            >
                              <span className="w-3 h-3 rounded-full bg-emerald-400 border-2 border-zinc-950 shadow-sm pointer-events-none" />
                            </div>
                          )}

                          {/* Alça de puxar no canto superior esquerdo (exibida quando há intervalo selecionado) */}
                          {isSelTopLeft && !editingCell && (
                            <div
                              aria-label="Ajustar início da seleção"
                              onMouseDown={(e) =>
                                startContourDrag(
                                  { row: selBounds.maxRow, col: selBounds.maxCol },
                                  e
                                )
                              }
                              onTouchStart={(e) =>
                                startContourDrag(
                                  { row: selBounds.maxRow, col: selBounds.maxCol },
                                  e
                                )
                              }
                              className={`absolute -top-[6px] -left-[6px] z-20 w-5 h-5 flex items-center justify-center cursor-crosshair touch-none ${
                                isContourDragging ? 'pointer-events-none' : ''
                              }`}
                            >
                              <span className="w-3 h-3 rounded-full bg-emerald-400 border-2 border-zinc-950 shadow-sm pointer-events-none" />
                            </div>
                          )}
                          {isEditing ? (
                            <input
                              ref={inlineInputRef}
                              type="text"
                              value={editDraft}
                              style={{ fontSize: `${scaledFontRem}rem` }}
                              onChange={(e) => setEditDraft(e.target.value)}
                              onBlur={() => commitInlineEdit(false)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit(true);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelInlineEdit();
                                } else if (e.key === 'Tab') {
                                  e.preventDefault();
                                  commitInlineEdit(false);
                                  const nextCol = Math.max(
                                    0,
                                    Math.min(
                                      activeSheet.colCount - 1,
                                      colIdx + (e.shiftKey ? -1 : 1)
                                    )
                                  );
                                  const nextCoord = { row: rowIdx, col: nextCol };
                                  setActiveCell(nextCoord);
                                  setSelectionRange({
                                    start: nextCoord,
                                    end: nextCoord,
                                  });
                                }
                              }}
                              className="w-full h-full px-2 bg-zinc-950 text-zinc-100 font-mono focus:outline-hidden"
                            />
                          ) : style?.format === 'checkbox' ? (
                            <button
                              type="button"
                              aria-label={`Alternar célula ${ref}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void NativeBridge.hapticLightImpact();
                                const checked =
                                  cell?.raw?.toUpperCase() === 'TRUE';
                                setCellRaw(
                                  { row: rowIdx, col: colIdx },
                                  checked ? 'FALSE' : 'TRUE'
                                );
                              }}
                              className="w-full h-full flex items-center justify-center"
                            >
                              <span
                                style={{
                                  width: `${scaledCheckboxPx}px`,
                                  height: `${scaledCheckboxPx}px`,
                                }}
                                className={`rounded-md border flex items-center justify-center transition-colors ${
                                  cell?.raw?.toUpperCase() === 'TRUE'
                                    ? 'bg-emerald-500 border-emerald-400 text-zinc-950'
                                    : 'bg-zinc-900 border-zinc-600 hover:border-emerald-500/60'
                                }`}
                              >
                                {cell?.raw?.toUpperCase() === 'TRUE' && (
                                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                                )}
                              </span>
                            </button>
                          ) : (
                            <div
                              style={{
                                color: ev?.error
                                  ? '#f87171'
                                  : style?.textColor ?? undefined,
                                fontSize: `${scaledFontRem}rem`,
                              }}
                              className={`w-full h-full px-2 flex items-center overflow-hidden whitespace-nowrap text-ellipsis select-none ${alignClass} ${
                                style?.bold ? 'font-bold' : 'font-normal'
                              } ${style?.italic ? 'italic' : ''} ${
                                style?.strike ? 'line-through' : ''
                              } ${
                                ev?.error
                                  ? 'font-mono font-semibold'
                                  : 'text-zinc-200'
                              }`}
                            >
                              {ev?.display ?? ''}
                            </div>
                          )}
                        </td>
                      );
                    })}

                    <td className="border-b border-zinc-800/50 bg-zinc-950" />
                  </tr>
                );
              })}

              {/* Linha rápida +5 linhas */}
              <tr>
                <td
                  colSpan={activeSheet.colCount + 2}
                  className="p-2 bg-zinc-950 border-b border-zinc-800/50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      updateActiveSheet((s) => ({
                        ...s,
                        rowCount: s.rowCount + 5,
                      }));
                    }}
                    className="min-h-9 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-400 hover:text-emerald-300 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar 5 linhas</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* =====================================================================
            BARRA DE ABAS, ESTATÍSTICAS & ZOOM
            ===================================================================== */}
        <SpreadsheetSheetTabs
          sheets={workbook.sheets}
          activeSheetId={activeSheet.id}
          stats={selectionStats}
          zoom={zoom}
          onChangeZoom={handleChangeZoom}
          onSelectSheet={handleSelectSheet}
          onAddSheet={handleAddSheet}
          onRenameSheet={handleRenameSheet}
          onDuplicateSheet={handleDuplicateSheet}
          onDeleteSheet={handleDeleteSheet}
        />

        {/* Menu de Opções da Célula / Seleção (Duplo clique desktop / Toque longo mobile) */}
        <SpreadsheetCellMenu
          position={cellMenuPos}
          selectionLabel={
            selBounds.minRow === selBounds.maxRow &&
            selBounds.minCol === selBounds.maxCol
              ? coordToRef(selBounds.minRow, selBounds.minCol)
              : `${coordToRef(selBounds.minRow, selBounds.minCol)}:${coordToRef(
                  selBounds.maxRow,
                  selBounds.maxCol
                )}`
          }
          isMultiCell={
            selBounds.minRow !== selBounds.maxRow ||
            selBounds.minCol !== selBounds.maxCol
          }
          onClose={() => setCellMenuPos(null)}
          onEdit={() => {
            if (activeStyle.format === 'checkbox') {
              const cur = activeCellObj?.raw?.toUpperCase() === 'TRUE';
              setCellRaw(activeCell, cur ? 'FALSE' : 'TRUE');
            } else {
              startEditing(activeCell);
            }
          }}
          onCopy={handleCopySelection}
          onCut={handleCutSelection}
          onPaste={() => void handlePasteFromClipboard()}
          onFillSelection={fillSelectionFromActive}
          onClearContent={() => {
            clearSelectedValues();
            showToast('Conteúdo limpo');
          }}
          onClearFormatting={() => {
            handleClearFormatting();
            showToast('Formatação limpa');
          }}
          onClearAll={clearSelectedAll}
          onInsertRow={() => {
            updateActiveSheet((s) => insertRowAt(s, selBounds.maxRow + 1));
            showToast('Linha inserida');
          }}
          onDeleteRow={() => {
            updateActiveSheet((s) => deleteRowAt(s, activeCell.row));
            setActiveCell((prev) => ({
              row: Math.max(0, Math.min(activeSheet.rowCount - 2, prev.row)),
              col: prev.col,
            }));
            showToast('Linha removida');
          }}
          onInsertCol={() => {
            updateActiveSheet((s) => insertColAt(s, selBounds.maxCol + 1));
            showToast('Coluna inserida');
          }}
          onDeleteCol={() => {
            updateActiveSheet((s) => deleteColAt(s, activeCell.col));
            setActiveCell((prev) => ({
              row: prev.row,
              col: Math.max(0, Math.min(activeSheet.colCount - 2, prev.col)),
            }));
            showToast('Coluna removida');
          }}
        />

        {/* Toast de feedback */}
        {toast && (
          <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex items-center gap-2 py-2 px-4 rounded-xl bg-zinc-900/95 border border-emerald-500/50 text-zinc-100 text-xs font-medium shadow-xl backdrop-blur-md">
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
    </div>
  );
};
