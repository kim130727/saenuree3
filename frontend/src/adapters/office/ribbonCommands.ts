import type { DocxCommandArgs } from "@betteroffice/docx-react";
import type { XlsxCommandArgs } from "@betteroffice/xlsx-react";
import type { PptxCommandArgs } from "@betteroffice/pptx-react";

// Keep the payload paired with its SDK command, including commands that require null.
type Action<T> = {
  [K in keyof T]: [label: string, id: K, args: T[K], viewOnly?: true]
}[keyof T];

const shared = [
  ["굵게", "bold", null], ["기울임", "italic", null], ["취소선", "strikethrough", null],
  ["잘라내기", "cut", null], ["복사", "copy", null, true], ["붙여넣기", "paste", null],
] satisfies Action<DocxCommandArgs>[];

const view = [
  ["75%", "zoom", { scale: 0.75 }, true], ["100%", "zoom", { scale: 1 }, true],
  ["125%", "zoom", { scale: 1.25 }, true], ["150%", "zoom", { scale: 1.5 }, true],
] satisfies Action<DocxCommandArgs>[];

const docx = {
  서식: [...shared, ["밑줄", "underline", null], ["위 첨자", "superscript", null],
    ["아래 첨자", "subscript", null], ["서식 지우기", "clearFormatting", null],
    ["글머리 기호", "bulletList", null], ["번호 매기기", "numberedList", null],
    ["들여쓰기", "indent", null], ["내어쓰기", "outdent", null], ["단락 간격", "paragraphSpacingDialog", null]],
  삽입: [["링크", "insertLink", null], ["그림", "insertImage", null],
    ["표 3×3", "insertTable", {rows: 3, columns: 3}], ["목차", "insertTOC", null],
    ["페이지 나누기", "insertPageBreak", null], ["구역 나누기", "insertSectionBreakNextPage", null],
    ["페이지 설정", "pageSetup", null], ["워터마크", "watermark", null]],
  검토: [["메모", "commentsSidebar", null, true], ["이전 변경", "reviewPrevious", null, true],
    ["다음 변경", "reviewNext", null, true], ["변경 승인", "reviewAccept", null], ["변경 거부", "reviewReject", null]],
  보기: [["찾기", "find", null, true], ["바꾸기", "replace", null], ["표 눈금선", "tableGridlines", null, true],
    ...view, ["PDF / 인쇄", "print", null, true]],
} satisfies Record<string, Action<DocxCommandArgs>[]>;

const xlsx = {
  서식: [...shared, ["서식 복사", "paintFormat", null], ["숫자", "numberFormat", {value:"number"}],
    ["통화", "numberFormat", {value:"currency"}], ["백분율", "numberFormat", {value:"percent"}],
    ["날짜", "numberFormat", {value:"date"}], ["소수점 늘리기", "decimalPlaces", {direction:"increase"}],
    ["소수점 줄이기", "decimalPlaces", {direction:"decrease"}], ["자동 줄 바꿈", "textWrapping", {value:"wrap"}],
    ["모든 테두리", "borderPreset", {value:"all"}], ["병합", "merge", {value:"all"}], ["병합 해제", "merge", {value:"unmerge"}]],
  삽입: [["위에 행", "insertRows", {position:"above"}], ["아래에 행", "insertRows", {position:"below"}],
    ["왼쪽에 열", "insertColumns", {position:"left"}], ["오른쪽에 열", "insertColumns", {position:"right"}],
    ["시트 추가", "insertSheet", null], ["시트 이름 변경", "renameSheet", null],
    ["시트 왼쪽 이동", "moveSheet", {direction:"left"}], ["시트 오른쪽 이동", "moveSheet", {direction:"right"}]],
  검토: [["찾기 및 바꾸기", "findReplace", null, true], ["변경 제안", "proposalsPanel", null, true]],
  보기: [...view, ["PNG 내보내기", "exportPng", null, true], ["PDF / 인쇄", "print", null, true]],
} satisfies Record<string, Action<XlsxCommandArgs>[]>;

const pptx = {
  서식: [...shared, ["밑줄", "underline", null], ["글자 확대", "fontSizeStep", {direction:"increase"}],
    ["글자 축소", "fontSizeStep", {direction:"decrease"}], ["맨 앞으로", "zOrder", {value:"front"}],
    ["앞으로", "zOrder", {value:"forward"}], ["뒤로", "zOrder", {value:"backward"}], ["맨 뒤로", "zOrder", {value:"back"}]],
  삽입: [["새 슬라이드", "insertSlide", {}], ["슬라이드 복제", "duplicateSlide", null],
    ["선택", "tool", {value:"select"}], ["텍스트 상자", "tool", {value:"textBox"}],
    ["사각형", "tool", {value:"shape:rect"}], ["타원", "tool", {value:"shape:ellipse"}],
    ["그림", "insertImage", null], ["표 아래 행", "tableInsert", {kind:"row", position:"after"}],
    ["표 오른쪽 열", "tableInsert", {kind:"column", position:"after"}]],
  검토: [["변경 제안", "proposalsPanel", null, true]],
  보기: [["화면 맞춤", "zoom", {scale:"fit"}, true], ...view, ["PNG 내보내기", "exportPng", null, true]],
} satisfies Record<string, Action<PptxCommandArgs>[]>;

export const officeCommands = {
  "betteroffice-docx": docx,
  "betteroffice-xlsx": xlsx,
  "betteroffice-pptx": pptx,
};
export type CommandGroup = keyof typeof docx;
export type RibbonAction = Action<DocxCommandArgs> | Action<XlsxCommandArgs> | Action<PptxCommandArgs>;
