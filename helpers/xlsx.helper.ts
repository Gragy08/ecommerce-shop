import zlib from "zlib";

const decodeXmlEntities = (str: string): string =>
  str
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

const normalizeHeaderToken = (s: string): string =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export const isXlsxBuffer = (buf: Buffer): boolean =>
  Buffer.isBuffer(buf) && buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;

const unzipEntries = (buf: Buffer): Record<string, Buffer> => {
  let eocd = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) {
    throw new Error("Invalid XLSX archive (missing EOCD)");
  }

  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);
  const entries: Record<string, Buffer> = {};
  let pos = cdOff;

  while (pos < cdOff + cdSize) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lhOff = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

    const lhNameLen = buf.readUInt16LE(lhOff + 26);
    const lhExtraLen = buf.readUInt16LE(lhOff + 28);
    const dataStart = lhOff + 30 + lhNameLen + lhExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      entries[name] = compressed;
    } else if (method === 8) {
      entries[name] = zlib.inflateRawSync(compressed);
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
};

const findFirstWorksheetPath = (entries: Record<string, Buffer>): string | null => {
  try {
    const wbXml = entries["xl/workbook.xml"]?.toString("utf8") || "";
    const relsXml = entries["xl/_rels/workbook.xml.rels"]?.toString("utf8") || "";
    const firstSheetMatch = wbXml.match(/<sheet\b[^>]*r:id="([^"]+)"/);
    if (firstSheetMatch && relsXml) {
      const rId = firstSheetMatch[1];
      const relRe = /<Relationship\b([^>]+)\/?>/g;
      let rm: RegExpExecArray | null;
      while ((rm = relRe.exec(relsXml))) {
        const attrs = rm[1];
        const idMatch = attrs.match(/Id="([^"]+)"/);
        const targetMatch = attrs.match(/Target="([^"]+)"/);
        if (idMatch && idMatch[1] === rId && targetMatch) {
          const target = targetMatch[1].replace(/^\/+/, "");
          const full = target.startsWith("xl/") ? target : `xl/${target}`;
          if (entries[full]) return full;
        }
      }
    }
  } catch (_e) {
    // fallback below
  }

  const fallback = Object.keys(entries)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort()[0];
  return fallback || null;
};

const formatCellValue = (rawVal: string, cellType: string): string => {
  const cleaned = rawVal.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cellType && /^\d+(\.\d+)?[eE]\+\d+$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num.toFixed(0);
  }
  return cleaned;
};

export const parseXlsxRows = (buf: Buffer): Record<string, string>[] => {
  const entries = unzipEntries(buf);

  const sharedStrings: string[] = [];
  if (entries["xl/sharedStrings.xml"]) {
    const ssXml = entries["xl/sharedStrings.xml"].toString("utf8");
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRe.exec(ssXml))) {
      const parts: string[] = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(m[1]))) {
        parts.push(tm[1]);
      }
      sharedStrings.push(decodeXmlEntities(parts.join("")));
    }
  }

  const sheetPath = findFirstWorksheetPath(entries);
  if (!sheetPath || !entries[sheetPath]) return [];

  const sheetXml = entries[sheetPath].toString("utf8");
  const rawRows: { rowNum: number; cells: Record<string, string> }[] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm: RegExpExecArray | null;
  let fallbackRowNum = 0;

  while ((rm = rowRe.exec(sheetXml))) {
    fallbackRowNum += 1;
    const rowTagMatch = rm[0].match(/<row\b[^>]*r="(\d+)"/);
    const rowNum = rowTagMatch ? Number(rowTagMatch[1]) : fallbackRowNum;
    const cells: Record<string, string> = {};
    const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm: RegExpExecArray | null;

    while ((cm = cRe.exec(rm[1]))) {
      const attrs = cm[1];
      const body = cm[2] || "";
      const refMatch = attrs.match(/r="([A-Z]+)\d+"/);
      if (!refMatch) continue;
      const col = refMatch[1];
      const typeMatch = attrs.match(/t="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "";

      let val = "";
      if (cellType === "s") {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        if (vMatch) val = sharedStrings[Number(vMatch[1])] ?? "";
      } else if (cellType === "inlineStr") {
        const parts: string[] = [];
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(body))) parts.push(tm[1]);
        val = decodeXmlEntities(parts.join(""));
      } else {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        if (vMatch) val = decodeXmlEntities(vMatch[1]);
      }

      const formatted = formatCellValue(val, cellType);
      if (formatted !== "") {
        cells[col] = formatted;
      }
    }

    if (Object.keys(cells).length > 0) {
      rawRows.push({ rowNum, cells });
    }
  }

  if (rawRows.length === 0) return [];

  const headerKeywords = [
    "imei",
    "soimei",
    "serial",
    "model",
    "sku",
    "masku",
    "sanpham",
    "tensanpham",
    "nhaphanphoi",
    "nhacungcap",
    "soluong",
    "gianhap"
  ];

  let headerIdx = 0;
  const scanLimit = Math.min(10, rawRows.length);
  for (let i = 0; i < scanLimit; i++) {
    const tokens = Object.values(rawRows[i].cells).map(normalizeHeaderToken);
    const hits = tokens.filter((t) => headerKeywords.some((kw) => t === kw || t.includes(kw))).length;
    if (hits >= 1) {
      headerIdx = i;
      break;
    }
  }

  const headerMap = rawRows[headerIdx].cells;
  const dataRows: Record<string, string>[] = [];

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const rowObj: Record<string, string> = {};
    let hasAnyValue = false;
    for (const [col, headerName] of Object.entries(headerMap)) {
      const val = rawRows[i].cells[col] ?? "";
      rowObj[headerName] = val;
      if (val !== "") hasAnyValue = true;
    }
    if (hasAnyValue) {
      dataRows.push(rowObj);
    }
  }

  return dataRows;
};
