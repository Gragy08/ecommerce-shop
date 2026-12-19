// Pure zero-dependency ISO/IEC 15417 Code 128 (Auto B/C) SVG barcode generator
// Optimized for 203 DPI K80 thermal printers (BIXOLON SRP-330II) & 1D/2D scanners (Datamax M1400)

const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", // 0-9
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", // 10-19
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", // 20-29
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", // 30-39
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", // 40-49
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", // 50-59
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", // 60-69
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", // 70-79
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", // 80-89
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", // 90-99
  "114131", "311141", "411131", // 100 (CODE B), 101 (CODE A), 102 (FNC1)
  "211412", // 103 (START A)
  "211214", // 104 (START B)
  "211232", // 105 (START C)
  "2331112" // 106 (STOP)
];

const countLeadingDigits = (str: string, start: number): number => {
  let count = 0;
  for (let i = start; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 48 && code <= 57) count++;
    else break;
  }
  return count;
};

export const encodeCode128 = (rawInput: string): number[] => {
  // Sanitize to printable ASCII 32..126
  const text = String(rawInput || "")
    .trim()
    .replace(/[^\x20-\x7E]/g, "");
  if (!text) return [];

  const codes: number[] = [];
  let i = 0;
  const initDigits = countLeadingDigits(text, 0);
  let mode: "B" | "C" = initDigits >= 4 || (initDigits === text.length && initDigits >= 2) ? "C" : "B";
  codes.push(mode === "C" ? 105 : 104);

  while (i < text.length) {
    if (mode === "C") {
      const remDigits = countLeadingDigits(text, i);
      if (remDigits >= 2) {
        codes.push(parseInt(text.slice(i, i + 2), 10));
        i += 2;
      } else {
        codes.push(100); // Switch to Code B
        mode = "B";
      }
    } else {
      const remDigits = countLeadingDigits(text, i);
      if (remDigits >= 4 && (remDigits % 2 === 0 || i + remDigits < text.length)) {
        codes.push(99); // Switch to Code C
        mode = "C";
      } else if (remDigits >= 6) {
        // Odd number >= 6 digits at end: encode 1 digit in B then switch to C for even tail
        codes.push(text.charCodeAt(i) - 32);
        i += 1;
        codes.push(99);
        mode = "C";
      } else {
        codes.push(text.charCodeAt(i) - 32);
        i += 1;
      }
    }
  }

  let checksum = codes[0];
  for (let idx = 1; idx < codes.length; idx++) {
    checksum += codes[idx] * idx;
  }
  codes.push(checksum % 103);
  codes.push(106); // STOP
  return codes;
};

const escapeXml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const renderCode128Svg = (
  value: string,
  options?: {
    height?: number;
    quietZone?: number;
    showText?: boolean;
    fontSize?: number;
    maxWidthCss?: string;
  }
): string => {
  const cleanText = String(value || "").trim();
  const codes = encodeCode128(cleanText);
  if (codes.length === 0) return "";

  const barHeight = options?.height ?? 34;
  const quietZone = options?.quietZone ?? 10;
  const showText = options?.showText ?? true;
  const fontSize = options?.fontSize ?? 11;
  const maxWidthCss = options?.maxWidthCss ?? "100%";

  let cursorX = quietZone;
  const rects: string[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    if (!pattern) continue;
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        rects.push(`<rect x="${cursorX}" y="0" width="${width}" height="${barHeight}" fill="#000"/>`);
      }
      cursorX += width;
    }
  }

  const totalWidth = cursorX + quietZone;
  const textHeight = showText ? fontSize + 5 : 0;
  const totalHeight = barHeight + textHeight;

  const textEl = showText
    ? `<text x="${totalWidth / 2}" y="${barHeight + fontSize + 2}" text-anchor="middle" font-family="monospace" font-size="${fontSize}" font-weight="700" fill="#000">${escapeXml(cleanText)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" style="width:100%;max-width:${maxWidthCss};height:auto;display:block;margin:0 auto;background:#fff;" shape-rendering="crispEdges" role="img" aria-label="${escapeXml(cleanText)}"><rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="#fff"/>${rects.join("")}${textEl}</svg>`;
};
