/**
 * Hanabok Office — 다중 문서 형식 템플릿 데이터 바인딩 엔진 (Phase 5)
 *
 * 지원 바인딩 대상:
 * - HWP/HWPX: 누름틀 (`hwp_field`) -> `@rhwp/editor` hwpctrl PutFieldText 연동
 * - DOCX: Content Control 태그/매핑 (`docx_content_control`) -> `docx` 동적 생성 후 BetterOffice DOCX 편집
 * - XLSX: Named Range / 셀 주소 (`xlsx_named_range`, `xlsx_cell`) -> `exceljs` Defined Names & 셀 기록 후 BetterOffice XLSX 편집
 * - PPTX: 슬라이드 플레이스홀더 (`pptx_placeholder`) -> `pptxgenjs` 동적 생성 후 BetterOffice PPTX 편집
 * - HTML/MD: 전자주보·공지 슬롯 (`html_slot`)
 */

import type { TemplateSchemaJson } from "../../types/workspace";

export type TemplateBindingKind =
  | "hwp_field"
  | "docx_content_control"
  | "xlsx_named_range"
  | "xlsx_cell"
  | "pptx_placeholder"
  | "html_slot";

export interface TemplateFieldBindingSpec {
  target: string;
  kind?: string;
  format?: string;
}

export function defaultBindingKindForDocType(docType: string): TemplateBindingKind {
  switch (docType.toUpperCase()) {
    case "DOCX":
      return "docx_content_control";
    case "XLSX":
      return "xlsx_named_range";
    case "PPTX":
      return "pptx_placeholder";
    case "HTML":
    case "MD":
    case "TXT":
      return "html_slot";
    case "HWP":
    case "HWPX":
    default:
      return "hwp_field";
  }
}

export function bindingKindLabel(kind?: string): string {
  switch (kind) {
    case "docx_content_control":
      return "DOCX Content Control";
    case "xlsx_named_range":
      return "XLSX Named Range";
    case "xlsx_cell":
      return "XLSX 셀 주소";
    case "pptx_placeholder":
      return "PPTX 플레이스홀더";
    case "html_slot":
      return "HTML/MD 슬롯";
    case "hwp_field":
    default:
      return "HWP 누름틀";
  }
}

export function bindingPlaceholderForDocType(docType: string): string {
  switch (docType.toUpperCase()) {
    case "DOCX":
      return "Content Control 태그 (예: cc_event_name)";
    case "XLSX":
      return "Named Range 또는 셀 (예: BudgetTotal 또는 B4)";
    case "PPTX":
      return "슬라이드 플레이스홀더 (예: slide1_title)";
    case "HTML":
    case "MD":
      return "슬롯 키 (예: {{event_name}})";
    default:
      return "한글 누름틀 이름 (예: 행사명)";
  }
}

export function formatBoundValue(value: unknown, format?: string): string {
  if (value === null || value === undefined) return "";
  if (format === "currency_krw") {
    const num = Number(value);
    if (!Number.isNaN(num)) {
      return `${num.toLocaleString("ko-KR")}원`;
    }
  }
  return String(value);
}

export function resolveFieldBindings(
  dataJson: Record<string, unknown>,
  bindingsJson: Record<string, TemplateFieldBindingSpec>
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, spec] of Object.entries(bindingsJson || {})) {
    if (!spec?.target) continue;
    if (dataJson[key] === undefined || dataJson[key] === null) continue;
    result[spec.target] = formatBoundValue(dataJson[key], spec.format);
  }
  return result;
}

interface BuildBoundParams {
  docType: string;
  templateName: string;
  documentTitle: string;
  churchName: string;
  schemaJson: TemplateSchemaJson;
  bindingsJson: Record<string, TemplateFieldBindingSpec>;
  dataJson: Record<string, unknown>;
}

/**
 * 템플릿 입력값(dataJson)과 바인딩 규칙(bindingsJson)을 실제 오피스 바이너리(DOCX/XLSX/PPTX)로 합성한다.
 * 무거운 패키지는 해당 형식이 호출될 때만 동적 import()로 로드한다.
 */
export async function buildBoundOfficeBinary(
  params: BuildBoundParams
): Promise<{ bytes?: Uint8Array; textContent?: string }> {
  const upperType = params.docType.toUpperCase();
  const rows = Object.entries(params.schemaJson.properties || {}).map(([key, prop]) => {
    const binding = params.bindingsJson?.[key];
    const formatted = formatBoundValue(params.dataJson[key], binding?.format);
    return {
      key,
      label: prop.title || key,
      target: binding?.target || key,
      kind: binding?.kind || defaultBindingKindForDocType(upperType),
      rawValue: params.dataJson[key],
      formattedValue: formatted || "-",
    };
  });

  if (upperType === "DOCX") {
    const { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } =
      await import("docx");

    const tableRows = [
      new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            width: { size: 28, type: WidthType.PERCENTAGE },
            children: [new Paragraph({ children: [new TextRun({ text: "항목", bold: true })] })],
          }),
          new TableCell({
            width: { size: 22, type: WidthType.PERCENTAGE },
            children: [
              new Paragraph({ children: [new TextRun({ text: "Content Control 태그", bold: true })] }),
            ],
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            children: [new Paragraph({ children: [new TextRun({ text: "입력값", bold: true })] })],
          }),
        ],
      }),
      ...rows.map(
        (row) =>
          new TableRow({
            children: [
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: row.label, bold: true })] })],
              }),
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: row.target, italics: true })] })],
              }),
              new TableCell({
                children: [new Paragraph(row.formattedValue)],
              }),
            ],
          })
      ),
    ];

    const doc = new Document({
      title: params.documentTitle,
      creator: params.churchName,
      sections: [
        {
          children: [
            new Paragraph({
              text: `${params.churchName} — ${params.templateName}`,
              heading: HeadingLevel.HEADING_1,
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "문서 제목: ", bold: true }),
                new TextRun({ text: params.documentTitle }),
              ],
            }),
            new Paragraph({ text: "" }),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: tableRows,
            }),
          ],
        },
      ],
    });

    const blob = await Packer.toBlob(doc);
    return { bytes: new Uint8Array(await blob.arrayBuffer()) };
  }

  if (upperType === "XLSX") {
    const ExcelJS = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    workbook.creator = params.churchName;
    const sheet = workbook.addWorksheet("템플릿 데이터");

    sheet.getCell("A1").value = `${params.churchName} — ${params.templateName}`;
    sheet.getCell("A1").font = { bold: true, size: 13 };
    sheet.getCell("A2").value = "항목";
    sheet.getCell("B2").value = "입력값";
    sheet.getCell("C2").value = "바인딩 (Named Range / 셀)";
    sheet.getRow(2).font = { bold: true };
    sheet.columns = [{ width: 24 }, { width: 32 }, { width: 26 }];

    const cellRefPattern = /^[A-Z]{1,3}[1-9][0-9]*$/i;
    rows.forEach((row, idx) => {
      const rowNum = idx + 3;
      const isDirectCell = row.kind === "xlsx_cell" || cellRefPattern.test(row.target);
      const numericVal =
        typeof row.rawValue === "number" ? row.rawValue : undefined;

      if (isDirectCell && cellRefPattern.test(row.target)) {
        const ref = row.target.toUpperCase();
        sheet.getCell(ref).value = numericVal ?? row.formattedValue;
        sheet.getCell(`A${rowNum}`).value = row.label;
        sheet.getCell(`B${rowNum}`).value = numericVal ?? row.formattedValue;
        sheet.getCell(`C${rowNum}`).value = `셀 주소: ${ref}`;
      } else {
        sheet.getCell(`A${rowNum}`).value = row.label;
        const valCell = sheet.getCell(`B${rowNum}`);
        valCell.value = numericVal ?? row.formattedValue;
        sheet.getCell(`C${rowNum}`).value = `Named Range: ${row.target}`;

        // 유효한 Excel Defined Name 규칙(문자/밑줄 시작, 영숫자·밑줄)을 만족하면 실제 Named Range 등록
        const safeName = row.target.replace(/[^A-Za-z0-9_]/g, "_");
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(safeName)) {
          try {
            workbook.definedNames.add(`'템플릿 데이터'!$B$${rowNum}`, safeName);
          } catch {
            // 중복/예약어 이름은 셀 값만 유지
          }
        }
      }
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return { bytes: new Uint8Array(buffer as ArrayBuffer) };
  }

  if (upperType === "PPTX") {
    const PptxGenJS = (await import("pptxgenjs")).default;
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_16x9";
    pptx.title = params.documentTitle;
    pptx.author = params.churchName;

    const titleSlide = pptx.addSlide();
    titleSlide.background = { color: "1E1B4B" };
    titleSlide.addText(params.documentTitle, {
      x: 0.7,
      y: 1.8,
      w: 8.6,
      h: 1.2,
      fontSize: 32,
      bold: true,
      color: "FFFFFF",
    });
    titleSlide.addText(`${params.churchName} · ${params.templateName}`, {
      x: 0.7,
      y: 3.1,
      w: 8.6,
      h: 0.6,
      fontSize: 16,
      color: "C7D2FE",
    });

    const contentSlide = pptx.addSlide();
    contentSlide.addText("템플릿 구조화 데이터 요약", {
      x: 0.6,
      y: 0.4,
      w: 8.8,
      h: 0.6,
      fontSize: 22,
      bold: true,
      color: "1E293B",
    });
    const bodyLines = rows.map((r) => `• ${r.label} [${r.target}]: ${r.formattedValue}`).join("\n");
    contentSlide.addText(bodyLines || "입력 항목 없음", {
      x: 0.7,
      y: 1.2,
      w: 8.6,
      h: 3.8,
      fontSize: 15,
      color: "334155",
      valign: "top",
    });

    const out = (await pptx.write({ outputType: "arraybuffer" })) as ArrayBuffer;
    return { bytes: new Uint8Array(out) };
  }

  if (upperType === "HTML") {
    const itemsHtml = rows
      .map(
        (r) =>
          `<tr><th style="text-align:left;padding:8px;border:1px solid #e2e8f0;background:#f8fafc;">${r.label}</th><td style="padding:8px;border:1px solid #e2e8f0;">${r.formattedValue}</td></tr>`
      )
      .join("");
    return {
      textContent: `<article style="max-width:680px;margin:0 auto;font-family:sans-serif;line-height:1.6;">
  <h1>${params.documentTitle}</h1>
  <p style="color:#64748b;">${params.churchName} · ${params.templateName}</p>
  <table style="width:100%;border-collapse:collapse;margin-top:16px;">${itemsHtml}</table>
</article>`,
    };
  }

  // MD / TXT / HWPX(메타 텍스트 백업)
  const mdLines = [
    `# ${params.documentTitle}`,
    "",
    `> ${params.churchName} · ${params.templateName}`,
    "",
    ...rows.map((r) => `- **${r.label}** (\`${r.target}\`): ${r.formattedValue}`),
  ];
  return { textContent: mdLines.join("\n") };
}
