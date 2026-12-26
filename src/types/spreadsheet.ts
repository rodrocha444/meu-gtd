export type CellFormatType =
  | 'auto'
  | 'currency'
  | 'percent'
  | 'number'
  | 'integer'
  | 'text'
  | 'checkbox';

export type CellAlign = 'left' | 'center' | 'right';

export interface SpreadsheetCellStyle {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  align?: CellAlign;
  textColor?: string; // hex color
  bgColor?: string; // hex or rgba color
  format?: CellFormatType;
}

export interface SpreadsheetCell {
  /** Valor bruto digitado (ex: "150", "=SOMA(A1:A5)", "TRUE") */
  raw: string;
  style?: SpreadsheetCellStyle;
}

export interface SpreadsheetSheet {
  id: string;
  name: string;
  rowCount: number;
  colCount: number;
  /** Mapa esparso "A1" -> SpreadsheetCell */
  cells: Record<string, SpreadsheetCell>;
  /** Larguras customizadas por índice da coluna (0-based) em px */
  colWidths?: Record<number, number>;
  /** Congela a primeira linha (cabeçalho) ao rolar */
  freezeHeaderRow?: boolean;
}

export interface SpreadsheetWorkbook {
  version: 1;
  activeSheetId: string;
  sheets: SpreadsheetSheet[];
}

export interface CellCoord {
  row: number; // 0-based
  col: number; // 0-based
}

export interface CellRange {
  start: CellCoord;
  end: CellCoord;
}

export interface EvaluatedCell {
  value: string | number | boolean | null;
  error: string | null;
  display: string;
  isFormula: boolean;
  isNumeric: boolean;
}

export type SpreadsheetTemplateId =
  | 'blank'
  | 'finance'
  | 'budget'
  | 'project_tracker';
