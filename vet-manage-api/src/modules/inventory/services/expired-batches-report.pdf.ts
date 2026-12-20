export type ExpiredBatchReportRow = {
  productName: string;
  categoryName: string;
  batchCode: string;
  expirationDate: string;
  expiredUnits: number;
};

export type ExpiredBatchReportPdfInput = {
  companyName: string;
  generatedAt: string;
  managerName: string;
  rows: readonly ExpiredBatchReportRow[];
};

const PAGE_WIDTH = 842;
const PAGE_HEIGHT = 595;
const MARGIN = 36;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const COLORS = {
  navy: [0.09, 0.18, 0.32] as const,
  blue: [0.13, 0.32, 0.55] as const,
  teal: [0.12, 0.62, 0.62] as const,
  ink: [0.12, 0.16, 0.22] as const,
  muted: [0.38, 0.44, 0.52] as const,
  light: [0.94, 0.96, 0.98] as const,
  line: [0.84, 0.87, 0.91] as const,
  white: [1, 1, 1] as const,
  paleRed: [1, 0.92, 0.91] as const,
  red: [0.67, 0.16, 0.16] as const,
  paleTeal: [0.88, 0.96, 0.95] as const,
} as const;
const TABLE_COLUMNS = [
  { title: 'Producto', x: 36, width: 245, key: 'productName' },
  { title: 'Categoría', x: 281, width: 130, key: 'categoryName' },
  { title: 'Código del lote', x: 411, width: 155, key: 'batchCode' },
  { title: 'Fecha de caducidad', x: 566, width: 125, key: 'expirationDate' },
  { title: 'Unidades caducadas', x: 691, width: 115, key: 'expiredUnits' },
] as const;

const WIN_ANSI_SPECIALS: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
  0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
  0x017e: 0x9e, 0x0178: 0x9f,
};

function encodeWinAnsiHex(value: string) {
  return Array.from(value)
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0x3f;
      const byte = WIN_ANSI_SPECIALS[codePoint] ?? (codePoint <= 0xff ? codePoint : 0x3f);
      return byte.toString(16).padStart(2, '0');
    })
    .join('')
    .toUpperCase();
}

function rgb(color: readonly number[]) {
  return color.map((component) => component.toFixed(3)).join(' ');
}

function text(value: string, x: number, y: number, size = 9, bold = false, color: readonly number[] = COLORS.ink) {
  return `${rgb(color)} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm <${encodeWinAnsiHex(value)}> Tj ET\n`;
}

function fillRect(x: number, y: number, width: number, height: number, color: readonly number[]) {
  return `q ${rgb(color)} rg ${x} ${y} ${width} ${height} re f Q\n`;
}

function line(x1: number, y1: number, x2: number, y2: number, color: readonly number[] = COLORS.line) {
  return `q ${rgb(color)} RG 0.6 w ${x1} ${y1} m ${x2} ${y2} l S Q\n`;
}

function wrap(value: string, maxCharacters: number): string[] {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const result: string[] = [];
  let current = '';

  for (const word of words.length > 0 ? words : ['']) {
    if (word.length > maxCharacters) {
      if (current) result.push(current);
      current = '';
      for (let index = 0; index < word.length; index += maxCharacters) {
        const piece = word.slice(index, index + maxCharacters);
        if (piece.length === maxCharacters) result.push(piece);
        else current = piece;
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxCharacters) {
      result.push(current);
      current = word;
    } else current = candidate;
  }

  if (current || result.length === 0) result.push(current);
  return result;
}

export function createExpiredBatchesPdf(input: ExpiredBatchReportPdfInput): Buffer {
  const pages: string[][] = [];
  let commands: string[] = [];
  let y = 0;
  const totalUnits = input.rows.reduce((total, row) => total + row.expiredUnits, 0);

  const startPage = (continuation: boolean) => {
    commands = [];
    pages.push(commands);
    commands.push(fillRect(0, PAGE_HEIGHT - 103, PAGE_WIDTH, 103, COLORS.navy));
    commands.push(fillRect(0, PAGE_HEIGHT - 103, 10, 103, COLORS.teal));
    commands.push(text(input.companyName, MARGIN, 566, 9, true, COLORS.teal));
    commands.push(text(continuation ? 'Reporte de lotes caducados · continuación' : 'Reporte de lotes caducados', MARGIN, 540, 19, true, COLORS.white));
    commands.push(text('Inventario · Productos que requieren retiro de existencias', MARGIN, 520, 9, false, COLORS.white));
    commands.push(text('FECHA Y HORA DE GENERACIÓN', 530, 565, 7, true, COLORS.teal));
    commands.push(text(input.generatedAt, 530, 550, 9, false, COLORS.white));
    commands.push(text('GERENTE', 530, 532, 7, true, COLORS.teal));
    wrap(input.managerName, 47).slice(0, 2).forEach((part, index) => {
      commands.push(text(part, 530, 517 - index * 11, 8, false, COLORS.white));
    });

    if (!continuation) {
      commands.push(fillRect(MARGIN, 451, 234, 39, COLORS.light));
      commands.push(fillRect(282, 451, 234, 39, COLORS.paleTeal));
      commands.push(text('LOTES CADUCADOS', MARGIN + 12, 475, 7, true, COLORS.muted));
      commands.push(text(String(input.rows.length), MARGIN + 12, 459, 13, true, COLORS.navy));
      commands.push(text('UNIDADES POR RETIRAR', 294, 475, 7, true, COLORS.muted));
      commands.push(text(String(totalUnits), 294, 459, 13, true, COLORS.blue));
    }

    commands.push(text('Detalle de lotes incluidos', MARGIN, 432, 10, true, COLORS.navy));
    commands.push(text('Solo se muestran lotes caducados con unidades disponibles.', MARGIN, 418, 8, false, COLORS.muted));
    commands.push(fillRect(MARGIN, 389, CONTENT_WIDTH, 23, COLORS.blue));
    for (const column of TABLE_COLUMNS) {
      commands.push(text(column.title, column.x + 5, 397, 7, true, COLORS.white));
    }
    y = 378;
  };

  startPage(false);

  input.rows.forEach((row, rowIndex) => {
    const values = [row.productName, row.categoryName, row.batchCode, row.expirationDate, String(row.expiredUnits)];
    const wrapped = values.map((value, index) => wrap(value, Math.floor(TABLE_COLUMNS[index].width / 4.4)));
    const rowHeight = Math.max(20, Math.max(...wrapped.map((parts) => parts.length)) * 11 + 8);

    if (y - rowHeight < 105) {
      startPage(true);
    }

    const rowBottom = y - rowHeight + 3;
    if (rowIndex % 2 === 0) commands.push(fillRect(MARGIN, rowBottom, CONTENT_WIDTH, rowHeight, COLORS.light));
    commands.push(line(MARGIN, rowBottom, PAGE_WIDTH - MARGIN, rowBottom));
    wrapped.forEach((parts, columnIndex) => {
      parts.forEach((part, lineIndex) => {
        if (columnIndex === 4) return;
        const isExpiryDate = columnIndex === 3;
        commands.push(text(
          part,
          TABLE_COLUMNS[columnIndex].x + 5,
          y - lineIndex * 11,
          columnIndex === 0 ? 8.5 : 8,
          columnIndex === 0 || columnIndex === 2 || isExpiryDate,
          isExpiryDate ? COLORS.red : columnIndex === 1 ? COLORS.muted : COLORS.ink,
        ));
      });
    });
    commands.push(fillRect(TABLE_COLUMNS[4].x + 5, y - 12, 68, 16, COLORS.paleRed));
    commands.push(text(String(row.expiredUnits), TABLE_COLUMNS[4].x + 13, y - 8, 8, true, COLORS.red));
    y -= rowHeight;
    y -= 7;
  });

  if (y - 54 < 50) startPage(true);
  const totalsBottom = y - 54;
  commands.push(fillRect(MARGIN, totalsBottom, CONTENT_WIDTH, 46, COLORS.navy));
  commands.push(text('RESUMEN FINAL', MARGIN + 12, totalsBottom + 29, 7, true, COLORS.teal));
  commands.push(text(`Total de lotes caducados: ${input.rows.length}`, MARGIN + 12, totalsBottom + 12, 9, true, COLORS.white));
  commands.push(text(`Total de unidades caducadas: ${totalUnits}`, 420, totalsBottom + 12, 9, true, COLORS.white));

  pages.forEach((pageCommands, index) => {
    pageCommands.push(line(MARGIN, 38, PAGE_WIDTH - MARGIN, 38));
    pageCommands.push(text('VetManage · Reporte de inventario', MARGIN, 23, 7, false, COLORS.muted));
    pageCommands.push(text(`Página ${index + 1} de ${pages.length}`, PAGE_WIDTH - MARGIN - 82, 23, 7, false, COLORS.muted));
  });

  return assemblePdf(pages);
}

function assemblePdf(pages: readonly string[][]): Buffer {
  const pageObjectIds = pages.map((_, index) => 5 + index * 2);
  const objects: Buffer[] = [
    Buffer.alloc(0),
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii'),
    Buffer.from(`<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`, 'ascii'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'ascii'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>', 'ascii'),
  ];

  pages.forEach((pageCommands, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    const content = Buffer.from(pageCommands.join(''), 'ascii');
    objects[pageId] = Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
      'ascii',
    );
    objects[contentId] = Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'ascii'),
      content,
      Buffer.from('\nendstream', 'ascii'),
    ]);
  });

  const header = Buffer.from('%PDF-1.4\n', 'ascii');
  const chunks: Buffer[] = [header];
  const offsets = [0];
  let offset = header.length;

  for (let objectId = 1; objectId < objects.length; objectId += 1) {
    const object = Buffer.concat([
      Buffer.from(`${objectId} 0 obj\n`, 'ascii'),
      objects[objectId],
      Buffer.from('\nendobj\n', 'ascii'),
    ]);
    offsets.push(offset);
    chunks.push(object);
    offset += object.length;
  }

  const crossReferenceOffset = offset;
  const crossReference = [
    `xref\n0 ${objects.length}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map((item) => `${String(item).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF\n`,
  ].join('');
  chunks.push(Buffer.from(crossReference, 'ascii'));
  return Buffer.concat(chunks);
}
