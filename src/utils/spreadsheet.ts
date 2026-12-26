import type {
  CellCoord,
  CellFormatType,
  CellRange,
  EvaluatedCell,
  SpreadsheetCell,
  SpreadsheetSheet,
  SpreadsheetTemplateId,
  SpreadsheetWorkbook,
} from '../types/spreadsheet';

export const DEFAULT_ROWS = 25;
export const DEFAULT_COLS = 10;
export const DEFAULT_COL_WIDTH = 120;
export const MIN_COL_WIDTH = 64;
export const MAX_COL_WIDTH = 420;

export const SPREADSHEET_TEXT_COLORS: ReadonlyArray<{
  label: string;
  value: string | undefined;
  swatch: string;
}> = [
  { label: 'Padrão', value: undefined, swatch: '#e4e4e7' },
  { label: 'Branco', value: '#ffffff', swatch: '#ffffff' },
  { label: 'Cinza', value: '#a1a1aa', swatch: '#a1a1aa' },
  { label: 'Esmeralda', value: '#34d399', swatch: '#34d399' },
  { label: 'Azul', value: '#60a5fa', swatch: '#60a5fa' },
  { label: 'Violeta', value: '#a78bfa', swatch: '#a78bfa' },
  { label: 'Âmbar', value: '#fbbf24', swatch: '#fbbf24' },
  { label: 'Vermelho', value: '#f87171', swatch: '#f87171' },
  { label: 'Rosa', value: '#f472b6', swatch: '#f472b6' },
];

export const SPREADSHEET_BG_COLORS: ReadonlyArray<{
  label: string;
  value: string | undefined;
  swatch: string;
}> = [
  { label: 'Sem cor', value: undefined, swatch: 'transparent' },
  { label: 'Cabeçalho', value: 'rgba(63, 63, 70, 0.55)', swatch: '#3f3f46' },
  { label: 'Esmeralda', value: 'rgba(16, 185, 129, 0.2)', swatch: '#065f46' },
  { label: 'Azul', value: 'rgba(59, 130, 246, 0.2)', swatch: '#1e3a8a' },
  { label: 'Violeta', value: 'rgba(139, 92, 246, 0.22)', swatch: '#4c1d95' },
  { label: 'Âmbar', value: 'rgba(245, 158, 11, 0.2)', swatch: '#78350f' },
  { label: 'Vermelho', value: 'rgba(239, 68, 68, 0.2)', swatch: '#7f1d1d' },
  { label: 'Rosa', value: 'rgba(236, 72, 153, 0.2)', swatch: '#831843' },
  { label: 'Ciano', value: 'rgba(6, 182, 212, 0.2)', swatch: '#164e63' },
];

/**
 * Converte índice 0-based de coluna para letra estilo Excel (0 -> A, 25 -> Z, 26 -> AA)
 */
export function colIndexToLetter(col: number): string {
  let result = '';
  let n = col;
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

/**
 * Converte letra de coluna para índice 0-based ("A" -> 0, "AA" -> 26)
 */
export function colLetterToIndex(letters: string): number {
  const upper = letters.toUpperCase();
  let col = 0;
  for (let i = 0; i < upper.length; i++) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function coordToRef(row: number, col: number): string {
  return `${colIndexToLetter(col)}${row + 1}`;
}

export function refToCoord(ref: string): CellCoord | null {
  const match = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!match || !match[1] || !match[2]) return null;
  const col = colLetterToIndex(match[1]);
  const row = parseInt(match[2], 10) - 1;
  if (row < 0 || col < 0 || !Number.isFinite(row) || !Number.isFinite(col)) {
    return null;
  }
  return { row, col };
}

export function normalizeRange(range: CellRange): {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
} {
  return {
    minRow: Math.min(range.start.row, range.end.row),
    maxRow: Math.max(range.start.row, range.end.row),
    minCol: Math.min(range.start.col, range.end.col),
    maxCol: Math.max(range.start.col, range.end.col),
  };
}

export function isCoordInRange(coord: CellCoord, range: CellRange | null): boolean {
  if (!range) return false;
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  return (
    coord.row >= minRow &&
    coord.row <= maxRow &&
    coord.col >= minCol &&
    coord.col <= maxCol
  );
}

/**
 * Interpreta número digitado no formato PT-BR ou EN (ex: "1.250,50", "R$ 150,00", "25%", "12.5")
 */
export function parseLocaleNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isPercent = trimmed.endsWith('%');
  let cleaned = trimmed
    .replace(/^R\$\s*/i, '')
    .replace(/%$/, '')
    .replace(/\s+/g, '');

  if (!cleaned) return null;

  // Se contém vírgula e ponto: determina qual é decimal pela última ocorrência
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // Formato PT-BR: 1.234,56
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato EN: 1,234.56
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Formato PT-BR: 123,45
    cleaned = cleaned.replace(',', '.');
  }

  if (!/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return isPercent ? num / 100 : num;
}

/**
 * Formata um valor avaliado conforme o formato configurado na célula
 */
export function formatCellDisplay(
  value: string | number | boolean | null,
  format: CellFormatType = 'auto',
  raw?: string
): string {
  if (value === null || value === undefined || value === '') return '';

  if (format === 'checkbox') {
    return value === true || value === 'TRUE' || value === '1' ? '✓' : '';
  }

  if (typeof value === 'boolean') {
    return value ? 'VERDADEIRO' : 'FALSO';
  }

  if (format === 'text') {
    return String(value);
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (format === 'currency') {
      return new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      }).format(value);
    }
    if (format === 'percent') {
      return new Intl.NumberFormat('pt-BR', {
        style: 'percent',
        minimumFractionDigits: 1,
        maximumFractionDigits: 2,
      }).format(value);
    }
    if (format === 'integer') {
      return new Intl.NumberFormat('pt-BR', {
        maximumFractionDigits: 0,
      }).format(value);
    }
    if (format === 'number') {
      return new Intl.NumberFormat('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    }
    // auto: se o usuário digitou com R$ ou %, mantém pista visual
    if (raw && raw.trim().startsWith('R$')) {
      return new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      }).format(value);
    }
    if (raw && raw.trim().endsWith('%')) {
      return new Intl.NumberFormat('pt-BR', {
        style: 'percent',
        maximumFractionDigits: 2,
      }).format(value);
    }
    return new Intl.NumberFormat('pt-BR', {
      maximumFractionDigits: 4,
    }).format(value);
  }

  return String(value);
}

// ============================================================================
// MOTOR DE FÓRMULAS (Tokenizer + Recursive Descent Parser)
// ============================================================================

type TokenType =
  | 'NUMBER'
  | 'STRING'
  | 'IDENT'
  | 'CELL'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'SEP'
  | 'COLON'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
}

type FormulaValue = string | number | boolean | null;

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i] ?? '';

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // String literal "..."
    if (ch === '"') {
      let str = '';
      i++;
      while (i < expr.length && expr[i] !== '"') {
        if (expr[i] === '\\' && i + 1 < expr.length) {
          str += expr[i + 1];
          i += 2;
        } else {
          str += expr[i];
          i++;
        }
      }
      if (i < expr.length && expr[i] === '"') i++;
      tokens.push({ type: 'STRING', value: str });
      continue;
    }

    // Number literal (supports dot decimal; comma is handled carefully as arg separator unless no space & followed by digits? Better: use dot in formulas or semicolon separator!)
    if (/\d/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[\d.]/.test(expr[i] ?? '')) {
        numStr += expr[i] ?? '';
        i++;
      }
      tokens.push({ type: 'NUMBER', value: numStr });
      continue;
    }

    // Operators (2-char first)
    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^=<>%'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ch });
      i++;
      continue;
    }
    if (ch === ';' || ch === ',') {
      tokens.push({ type: 'SEP', value: ch });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'COLON', value: ch });
      i++;
      continue;
    }

    // Cell ref or Function name (supports accented PT-BR letters and dots like CONT.SE)
    if (/[$A-Za-zÀ-ÿ_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[$A-Za-zÀ-ÿ0-9_.]/.test(expr[i] ?? '')) {
        ident += expr[i] ?? '';
        i++;
      }
      if (/^\$?[A-Za-z]+\$?\d+$/.test(ident)) {
        tokens.push({ type: 'CELL', value: ident.replace(/\$/g, '').toUpperCase() });
      } else {
        tokens.push({ type: 'IDENT', value: ident.toUpperCase() });
      }
      continue;
    }

    throw new Error('#ERRO!');
  }

  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

function toNumeric(val: FormulaValue): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'string') {
    if (!val.trim()) return 0;
    const parsed = parseLocaleNumber(val);
    if (parsed !== null) return parsed;
    throw new Error('#VALOR!');
  }
  return 0;
}

function normalizeFuncName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function matchesCriteria(value: FormulaValue, criteria: FormulaValue): boolean {
  if (criteria === null || criteria === undefined) return value === null || value === '';
  const critStr = String(criteria).trim();

  // Operadores de comparação em critérios (ex: ">100", "<=50", "<>0")
  const opMatch = /^(<=|>=|<>|!=|=|<|>)(.*)$/.exec(critStr);
  if (opMatch && opMatch[1] !== undefined && opMatch[2] !== undefined) {
    const op = opMatch[1];
    const rhsRaw = opMatch[2];
    const rhsNum = parseLocaleNumber(rhsRaw);
    const lhsNum =
      typeof value === 'number'
        ? value
        : typeof value === 'string'
        ? parseLocaleNumber(value)
        : null;

    if (rhsNum !== null && lhsNum !== null) {
      switch (op) {
        case '>':
          return lhsNum > rhsNum;
        case '>=':
          return lhsNum >= rhsNum;
        case '<':
          return lhsNum < rhsNum;
        case '<=':
          return lhsNum <= rhsNum;
        case '=':
          return lhsNum === rhsNum;
        case '<>':
        case '!=':
          return lhsNum !== rhsNum;
      }
    }

    const lhsStr = String(value ?? '').toLowerCase();
    const rhsStr = rhsRaw.trim().toLowerCase();
    if (op === '=') return lhsStr === rhsStr;
    if (op === '<>' || op === '!=') return lhsStr !== rhsStr;
    return false;
  }

  if (typeof criteria === 'boolean') {
    return value === criteria || String(value).toUpperCase() === (criteria ? 'TRUE' : 'FALSE');
  }
  if (typeof criteria === 'number' && typeof value === 'number') {
    return value === criteria;
  }

  const critUpper = critStr.toUpperCase();
  if (critUpper === 'TRUE' || critUpper === 'VERDADEIRO') {
    return value === true || String(value).toUpperCase() === 'TRUE';
  }
  if (critUpper === 'FALSE' || critUpper === 'FALSO') {
    return value === false || value === null || String(value).toUpperCase() === 'FALSE';
  }

  return String(value ?? '').trim().toLowerCase() === critStr.toLowerCase();
}

/**
 * Avalia todas as células de uma planilha com cache e proteção contra referência circular
 */
export function evaluateSheet(
  sheet: SpreadsheetSheet
): Record<string, EvaluatedCell> {
  const cache: Record<string, EvaluatedCell> = {};
  const visiting = new Set<string>();

  const evalRef = (ref: string): EvaluatedCell => {
    const key = ref.toUpperCase();
    if (cache[key]) return cache[key];

    const cell = sheet.cells[key];
    if (!cell || !cell.raw) {
      const empty: EvaluatedCell = {
        value: null,
        error: null,
        display: '',
        isFormula: false,
        isNumeric: false,
      };
      cache[key] = empty;
      return empty;
    }

    const format = cell.style?.format ?? 'auto';
    const raw = cell.raw;

    if (format === 'checkbox') {
      const checked = raw.toUpperCase() === 'TRUE' || raw === '1';
      const evaluated: EvaluatedCell = {
        value: checked,
        error: null,
        display: checked ? '✓' : '',
        isFormula: false,
        isNumeric: false,
      };
      cache[key] = evaluated;
      return evaluated;
    }

    if (!raw.trim().startsWith('=')) {
      if (format !== 'text') {
        const num = parseLocaleNumber(raw);
        if (num !== null) {
          const evaluated: EvaluatedCell = {
            value: num,
            error: null,
            display: formatCellDisplay(num, format, raw),
            isFormula: false,
            isNumeric: true,
          };
          cache[key] = evaluated;
          return evaluated;
        }
      }
      const evaluated: EvaluatedCell = {
        value: raw,
        error: null,
        display: formatCellDisplay(raw, format, raw),
        isFormula: false,
        isNumeric: false,
      };
      cache[key] = evaluated;
      return evaluated;
    }

    // Fórmula
    if (visiting.has(key)) {
      return {
        value: null,
        error: '#REF!',
        display: '#REF!',
        isFormula: true,
        isNumeric: false,
      };
    }

    visiting.add(key);
    try {
      const expr = raw.trim().slice(1);
      const val = evaluateFormulaExpression(expr, evalRef);
      const isNum = typeof val === 'number' && Number.isFinite(val);
      const evaluated: EvaluatedCell = {
        value: val,
        error: null,
        display: formatCellDisplay(val, format),
        isFormula: true,
        isNumeric: isNum,
      };
      cache[key] = evaluated;
      return evaluated;
    } catch (err) {
      const code =
        err instanceof Error && err.message.startsWith('#')
          ? err.message
          : '#ERRO!';
      const evaluated: EvaluatedCell = {
        value: null,
        error: code,
        display: code,
        isFormula: true,
        isNumeric: false,
      };
      cache[key] = evaluated;
      return evaluated;
    } finally {
      visiting.delete(key);
    }
  };

  for (const key of Object.keys(sheet.cells)) {
    evalRef(key);
  }

  return cache;
}

function expandRangeRefs(startRef: string, endRef: string): string[] {
  const start = refToCoord(startRef);
  const end = refToCoord(endRef);
  if (!start || !end) throw new Error('#REF!');
  const minR = Math.min(start.row, end.row);
  const maxR = Math.max(start.row, end.row);
  const minC = Math.min(start.col, end.col);
  const maxC = Math.max(start.col, end.col);
  const refs: string[] = [];
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      refs.push(coordToRef(r, c));
    }
  }
  return refs;
}

type ArgItem =
  | { kind: 'value'; value: FormulaValue }
  | { kind: 'range'; refs: string[]; values: FormulaValue[] };

function evaluateFormulaExpression(
  expr: string,
  evalRef: (ref: string) => EvaluatedCell
): FormulaValue {
  const tokens = tokenizeFormula(expr);
  let pos = 0;

  const peek = (): Token => tokens[pos] ?? { type: 'EOF', value: '' };
  const consume = (): Token => tokens[pos++] ?? { type: 'EOF', value: '' };

  const parseComparison = (): FormulaValue => {
    let left = parseAdditive();
    while (
      peek().type === 'OP' &&
      ['=', '<>', '!=', '<', '<=', '>', '>='].includes(peek().value)
    ) {
      const op = consume().value;
      const right = parseAdditive();
      switch (op) {
        case '=':
          left =
            typeof left === 'string' && typeof right === 'string'
              ? left.toLowerCase() === right.toLowerCase()
              : left === right;
          break;
        case '<>':
        case '!=':
          left = left !== right;
          break;
        case '<':
          left = toNumeric(left) < toNumeric(right);
          break;
        case '<=':
          left = toNumeric(left) <= toNumeric(right);
          break;
        case '>':
          left = toNumeric(left) > toNumeric(right);
          break;
        case '>=':
          left = toNumeric(left) >= toNumeric(right);
          break;
      }
    }
    return left;
  };

  const parseAdditive = (): FormulaValue => {
    let left = parseMultiplicative();
    while (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMultiplicative();
      left = op === '+' ? toNumeric(left) + toNumeric(right) : toNumeric(left) - toNumeric(right);
    }
    return left;
  };

  const parseMultiplicative = (): FormulaValue => {
    let left = parsePower();
    while (peek().type === 'OP' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      if (op === '*') {
        left = toNumeric(left) * toNumeric(right);
      } else {
        const denom = toNumeric(right);
        if (denom === 0) throw new Error('#DIV/0!');
        left = toNumeric(left) / denom;
      }
    }
    return left;
  };

  const parsePower = (): FormulaValue => {
    let base = parseUnary();
    while (peek().type === 'OP' && peek().value === '^') {
      consume();
      const exp = parseUnary();
      base = Math.pow(toNumeric(base), toNumeric(exp));
    }
    return base;
  };

  const parseUnary = (): FormulaValue => {
    if (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -toNumeric(val) : toNumeric(val);
    }
    let val = parsePrimary();
    if (peek().type === 'OP' && peek().value === '%') {
      consume();
      val = toNumeric(val) / 100;
    }
    return val;
  };

  const parseArg = (): ArgItem => {
    // Detecta intervalo A1:B5
    if (
      peek().type === 'CELL' &&
      tokens[pos + 1]?.type === 'COLON' &&
      tokens[pos + 2]?.type === 'CELL'
    ) {
      const startRef = consume().value;
      consume(); // :
      const endRef = consume().value;
      const refs = expandRangeRefs(startRef, endRef);
      const values = refs.map((r) => {
        const ev = evalRef(r);
        if (ev.error) throw new Error(ev.error);
        return ev.value;
      });
      return { kind: 'range', refs, values };
    }
    return { kind: 'value', value: parseComparison() };
  };

  const parseFunctionCall = (rawName: string): FormulaValue => {
    const fn = normalizeFuncName(rawName);
    consume(); // LPAREN
    const args: ArgItem[] = [];
    if (peek().type !== 'RPAREN') {
      args.push(parseArg());
      while (peek().type === 'SEP') {
        consume();
        args.push(parseArg());
      }
    }
    if (peek().type !== 'RPAREN') throw new Error('#ERRO!');
    consume(); // RPAREN

    const flattenNumeric = (): number[] => {
      const nums: number[] = [];
      for (const a of args) {
        if (a.kind === 'range') {
          for (const v of a.values) {
            if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
          }
        } else if (typeof a.value === 'number' && Number.isFinite(a.value)) {
          nums.push(a.value);
        } else if (typeof a.value === 'string' && a.value.trim()) {
          const parsed = parseLocaleNumber(a.value);
          if (parsed !== null) nums.push(parsed);
        }
      }
      return nums;
    };

    const flattenAll = (): FormulaValue[] => {
      const vals: FormulaValue[] = [];
      for (const a of args) {
        if (a.kind === 'range') vals.push(...a.values);
        else vals.push(a.value);
      }
      return vals;
    };

    switch (fn) {
      case 'SOMA':
      case 'SUM':
        return flattenNumeric().reduce((acc, n) => acc + n, 0);

      case 'MEDIA':
      case 'AVERAGE':
      case 'AVG': {
        const nums = flattenNumeric();
        if (nums.length === 0) throw new Error('#DIV/0!');
        return nums.reduce((acc, n) => acc + n, 0) / nums.length;
      }

      case 'MIN':
      case 'MINIMO': {
        const nums = flattenNumeric();
        return nums.length === 0 ? 0 : Math.min(...nums);
      }

      case 'MAX':
      case 'MAXIMO': {
        const nums = flattenNumeric();
        return nums.length === 0 ? 0 : Math.max(...nums);
      }

      case 'CONT':
      case 'CONT.NUM':
      case 'COUNT':
        return flattenNumeric().length;

      case 'CONT.VALORES':
      case 'COUNTA':
        return flattenAll().filter(
          (v) => v !== null && v !== undefined && String(v).trim() !== ''
        ).length;

      case 'SE':
      case 'IF': {
        const cond = args[0]?.kind === 'value' ? args[0].value : false;
        const truthy =
          typeof cond === 'boolean'
            ? cond
            : typeof cond === 'number'
            ? cond !== 0
            : Boolean(cond);
        if (truthy) {
          return args[1]?.kind === 'value' ? args[1].value : true;
        }
        return args[2]?.kind === 'value' ? args[2].value : false;
      }

      case 'ARRED':
      case 'ROUND': {
        const val = toNumeric(args[0]?.kind === 'value' ? args[0].value : 0);
        const digits = toNumeric(args[1]?.kind === 'value' ? args[1].value : 0);
        const factor = Math.pow(10, digits);
        return Math.round(val * factor) / factor;
      }

      case 'ABS':
        return Math.abs(toNumeric(args[0]?.kind === 'value' ? args[0].value : 0));

      case 'RAIZ':
      case 'SQRT': {
        const v = toNumeric(args[0]?.kind === 'value' ? args[0].value : 0);
        if (v < 0) throw new Error('#VALOR!');
        return Math.sqrt(v);
      }

      case 'POTENCIA':
      case 'POWER': {
        const b = toNumeric(args[0]?.kind === 'value' ? args[0].value : 0);
        const e = toNumeric(args[1]?.kind === 'value' ? args[1].value : 1);
        return Math.pow(b, e);
      }

      case 'CONT.SE':
      case 'COUNTIF': {
        const rangeArg = args[0];
        const critArg = args[1];
        if (!rangeArg || rangeArg.kind !== 'range' || !critArg || critArg.kind !== 'value') {
          throw new Error('#VALOR!');
        }
        return rangeArg.values.filter((v) => matchesCriteria(v, critArg.value)).length;
      }

      case 'SOMASE':
      case 'SUMIF': {
        const rangeArg = args[0];
        const critArg = args[1];
        const sumRangeArg = args[2];
        if (!rangeArg || rangeArg.kind !== 'range' || !critArg || critArg.kind !== 'value') {
          throw new Error('#VALOR!');
        }
        const sumVals =
          sumRangeArg && sumRangeArg.kind === 'range'
            ? sumRangeArg.values
            : rangeArg.values;
        let total = 0;
        for (let idx = 0; idx < rangeArg.values.length; idx++) {
          const rangeVal = rangeArg.values[idx] ?? null;
          if (matchesCriteria(rangeVal, critArg.value)) {
            const target = sumVals[idx];
            if (typeof target === 'number' && Number.isFinite(target)) {
              total += target;
            }
          }
        }
        return total;
      }

      case 'CONCAT':
      case 'CONCATENAR':
        return flattenAll()
          .map((v) => (v === null || v === undefined ? '' : String(v)))
          .join('');

      case 'HOJE':
      case 'TODAY':
        return new Date().toLocaleDateString('pt-BR');

      default:
        throw new Error('#NOME?');
    }
  };

  const parsePrimary = (): FormulaValue => {
    const tok = peek();

    if (tok.type === 'NUMBER') {
      consume();
      return Number(tok.value);
    }

    if (tok.type === 'STRING') {
      consume();
      return tok.value;
    }

    if (tok.type === 'CELL') {
      consume();
      const ev = evalRef(tok.value);
      if (ev.error) throw new Error(ev.error);
      return ev.value;
    }

    if (tok.type === 'IDENT') {
      consume();
      if (peek().type === 'LPAREN') {
        return parseFunctionCall(tok.value);
      }
      const upper = normalizeFuncName(tok.value);
      if (upper === 'TRUE' || upper === 'VERDADEIRO') return true;
      if (upper === 'FALSE' || upper === 'FALSO') return false;
      throw new Error('#NOME?');
    }

    if (tok.type === 'LPAREN') {
      consume();
      const val = parseComparison();
      if (peek().type !== 'RPAREN') throw new Error('#ERRO!');
      consume();
      return val;
    }

    throw new Error('#ERRO!');
  };

  const result = parseComparison();
  if (peek().type !== 'EOF') {
    throw new Error('#ERRO!');
  }
  return result;
}

// ============================================================================
// MANIPULAÇÃO DE LINHAS, COLUNAS E ORDENAÇÃO
// ============================================================================

function shiftFormulaRefs(
  raw: string,
  rowDelta: number,
  colDelta: number,
  fromRow: number,
  fromCol: number
): string {
  if (!raw.trim().startsWith('=')) return raw;
  return raw.replace(/(\$?)([A-Za-z]+)(\$?)(\d+)/g, (match, colLock, colStr, rowLock, rowStr) => {
    const c = colLetterToIndex(colStr);
    const r = parseInt(rowStr, 10) - 1;
    const nextR = rowDelta !== 0 && r >= fromRow ? Math.max(0, r + rowDelta) : r;
    const nextC = colDelta !== 0 && c >= fromCol ? Math.max(0, c + colDelta) : c;
    if (nextR === r && nextC === c) return match;
    return `${colLock}${colIndexToLetter(nextC)}${rowLock}${nextR + 1}`;
  });
}

export function insertRowAt(sheet: SpreadsheetSheet, targetRow: number): SpreadsheetSheet {
  const nextCells: Record<string, SpreadsheetCell> = {};
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const coord = refToCoord(ref);
    if (!coord) continue;
    const newRow = coord.row >= targetRow ? coord.row + 1 : coord.row;
    const shiftedRaw = shiftFormulaRefs(cell.raw, 1, 0, targetRow, 0);
    nextCells[coordToRef(newRow, coord.col)] = { ...cell, raw: shiftedRaw };
  }
  return {
    ...sheet,
    rowCount: sheet.rowCount + 1,
    cells: nextCells,
  };
}

export function deleteRowAt(sheet: SpreadsheetSheet, targetRow: number): SpreadsheetSheet {
  if (sheet.rowCount <= 1) return sheet;
  const nextCells: Record<string, SpreadsheetCell> = {};
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const coord = refToCoord(ref);
    if (!coord || coord.row === targetRow) continue;
    const newRow = coord.row > targetRow ? coord.row - 1 : coord.row;
    const shiftedRaw = shiftFormulaRefs(cell.raw, -1, 0, targetRow + 1, 0);
    nextCells[coordToRef(newRow, coord.col)] = { ...cell, raw: shiftedRaw };
  }
  return {
    ...sheet,
    rowCount: Math.max(1, sheet.rowCount - 1),
    cells: nextCells,
  };
}

export function insertColAt(sheet: SpreadsheetSheet, targetCol: number): SpreadsheetSheet {
  const nextCells: Record<string, SpreadsheetCell> = {};
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const coord = refToCoord(ref);
    if (!coord) continue;
    const newCol = coord.col >= targetCol ? coord.col + 1 : coord.col;
    const shiftedRaw = shiftFormulaRefs(cell.raw, 0, 1, 0, targetCol);
    nextCells[coordToRef(coord.row, newCol)] = { ...cell, raw: shiftedRaw };
  }
  const nextWidths: Record<number, number> = {};
  if (sheet.colWidths) {
    for (const [k, w] of Object.entries(sheet.colWidths)) {
      const idx = Number(k);
      nextWidths[idx >= targetCol ? idx + 1 : idx] = w;
    }
  }
  return {
    ...sheet,
    colCount: sheet.colCount + 1,
    cells: nextCells,
    colWidths: nextWidths,
  };
}

export function deleteColAt(sheet: SpreadsheetSheet, targetCol: number): SpreadsheetSheet {
  if (sheet.colCount <= 1) return sheet;
  const nextCells: Record<string, SpreadsheetCell> = {};
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const coord = refToCoord(ref);
    if (!coord || coord.col === targetCol) continue;
    const newCol = coord.col > targetCol ? coord.col - 1 : coord.col;
    const shiftedRaw = shiftFormulaRefs(cell.raw, 0, -1, 0, targetCol + 1);
    nextCells[coordToRef(coord.row, newCol)] = { ...cell, raw: shiftedRaw };
  }
  const nextWidths: Record<number, number> = {};
  if (sheet.colWidths) {
    for (const [k, w] of Object.entries(sheet.colWidths)) {
      const idx = Number(k);
      if (idx === targetCol) continue;
      nextWidths[idx > targetCol ? idx - 1 : idx] = w;
    }
  }
  return {
    ...sheet,
    colCount: Math.max(1, sheet.colCount - 1),
    cells: nextCells,
    colWidths: nextWidths,
  };
}

export function sortSheetByColumn(
  sheet: SpreadsheetSheet,
  colIndex: number,
  direction: 'asc' | 'desc',
  evaluated: Record<string, EvaluatedCell>
): SpreadsheetSheet {
  const startRow = sheet.freezeHeaderRow ? 1 : 0;

  // Encontra última linha com algum dado
  let lastDataRow = startRow - 1;
  for (const ref of Object.keys(sheet.cells)) {
    const coord = refToCoord(ref);
    if (coord && coord.row >= startRow && sheet.cells[ref]?.raw.trim()) {
      if (coord.row > lastDataRow) lastDataRow = coord.row;
    }
  }
  if (lastDataRow <= startRow) return sheet;

  const rowIndices: number[] = [];
  for (let r = startRow; r <= lastDataRow; r++) {
    rowIndices.push(r);
  }

  rowIndices.sort((a, b) => {
    const evA = evaluated[coordToRef(a, colIndex)];
    const evB = evaluated[coordToRef(b, colIndex)];
    const valA = evA?.value ?? null;
    const valB = evB?.value ?? null;

    const emptyA = valA === null || valA === '';
    const emptyB = valB === null || valB === '';
    if (emptyA && emptyB) return 0;
    if (emptyA) return 1;
    if (emptyB) return -1;

    let cmp = 0;
    if (typeof valA === 'number' && typeof valB === 'number') {
      cmp = valA - valB;
    } else {
      cmp = String(valA).localeCompare(String(valB), 'pt-BR', { numeric: true });
    }
    return direction === 'asc' ? cmp : -cmp;
  });

  const nextCells: Record<string, SpreadsheetCell> = {};
  // Preserva linhas antes de startRow e depois de lastDataRow
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    const coord = refToCoord(ref);
    if (!coord) continue;
    if (coord.row < startRow || coord.row > lastDataRow) {
      nextCells[ref] = cell;
    }
  }

  rowIndices.forEach((oldRow, idx) => {
    const newRow = startRow + idx;
    for (let c = 0; c < sheet.colCount; c++) {
      const oldCell = sheet.cells[coordToRef(oldRow, c)];
      if (oldCell) {
        nextCells[coordToRef(newRow, c)] = oldCell;
      }
    }
  });

  return {
    ...sheet,
    cells: nextCells,
  };
}

// ============================================================================
// ESTATÍSTICAS DE SELEÇÃO, CSV & TEMPLATES
// ============================================================================

export interface SelectionStats {
  count: number;
  numericCount: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

export function computeRangeStats(
  range: CellRange | null,
  evaluated: Record<string, EvaluatedCell>
): SelectionStats {
  if (!range) {
    return { count: 0, numericCount: 0, sum: 0, avg: 0, min: 0, max: 0 };
  }
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  let count = 0;
  const nums: number[] = [];

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const ev = evaluated[coordToRef(r, c)];
      if (ev && ev.value !== null && ev.value !== '') {
        count++;
        if (typeof ev.value === 'number' && Number.isFinite(ev.value)) {
          nums.push(ev.value);
        }
      }
    }
  }

  const sum = nums.reduce((acc, n) => acc + n, 0);
  return {
    count,
    numericCount: nums.length,
    sum,
    avg: nums.length > 0 ? sum / nums.length : 0,
    min: nums.length > 0 ? Math.min(...nums) : 0,
    max: nums.length > 0 ? Math.max(...nums) : 0,
  };
}

export function sheetToCsv(
  sheet: SpreadsheetSheet,
  evaluated: Record<string, EvaluatedCell>
): string {
  let maxR = 0;
  let maxC = 0;
  for (const [ref, cell] of Object.entries(sheet.cells)) {
    if (!cell.raw.trim()) continue;
    const coord = refToCoord(ref);
    if (!coord) continue;
    if (coord.row > maxR) maxR = coord.row;
    if (coord.col > maxC) maxC = coord.col;
  }

  const lines: string[] = [];
  for (let r = 0; r <= maxR; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxC; c++) {
      const ref = coordToRef(r, c);
      const val = evaluated[ref]?.display ?? '';
      const escaped = /[",;\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
      cols.push(escaped);
    }
    lines.push(cols.join(';'));
  }
  return lines.join('\n');
}

export function csvToSheet(csvText: string, sheetName = 'Importada'): SpreadsheetSheet {
  const rows: string[][] = [];
  // Detecta delimitador predominante (; ou , ou \t)
  const firstLine = csvText.split(/\r?\n/)[0] ?? '';
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0)
    ? ';'
    : ',';

  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && csvText[i + 1] === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const cells: Record<string, SpreadsheetCell> = {};
  let maxCols = DEFAULT_COLS;
  rows.forEach((cols, r) => {
    if (cols.length > maxCols) maxCols = cols.length;
    cols.forEach((val, c) => {
      const trimmed = val.trim();
      if (trimmed) {
        cells[coordToRef(r, c)] = {
          raw: trimmed,
          style: r === 0 ? { bold: true, bgColor: 'rgba(63, 63, 70, 0.55)' } : undefined,
        };
      }
    });
  });

  return {
    id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: sheetName,
    rowCount: Math.max(DEFAULT_ROWS, rows.length + 5),
    colCount: Math.max(DEFAULT_COLS, maxCols + 2),
    cells,
    freezeHeaderRow: rows.length > 1,
  };
}

export function createBlankSheet(name = 'Planilha 1'): SpreadsheetSheet {
  return {
    id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    rowCount: DEFAULT_ROWS,
    colCount: DEFAULT_COLS,
    cells: {},
    colWidths: {},
    freezeHeaderRow: false,
  };
}

export function createTemplateSheet(
  templateId: SpreadsheetTemplateId
): SpreadsheetSheet {
  const id = `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const headerStyle = {
    bold: true,
    bgColor: 'rgba(63, 63, 70, 0.55)',
    textColor: '#ffffff',
  };

  if (templateId === 'finance') {
    return {
      id,
      name: 'Financeiro',
      rowCount: 25,
      colCount: 8,
      freezeHeaderRow: true,
      colWidths: { 0: 190, 1: 120, 2: 120, 3: 130, 4: 90 },
      cells: {
        A1: { raw: 'Descrição', style: headerStyle },
        B1: { raw: 'Categoria', style: headerStyle },
        C1: { raw: 'Tipo', style: headerStyle },
        D1: { raw: 'Valor', style: { ...headerStyle, align: 'right' } },
        E1: { raw: 'Pago', style: { ...headerStyle, align: 'center' } },

        A2: { raw: 'Salário' },
        B2: { raw: 'Renda' },
        C2: { raw: 'Receita', style: { textColor: '#34d399' } },
        D2: { raw: '5500', style: { format: 'currency', align: 'right', textColor: '#34d399' } },
        E2: { raw: 'TRUE', style: { format: 'checkbox', align: 'center' } },

        A3: { raw: 'Aluguel' },
        B3: { raw: 'Moradia' },
        C3: { raw: 'Despesa', style: { textColor: '#f87171' } },
        D3: { raw: '1800', style: { format: 'currency', align: 'right' } },
        E3: { raw: 'TRUE', style: { format: 'checkbox', align: 'center' } },

        A4: { raw: 'Supermercado' },
        B4: { raw: 'Alimentação' },
        C4: { raw: 'Despesa', style: { textColor: '#f87171' } },
        D4: { raw: '850', style: { format: 'currency', align: 'right' } },
        E4: { raw: 'FALSE', style: { format: 'checkbox', align: 'center' } },

        A5: { raw: 'Internet & Energia' },
        B5: { raw: 'Contas' },
        C5: { raw: 'Despesa', style: { textColor: '#f87171' } },
        D5: { raw: '320', style: { format: 'currency', align: 'right' } },
        E5: { raw: 'FALSE', style: { format: 'checkbox', align: 'center' } },

        A7: { raw: 'Total Receitas', style: { bold: true } },
        D7: {
          raw: '=SOMASE(C2:C6; "Receita"; D2:D6)',
          style: { bold: true, format: 'currency', align: 'right', textColor: '#34d399' },
        },

        A8: { raw: 'Total Despesas', style: { bold: true } },
        D8: {
          raw: '=SOMASE(C2:C6; "Despesa"; D2:D6)',
          style: { bold: true, format: 'currency', align: 'right', textColor: '#f87171' },
        },

        A9: { raw: 'Saldo Líquido', style: { bold: true, bgColor: 'rgba(16, 185, 129, 0.2)' } },
        D9: {
          raw: '=D7-D8',
          style: {
            bold: true,
            format: 'currency',
            align: 'right',
            bgColor: 'rgba(16, 185, 129, 0.2)',
            textColor: '#34d399',
          },
        },
      },
    };
  }

  if (templateId === 'budget') {
    return {
      id,
      name: 'Orçamento',
      rowCount: 25,
      colCount: 8,
      freezeHeaderRow: true,
      colWidths: { 0: 210, 1: 90, 2: 130, 3: 140 },
      cells: {
        A1: { raw: 'Item', style: headerStyle },
        B1: { raw: 'Qtd', style: { ...headerStyle, align: 'center' } },
        C1: { raw: 'Preço Unit.', style: { ...headerStyle, align: 'right' } },
        D1: { raw: 'Subtotal', style: { ...headerStyle, align: 'right' } },

        A2: { raw: 'Monitor 27" 4K' },
        B2: { raw: '1', style: { format: 'integer', align: 'center' } },
        C2: { raw: '1850', style: { format: 'currency', align: 'right' } },
        D2: { raw: '=B2*C2', style: { format: 'currency', align: 'right' } },

        A3: { raw: 'Teclado Mecânico' },
        B3: { raw: '1', style: { format: 'integer', align: 'center' } },
        C3: { raw: '420', style: { format: 'currency', align: 'right' } },
        D3: { raw: '=B3*C3', style: { format: 'currency', align: 'right' } },

        A4: { raw: 'Cabo USB-C' },
        B4: { raw: '3', style: { format: 'integer', align: 'center' } },
        C4: { raw: '45', style: { format: 'currency', align: 'right' } },
        D4: { raw: '=B4*C4', style: { format: 'currency', align: 'right' } },

        A6: { raw: 'TOTAL GERAL', style: { bold: true, bgColor: 'rgba(139, 92, 246, 0.22)' } },
        B6: { raw: '=SOMA(B2:B5)', style: { bold: true, format: 'integer', align: 'center', bgColor: 'rgba(139, 92, 246, 0.22)' } },
        C6: { raw: '', style: { bgColor: 'rgba(139, 92, 246, 0.22)' } },
        D6: { raw: '=SOMA(D2:D5)', style: { bold: true, format: 'currency', align: 'right', bgColor: 'rgba(139, 92, 246, 0.22)', textColor: '#a78bfa' } },
      },
    };
  }

  if (templateId === 'project_tracker') {
    return {
      id,
      name: 'Entregas',
      rowCount: 25,
      colCount: 8,
      freezeHeaderRow: true,
      colWidths: { 0: 70, 1: 220, 2: 120, 3: 130 },
      cells: {
        A1: { raw: 'Feito', style: { ...headerStyle, align: 'center' } },
        B1: { raw: 'Entrega / Meta', style: headerStyle },
        C1: { raw: 'Responsável', style: headerStyle },
        D1: { raw: 'Status', style: { ...headerStyle, align: 'center' } },

        A2: { raw: 'TRUE', style: { format: 'checkbox', align: 'center' } },
        B2: { raw: 'Definir escopo inicial' },
        C2: { raw: 'Eu' },
        D2: { raw: '=SE(A2; "Concluído"; "Pendente")', style: { align: 'center', textColor: '#34d399' } },

        A3: { raw: 'FALSE', style: { format: 'checkbox', align: 'center' } },
        B3: { raw: 'Revisar cronograma' },
        C3: { raw: 'Eu' },
        D3: { raw: '=SE(A3; "Concluído"; "Pendente")', style: { align: 'center', textColor: '#fbbf24' } },

        A4: { raw: 'FALSE', style: { format: 'checkbox', align: 'center' } },
        B4: { raw: 'Publicar versão final' },
        C4: { raw: 'Equipe' },
        D4: { raw: '=SE(A4; "Concluído"; "Pendente")', style: { align: 'center', textColor: '#fbbf24' } },

        B6: { raw: 'Progresso', style: { bold: true } },
        C6: {
          raw: '=CONT.SE(A2:A4; TRUE)/CONT.VALORES(B2:B4)',
          style: { bold: true, format: 'percent', align: 'center', textColor: '#34d399' },
        },
      },
    };
  }

  return createBlankSheet('Planilha 1');
}

export function createDefaultWorkbook(
  templateId: SpreadsheetTemplateId = 'blank'
): SpreadsheetWorkbook {
  const sheet = createTemplateSheet(templateId);
  return {
    version: 1,
    activeSheetId: sheet.id,
    sheets: [sheet],
  };
}

export function serializeWorkbook(workbook: SpreadsheetWorkbook): string {
  return JSON.stringify(workbook);
}

export function parseWorkbook(content: string | undefined | null): SpreadsheetWorkbook {
  if (!content || !content.trim()) {
    return createDefaultWorkbook('blank');
  }
  try {
    const parsed = JSON.parse(content) as Partial<SpreadsheetWorkbook>;
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.sheets) &&
      parsed.sheets.length > 0
    ) {
      const sheets: SpreadsheetSheet[] = parsed.sheets.map((s, i) => ({
        id: typeof s.id === 'string' && s.id ? s.id : `sheet-${i + 1}`,
        name: typeof s.name === 'string' && s.name ? s.name : `Planilha ${i + 1}`,
        rowCount:
          typeof s.rowCount === 'number' && s.rowCount > 0 ? s.rowCount : DEFAULT_ROWS,
        colCount:
          typeof s.colCount === 'number' && s.colCount > 0 ? s.colCount : DEFAULT_COLS,
        cells: s.cells && typeof s.cells === 'object' ? s.cells : {},
        colWidths: s.colWidths && typeof s.colWidths === 'object' ? s.colWidths : {},
        freezeHeaderRow: Boolean(s.freezeHeaderRow),
      }));
      const activeSheetId = sheets.some((s) => s.id === parsed.activeSheetId)
        ? (parsed.activeSheetId as string)
        : sheets[0]!.id;
      return {
        version: 1,
        activeSheetId,
        sheets,
      };
    }
  } catch {
    // Fallback para workbook limpo
  }
  return createDefaultWorkbook('blank');
}

/**
 * Gera resumo legível da planilha para cards de listagem e lixeira
 */
export function getSpreadsheetSummary(content: string): {
  sheetCount: number;
  filledCellCount: number;
  label: string;
} {
  const wb = parseWorkbook(content);
  let filledCellCount = 0;
  for (const s of wb.sheets) {
    for (const c of Object.values(s.cells)) {
      if (c.raw && c.raw.trim() !== '') filledCellCount++;
    }
  }
  const sheetWord = wb.sheets.length === 1 ? 'aba' : 'abas';
  const cellWord = filledCellCount === 1 ? 'célula' : 'células';
  return {
    sheetCount: wb.sheets.length,
    filledCellCount,
    label:
      filledCellCount > 0
        ? `${wb.sheets.length} ${sheetWord} • ${filledCellCount} ${cellWord}`
        : `${wb.sheets.length} ${sheetWord} • Planilha vazia`,
  };
}
