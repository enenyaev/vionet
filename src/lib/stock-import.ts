import * as XLSX from "xlsx";

export type StockKindCode = "METAL" | "PAINT" | "HARDWARE";

export type ParsedReceiptRow = {
  rowNumber: number;
  sku: string;
  name: string;
  qty: number;
  unit: string;
  price: number | null;
  kind: StockKindCode;
};

export type ParseReceiptResult = {
  headerRow: number;
  rows: ParsedReceiptRow[];
  skipped: { rowNumber: number; reason: string }[];
};

const NAME_HEADERS = ["наименование", "товар", "материал", "позиция", "name", "product", "item"];
const QTY_HEADERS = ["количество", "кол-во", "колво", "qty", "quantity", "кол."];
const UNIT_HEADERS = ["ед. изм.", "ед.изм.", "ед изм", "ед.", "ед", "unit", "uom"];
const PRICE_HEADERS = ["цена за ед.", "цена за ед", "цена", "стоимость", "price", "unit price"];
const KIND_HEADERS = ["категория", "тип", "category", "kind", "type"];
const SKU_HEADERS = ["артикул", "код", "sku", "code", "арт."];

const SKIP_MARKERS = ["итого", "всего", "ндс", "total", "subtotal", "vat"];

function norm(value: unknown) {
  return String(value ?? "")
    .replace(/\u00a0/g, " ")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е");
}

function cellText(value: unknown) {
  if (value == null) return "";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return String(value).trim();
}

function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const raw = cellText(value).replace(/\s/g, "").replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function headerIndex(headers: string[], aliases: string[]) {
  return headers.findIndex((h) => aliases.includes(h));
}

function looksLikeHeader(row: unknown[]) {
  const headers = row.map(norm);
  return headerIndex(headers, NAME_HEADERS) >= 0 && headerIndex(headers, QTY_HEADERS) >= 0;
}

function isSkipRow(row: unknown[]) {
  const texts = row.map(norm).filter(Boolean);
  if (!texts.length) return true;
  return texts.some((t) => SKIP_MARKERS.some((m) => t === m || t.startsWith(`${m} `) || t.startsWith(`${m}:`)));
}

export function parseKind(value: unknown): StockKindCode {
  const t = norm(value);
  if (!t) return "HARDWARE";
  if (["металл", "metal", "лист", "сталь"].some((x) => t.includes(x))) return "METAL";
  if (["краска", "paint", "ral", "порошок"].some((x) => t.includes(x))) return "PAINT";
  return "HARDWARE";
}

export function makeSku(name: string, kind: StockKindCode, sku?: string) {
  const given = (sku ?? "").trim();
  if (given) return given;
  const slug = name
    .toUpperCase()
    .replace(/[^A-ZА-Я0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  const prefix = kind === "METAL" ? "MET" : kind === "PAINT" ? "PAINT" : "HW";
  return `${prefix}-${slug || "ITEM"}`;
}

function decodeCsv(buffer: Buffer) {
  const utf8 = buffer.toString("utf8");
  if (!utf8.includes("\uFFFD")) return utf8.replace(/^\uFEFF/, "");
  return new TextDecoder("windows-1251").decode(buffer).replace(/^\uFEFF/, "");
}

function detectDelimiter(text: string) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim()).slice(0, 30);
  const score = (delimiter: string) =>
    lines.reduce((sum, line) => sum + (line.split(delimiter).length - 1), 0);
  const commas = score(",");
  const semis = score(";");
  const tabs = score("\t");
  if (tabs > commas && tabs > semis) return "\t";
  return semis >= commas && semis > 0 ? ";" : ",";
}

function parseCsv(text: string): unknown[][] {
  const delimiter = detectDelimiter(text);
  const rows: unknown[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function sheetRows(buffer: Buffer, filename: string): unknown[][] {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseCsv(decodeCsv(buffer));
  }
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" }) as unknown[][];
}

export function parseReceiptTable(rows: unknown[][]): ParseReceiptResult {
  const headerRow = rows.findIndex((row) => looksLikeHeader(row));
  if (headerRow < 0) {
    throw new Error("Не найдены колонки наименования и количества");
  }
  const headers = rows[headerRow].map(norm);
  const nameIdx = headerIndex(headers, NAME_HEADERS);
  const qtyIdx = headerIndex(headers, QTY_HEADERS);
  const unitIdx = headerIndex(headers, UNIT_HEADERS);
  const priceIdx = headerIndex(headers, PRICE_HEADERS);
  const kindIdx = headerIndex(headers, KIND_HEADERS);
  const skuIdx = headerIndex(headers, SKU_HEADERS);

  const parsed: ParsedReceiptRow[] = [];
  const skipped: { rowNumber: number; reason: string }[] = [];

  for (let i = headerRow + 1; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    const rowNumber = i + 1;
    if (isSkipRow(row)) {
      if (row.some((c) => cellText(c))) skipped.push({ rowNumber, reason: "служебная или итоговая строка" });
      continue;
    }
    const name = cellText(row[nameIdx]);
    const qty = parseNumber(row[qtyIdx]);
    if (!name) {
      skipped.push({ rowNumber, reason: "нет наименования" });
      continue;
    }
    if (qty == null || qty <= 0) {
      skipped.push({ rowNumber, reason: "нет количества" });
      continue;
    }
    const kind = parseKind(kindIdx >= 0 ? row[kindIdx] : "");
    const sku = makeSku(name, kind, skuIdx >= 0 ? cellText(row[skuIdx]) : "");
    parsed.push({
      rowNumber,
      sku,
      name,
      qty,
      unit: (unitIdx >= 0 ? cellText(row[unitIdx]) : "") || "шт",
      price: priceIdx >= 0 ? parseNumber(row[priceIdx]) : null,
      kind,
    });
  }

  return { headerRow: headerRow + 1, rows: parsed, skipped };
}

export function parseReceiptFile(buffer: Buffer, filename: string): ParseReceiptResult {
  return parseReceiptTable(sheetRows(buffer, filename));
}

export function buildReceiptTemplateCsv() {
  return [
    "Артикул;Наименование;Количество;Ед. изм.;Цена;Категория",
    "HW-BOLT-M6-20;Болт М6×20;100;шт;4,5;Метизы",
    "HW-NUT-M6;Гайка М6;100;шт;1;Метизы",
  ].join("\n");
}

export function buildReceiptTemplateXlsx() {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Счёт на оплату", "", "", "", "", ""],
    ["Артикул", "Наименование", "Количество", "Ед. изм.", "Цена", "Категория"],
    ["HW-BOLT-M6-20", "Болт М6×20", 100, "шт", 4.5, "Метизы"],
    ["HW-NUT-M6", "Гайка М6", 100, "шт", 1, "Метизы"],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Приход");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
