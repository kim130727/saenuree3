from __future__ import annotations

import csv
import hashlib
import io
import re
import zipfile
from xml.etree import ElementTree as ET

from django.db import transaction

from workspace.models import Church
from workspace.services import record_audit

from .models import BudgetDirection, BudgetImportBatch, BudgetImportRow, FiscalYear

MAX_BUDGET_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_XLSX_UNCOMPRESSED_BYTES = 30 * 1024 * 1024  # 30 MB
EXCEL_ERROR_TOKENS = {"#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NUM!", "#NULL!"}
SUBTOTAL_KEYWORDS = ("총계", "소계", "합계", "차액", "total", "subtotal")
_CELL_REF_RE = re.compile(r"^([A-Z]+)(\d+)$")


def safe_csv_cell(value) -> str:
    """Excel 수식 주입(Formula Injection)을 방지한다."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def _col_letters_to_index(letters: str) -> int:
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def _parse_int_amount(raw: str) -> tuple[int | None, bool]:
    """
    빈값(None)과 0을 엄격히 구분한다.
    오류 토큰이면 (None, True)를 반환한다.
    """
    text = (raw or "").strip()
    if not text:
        return None, False
    if text.upper() in EXCEL_ERROR_TOKENS or text.startswith("#"):
        return None, True
    cleaned = text.replace(",", "").replace("원", "").replace(" ", "")
    try:
        val = float(cleaned)
        return int(round(val)), False
    except ValueError:
        return None, False


def _detect_direction(sheet_name: str, category: str, direction_col: str) -> str:
    hint = f"{direction_col} {sheet_name} {category}".lower()
    if "수입" in hint or "income" in hint or "헌금수입" in hint:
        return BudgetDirection.INCOME
    return BudgetDirection.EXPENSE


def _is_subtotal_row(category: str, item: str) -> bool:
    combined = f"{category} {item}".lower()
    return any(k in combined for k in SUBTOTAL_KEYWORDS)


def _extract_xlsx_sheets(raw_bytes: bytes) -> list[tuple[str, list[dict]]]:
    """
    매크로/외부링크 실행 없이 XML만 읽어 시트별 행/셀/수식/오류/병합셀을 추출한다.
    """
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    rel_ns = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        total_size = sum(info.file_size for info in zf.infolist())
        if total_size > MAX_XLSX_UNCOMPRESSED_BYTES:
            raise ValueError("압축 해제된 엑셀 크기가 허용 한도를 초과했습니다.")

        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(f".//{ns}si"):
                shared_strings.append("".join(t.text or "" for t in si.findall(f".//{ns}t")))

        # 워크북 시트 이름 매핑
        sheet_entries: list[tuple[str, str]] = []
        if "xl/workbook.xml" in zf.namelist() and "xl/_rels/workbook.xml.rels" in zf.namelist():
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            rid_to_target = {
                rel.attrib.get("Id", ""): rel.attrib.get("Target", "")
                for rel in rels_root
            }
            for sheet_el in wb_root.findall(f".//{ns}sheets/{ns}sheet"):
                name = sheet_el.attrib.get("name", "Sheet1")
                rid = sheet_el.attrib.get(f"{rel_ns}id", "")
                target = rid_to_target.get(rid, "").lstrip("/")
                if not target.startswith("xl/"):
                    target = f"xl/{target}"
                if target in zf.namelist():
                    sheet_entries.append((name, target))
        if not sheet_entries:
            for name in sorted(zf.namelist()):
                if name.startswith("xl/worksheets/sheet") and name.endswith(".xml"):
                    sheet_entries.append((name.rsplit("/", 1)[-1].replace(".xml", ""), name))

        results: list[tuple[str, list[dict]]] = []
        for sheet_name, target in sheet_entries:
            root = ET.fromstring(zf.read(target))

            # 병합 셀 맵 (row, col) -> (start_row, start_col)
            merge_origin: dict[tuple[int, int], tuple[int, int]] = {}
            for mc in root.findall(f".//{ns}mergeCells/{ns}mergeCell"):
                ref = mc.attrib.get("ref", "")
                if ":" not in ref:
                    continue
                start_ref, end_ref = ref.split(":", 1)
                m1 = _CELL_REF_RE.match(start_ref)
                m2 = _CELL_REF_RE.match(end_ref)
                if not m1 or not m2:
                    continue
                c1, r1 = _col_letters_to_index(m1.group(1)), int(m1.group(2))
                c2, r2 = _col_letters_to_index(m2.group(1)), int(m2.group(2))
                for rr in range(r1, r2 + 1):
                    for cc in range(c1, c2 + 1):
                        merge_origin[(rr, cc)] = (r1, c1)

            cell_map: dict[tuple[int, int], dict] = {}
            row_indices: list[int] = []
            for row_el in root.findall(f".//{ns}sheetData/{ns}row"):
                r_idx = int(row_el.attrib.get("r") or (len(row_indices) + 1))
                row_indices.append(r_idx)
                for c_el in row_el.findall(f"{ns}c"):
                    ref = c_el.attrib.get("r", "")
                    m = _CELL_REF_RE.match(ref)
                    if not m:
                        continue
                    c_idx = _col_letters_to_index(m.group(1))
                    ctype = c_el.attrib.get("t", "")
                    f_el = c_el.find(f"{ns}f")
                    v_el = c_el.find(f"{ns}v")
                    is_el = c_el.find(f"{ns}is")

                    formula = (f_el.text or "").strip() if f_el is not None else ""
                    if ctype == "s" and v_el is not None and (v_el.text or "").isdigit():
                        s_idx = int(v_el.text)
                        val = shared_strings[s_idx] if s_idx < len(shared_strings) else ""
                    elif ctype == "inlineStr" and is_el is not None:
                        val = "".join(t.text or "" for t in is_el.findall(f".//{ns}t"))
                    elif v_el is not None and v_el.text is not None:
                        val = v_el.text
                    else:
                        val = ""

                    is_err = (ctype == "e") or (val.strip().upper() in EXCEL_ERROR_TOKENS)
                    cell_map[(r_idx, c_idx)] = {
                        "ref": ref,
                        "value": val,
                        "formula": formula,
                        "is_error": is_err,
                    }

            rows_out: list[dict] = []
            for r_idx in row_indices:
                row_cells: dict[int, dict] = {}
                max_col = max((c for (r, c) in cell_map if r == r_idx), default=-1)
                for c_idx in range(max_col + 1):
                    cell = cell_map.get((r_idx, c_idx))
                    if (cell is None or not cell["value"]) and (r_idx, c_idx) in merge_origin:
                        orig = cell_map.get(merge_origin[(r_idx, c_idx)])
                        if orig:
                            cell = {**orig, "ref": f"R{r_idx}C{c_idx + 1}"}
                    if cell:
                        row_cells[c_idx] = cell
                if any((c.get("value") or "").strip() for c in row_cells.values()):
                    rows_out.append({"row_index": r_idx, "cells": row_cells})
            results.append((sheet_name, rows_out))
        return results


def _extract_csv_sheet(raw_bytes: bytes) -> list[tuple[str, list[dict]]]:
    try:
        decoded = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        decoded = raw_bytes.decode("cp949", errors="replace")

    rows_out: list[dict] = []
    for r_idx, row in enumerate(csv.reader(io.StringIO(decoded)), start=1):
        if not any((c or "").strip() for c in row):
            continue
        cells: dict[int, dict] = {}
        for c_idx, val in enumerate(row):
            text = (val or "").strip()
            col_letter = chr(ord("A") + (c_idx % 26))
            cells[c_idx] = {
                "ref": f"{col_letter}{r_idx}",
                "value": text,
                "formula": text if text.startswith("=") else "",
                "is_error": text.upper() in EXCEL_ERROR_TOKENS,
            }
        rows_out.append({"row_index": r_idx, "cells": cells})
    return [("CSV", rows_out)]


@transaction.atomic
def stage_budget_import(
    *,
    actor,
    church: Church,
    fiscal_year: FiscalYear,
    filename: str,
    raw_bytes: bytes,
    request=None,
) -> BudgetImportBatch:
    if len(raw_bytes) > MAX_BUDGET_FILE_BYTES:
        raise ValueError("예산 업로드 파일은 최대 10MB까지 허용됩니다.")

    file_hash = hashlib.sha256(raw_bytes).hexdigest()
    if BudgetImportBatch.objects.filter(
        church=church, fiscal_year=fiscal_year, file_sha256=file_hash
    ).exists():
        raise ValueError("동일한 해시의 예산 파일이 이미 업로드되어 있습니다(중복 업로드 차단).")

    lower = filename.lower()
    if lower.endswith(".xlsx"):
        sheets = _extract_xlsx_sheets(raw_bytes)
    elif lower.endswith(".csv"):
        sheets = _extract_csv_sheet(raw_bytes)
    else:
        raise ValueError("예산 가져오기는 .xlsx 또는 .csv 파일만 지원합니다.")

    batch = BudgetImportBatch.objects.create(
        church=church,
        fiscal_year=fiscal_year,
        filename=filename,
        file_sha256=file_hash,
        status=BudgetImportBatch.Status.STAGED,
        uploaded_by=actor,
    )

    recalculated_income = 0
    recalculated_expense = 0
    reported_subtotals: dict[str, int] = {}
    formula_error_count = 0
    discrepancy_count = 0
    staged_rows = 0

    for sheet_name, sheet_rows in sheets:
        if len(sheet_rows) < 2:
            continue
        # 헤더 행 탐색: 기본 첫 행을 헤더로 간주
        header_cells = sheet_rows[0]["cells"]
        headers = {idx: (cell["value"] or "").strip().lower() for idx, cell in header_cells.items()}

        def _find_col(keywords: tuple[str, ...], fallback: int) -> int:
            for idx, h in headers.items():
                if any(k in h for k in keywords):
                    return idx
            return fallback

        dir_col = _find_col(("구분", "방향", "direction"), -1)
        cat_col = _find_col(("분류", "부서", "위원회", "category"), 0)
        item_col = _find_col(("항목", "계정", "세부", "item"), 1)
        amt_col = _find_col(("예산", "금액", "편성", "amount"), 2)
        note_col = _find_col(("근거", "비고", "산정", "note"), 3)

        last_category = ""
        for r in sheet_rows[1:]:
            cells = r["cells"]
            row_idx = r["row_index"]
            dir_text = (cells.get(dir_col, {}).get("value") or "").strip() if dir_col >= 0 else ""
            cat_text = (cells.get(cat_col, {}).get("value") or "").strip() or last_category
            if (cells.get(cat_col, {}).get("value") or "").strip():
                last_category = cat_text
            item_text = (cells.get(item_col, {}).get("value") or "").strip()
            amt_cell = cells.get(amt_col, {})
            amt_raw = (amt_cell.get("value") or "").strip()
            formula_text = (amt_cell.get("formula") or "").strip()
            note_text = (cells.get(note_col, {}).get("value") or "").strip()

            # 행 내 어떤 셀이라도 수식 오류(#REF! 등)가 있는지 확인
            any_err = bool(amt_cell.get("is_error")) or any(
                bool(c.get("is_error")) for c in cells.values()
            )
            amount, amt_is_err = _parse_int_amount(amt_raw)
            has_err = any_err or amt_is_err

            direction = _detect_direction(sheet_name, cat_text, dir_text)
            is_sub = _is_subtotal_row(cat_text, item_text)
            discrepancy_note = ""

            if has_err:
                formula_error_count += 1
                discrepancy_count += 1
                discrepancy_note = f"수식 오류 감지({amt_raw or 'ERROR'}): 0으로 대체하지 않고 검토 보류"
            elif not item_text and not is_sub:
                discrepancy_count += 1
                discrepancy_note = "항목명이 비어 있습니다."

            if is_sub and amount is not None:
                reported_subtotals[f"{sheet_name}:{item_text or cat_text}"] = amount
            elif not is_sub and amount is not None and not has_err:
                if direction == BudgetDirection.INCOME:
                    recalculated_income += amount
                else:
                    recalculated_expense += amount

            BudgetImportRow.objects.create(
                batch=batch,
                sheet_name=sheet_name,
                cell_ref=amt_cell.get("ref", f"R{row_idx}"),
                row_index=row_idx,
                direction=direction,
                category_name=cat_text[:120],
                item_name=item_text[:150],
                raw_text=note_text or amt_raw,
                stored_amount=amount,
                formula_text=formula_text[:300],
                has_formula_error=has_err,
                is_subtotal=is_sub,
                discrepancy_note=discrepancy_note,
            )
            staged_rows += 1

    batch.summary_json = {
        "staged_rows": staged_rows,
        "recalculated_income": recalculated_income,
        "recalculated_expense": recalculated_expense,
        "recalculated_balance": recalculated_income - recalculated_expense,
        "reported_subtotals": reported_subtotals,
        "formula_error_count": formula_error_count,
        "discrepancy_count": discrepancy_count,
    }
    batch.save(update_fields=["summary_json"])
    record_audit(
        actor=actor,
        action="ERP_BUDGET_IMPORT_STAGE",
        target_type="BudgetImportBatch",
        target_id=str(batch.id),
        request=request,
        metadata={"filename": filename, "fiscal_year": fiscal_year.year, "summary": batch.summary_json},
    )
    return batch
