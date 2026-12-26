import type { CellInput, Styles } from 'jspdf-autotable';
import type {
  EvaluatedCell,
  SpreadsheetSheet,
  SpreadsheetWorkbook,
} from '../types/spreadsheet';
import { coordToRef, evaluateSheet, refToCoord } from './spreadsheet';

type RgbTuple = [number, number, number];

const PRINT_TEXT_COLOR_MAP: Record<string, RgbTuple> = {
  '#ffffff': [24, 24, 27],
  '#a1a1aa': [113, 113, 122],
  '#34d399': [5, 150, 105],
  '#60a5fa': [37, 99, 235],
  '#a78bfa': [124, 58, 237],
  '#fbbf24': [180, 83, 9],
  '#f87171': [220, 38, 38],
  '#f472b6': [219, 39, 119],
};

function parseHexToRgb(hex: string): RgbTuple | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
    return null;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return null;
}

function mapTextColorForPrint(color?: string): RgbTuple {
  if (!color) return [24, 24, 27];
  const mapped = PRINT_TEXT_COLOR_MAP[color.toLowerCase()];
  if (mapped) return mapped;
  const rgb = parseHexToRgb(color);
  if (!rgb) return [24, 24, 27];
  // Evita texto quase branco invisível sobre fundo branco
  const luminance = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  return luminance > 210 ? [24, 24, 27] : rgb;
}

function mapBgColorForPrint(bgColor?: string): RgbTuple | undefined {
  if (!bgColor) return undefined;
  const trimmed = bgColor.trim().toLowerCase();

  // Cor padrão de cabeçalho no tema dark -> cinza suave para impressão
  if (trimmed === 'rgba(63, 63, 70, 0.55)') {
    return [241, 245, 249];
  }

  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]);
    const g = Number(rgbaMatch[2]);
    const b = Number(rgbaMatch[3]);
    const rawAlpha = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    const alpha = Math.min(Math.max(rawAlpha, 0), 0.18);
    return [
      Math.round(255 * (1 - alpha) + r * alpha),
      Math.round(255 * (1 - alpha) + g * alpha),
      Math.round(255 * (1 - alpha) + b * alpha),
    ];
  }

  const hexRgb = parseHexToRgb(trimmed);
  if (hexRgb) {
    const alpha = 0.14;
    return [
      Math.round(255 * (1 - alpha) + hexRgb[0] * alpha),
      Math.round(255 * (1 - alpha) + hexRgb[1] * alpha),
      Math.round(255 * (1 - alpha) + hexRgb[2] * alpha),
    ];
  }

  return undefined;
}

function getSheetBounds(sheet: SpreadsheetSheet): {
  maxR: number;
  maxC: number;
  hasContent: boolean;
} {
  let maxR = -1;
  let maxC = -1;

  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const hasRaw = Boolean(cell.raw.trim());
    const isCheckbox = cell.style?.format === 'checkbox';
    if (!hasRaw && !isCheckbox) continue;
    const coord = refToCoord(ref);
    if (!coord) continue;
    if (coord.row > maxR) maxR = coord.row;
    if (coord.col > maxC) maxC = coord.col;
  }

  if (maxR < 0 || maxC < 0) {
    return { maxR: 0, maxC: 0, hasContent: false };
  }

  return { maxR, maxC, hasContent: true };
}

function buildCellInput(
  sheet: SpreadsheetSheet,
  evaluated: Record<string, EvaluatedCell>,
  row: number,
  col: number,
  isHeaderRow: boolean
): CellInput {
  const ref = coordToRef(row, col);
  const cell = sheet.cells[ref];
  const evalCell = evaluated[ref];
  const style = cell?.style;

  let content = evalCell?.display ?? '';
  if (style?.format === 'checkbox') {
    const checked =
      cell?.raw.trim().toUpperCase() === 'TRUE' || evalCell?.value === true;
    content = checked ? '[x]' : '[ ]';
  }

  const isBold = Boolean(style?.bold) || isHeaderRow;
  const isItalic = Boolean(style?.italic);
  const fontStyle: Styles['fontStyle'] =
    isBold && isItalic
      ? 'bolditalic'
      : isBold
      ? 'bold'
      : isItalic
      ? 'italic'
      : 'normal';

  const halign: Styles['halign'] =
    style?.align ??
    (style?.format === 'checkbox'
      ? 'center'
      : evalCell?.isNumeric
      ? 'right'
      : 'left');

  const cellStyles: Partial<Styles> = {
    fontStyle,
    halign,
    textColor: evalCell?.error
      ? [220, 38, 38]
      : mapTextColorForPrint(style?.textColor),
  };

  const fillColor = mapBgColorForPrint(style?.bgColor);
  if (fillColor) {
    cellStyles.fillColor = fillColor;
  } else if (isHeaderRow) {
    cellStyles.fillColor = [241, 245, 249];
  }

  return {
    content,
    styles: cellStyles,
  };
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'planilha';
}

export async function exportSheetsToPdf(params: {
  title: string;
  sheets: SpreadsheetSheet[];
  evaluatedBySheetId?: Record<string, Record<string, EvaluatedCell>>;
}): Promise<void> {
  const { title, sheets, evaluatedBySheetId } = params;
  if (sheets.length === 0) return;

  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const sheetMeta = sheets.map((sheet) => ({
    sheet,
    bounds: getSheetBounds(sheet),
    evaluated: evaluatedBySheetId?.[sheet.id] ?? evaluateSheet(sheet),
  }));

  const maxColCount = sheetMeta.reduce(
    (acc, item) => Math.max(acc, item.bounds.maxC + 1),
    1
  );
  const orientation: 'portrait' | 'landscape' =
    maxColCount > 5 ? 'landscape' : 'portrait';

  const doc = new jsPDF({
    orientation,
    unit: 'pt',
    format: 'a4',
  });

  const exportDateStr = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

  const docTitle = title.trim() || sheets[0]?.name || 'Planilha';

  sheetMeta.forEach(({ sheet, bounds, evaluated }, sheetIndex) => {
    if (sheetIndex > 0) {
      doc.addPage('a4', orientation);
    }

    const pageWidth = doc.internal.pageSize.getWidth();
    const marginX = 32;

    // Cabeçalho do documento (com quebra automática de título longo sem sobrepor data ou tabela)
    const exportLabel = `Exportado em ${exportDateStr}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const dateWidth = doc.getTextWidth(exportLabel);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(24, 24, 27);
    const maxTitleWidth = Math.max(120, pageWidth - marginX * 2 - dateWidth - 16);
    const titleLines = doc.splitTextToSize(docTitle, maxTitleWidth) as string[];
    const titleLineHeight = 16;
    doc.text(titleLines, marginX, 38);

    const showSheetSubtitle =
      sheets.length > 1 ||
      sheet.name.trim().toLowerCase() !== docTitle.trim().toLowerCase();

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(113, 113, 122);
    doc.text(exportLabel, pageWidth - marginX, 38, {
      align: 'right',
    });

    const titleBottomY = 38 + (titleLines.length - 1) * titleLineHeight;
    let startY = titleBottomY + 16;

    if (showSheetSubtitle) {
      const subtitleY = titleBottomY + 15;
      const subtitleLines = doc.splitTextToSize(
        `Aba: ${sheet.name}`,
        pageWidth - marginX * 2
      ) as string[];
      doc.text(subtitleLines, marginX, subtitleY);
      startY = subtitleY + (subtitleLines.length - 1) * 11 + 14;
    }

    if (!bounds.hasContent) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10);
      doc.setTextColor(113, 113, 122);
      doc.text('Esta aba não possui dados preenchidos.', marginX, startY + 12);
      return;
    }

    const colCount = bounds.maxC + 1;
    const useFirstRowAsHead = Boolean(sheet.freezeHeaderRow) && bounds.maxR >= 0;

    const head: CellInput[][] = [];
    const body: CellInput[][] = [];

    for (let r = 0; r <= bounds.maxR; r++) {
      const isHeaderRow = useFirstRowAsHead && r === 0;
      const rowCells: CellInput[] = [];
      for (let c = 0; c < colCount; c++) {
        rowCells.push(buildCellInput(sheet, evaluated, r, c, isHeaderRow));
      }
      if (isHeaderRow) {
        head.push(rowCells);
      } else {
        body.push(rowCells);
      }
    }

    const fontSize = colCount > 9 ? 7.5 : colCount > 6 ? 8.5 : 9.5;

    autoTable(doc, {
      startY,
      margin: { left: marginX, right: marginX, top: 32, bottom: 36 },
      head: head.length > 0 ? head : undefined,
      body,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize,
        cellPadding: colCount > 8 ? 4 : 6,
        lineColor: [228, 228, 231],
        lineWidth: 0.6,
        textColor: [24, 24, 27],
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [24, 24, 27],
        fontStyle: 'bold',
        lineColor: [203, 213, 225],
        lineWidth: 0.75,
      },
      alternateRowStyles: {
        fillColor: [250, 250, 250],
      },
    });
  });

  // Numeração de páginas no rodapé
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(161, 161, 170);
    doc.text(
      `Página ${p} de ${totalPages}`,
      pageWidth - 32,
      pageHeight - 16,
      { align: 'right' }
    );
  }

  const suffix =
    sheets.length === 1 && sheets[0]?.name
      ? sheets[0].name.trim().toLowerCase() !== docTitle.trim().toLowerCase()
        ? ` - ${sheets[0].name}`
        : ''
      : '';
  const safeName = sanitizeFileName(`${docTitle}${suffix}`);
  doc.save(`${safeName}.pdf`);
}

export async function exportWorkbookToPdf(
  title: string,
  workbook: SpreadsheetWorkbook
): Promise<void> {
  await exportSheetsToPdf({
    title,
    sheets: workbook.sheets,
  });
}
