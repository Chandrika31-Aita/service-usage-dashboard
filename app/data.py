"""Read-only dataset loading and dashboard calculations."""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any


DATA_PATH = Path(__file__).resolve().parent.parent / "service-usage.json"


class DatasetError(RuntimeError):
    """Raised when the source dataset cannot be loaded or has the wrong shape."""


def load_records() -> list[dict[str, Any]]:
    try:
        with DATA_PATH.open("r", encoding="utf-8") as source:
            records = json.load(source)
    except (OSError, json.JSONDecodeError) as exc:
        raise DatasetError(f"Could not read {DATA_PATH.name}: {exc}") from exc
    if not isinstance(records, list) or any(not isinstance(row, dict) for row in records):
        raise DatasetError(f"{DATA_PATH.name} must contain a JSON array of objects")
    return records


def _service_key(row: dict[str, Any]) -> str:
    value = row.get("service")
    return value.strip().lower() if isinstance(value, str) else ""


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def service_options(records: list[dict[str, Any]]) -> list[str]:
    return sorted({_service_key(row) for row in records if _service_key(row)})


def dashboard_data(records: list[dict[str, Any]], selected_service: str = "all") -> dict[str, Any]:
    selected = selected_service.strip().lower()
    if selected != "all" and selected not in service_options(records):
        raise ValueError(f"Unknown service: {selected_service}")
    rows = [row for row in records if selected == "all" or _service_key(row) == selected]

    requests = sum(row["requests"] for row in rows if _number(row.get("requests")) and row["requests"] >= 0)
    errors = sum(row["errors"] for row in rows if _number(row.get("errors")) and row["errors"] >= 0)
    valid_cost_rows = [row for row in rows if _number(row.get("cost_usd")) and row["cost_usd"] >= 0]
    valid_cost = round(sum(row["cost_usd"] for row in valid_cost_rows), 2)

    by_day_service: dict[tuple[str, str], list[Any]] = defaultdict(list)
    for row in rows:
        by_day_service[(str(row.get("date", "")), _service_key(row))].append(row.get("p95_ms"))

    latency = []
    for (date, service), values in sorted(by_day_service.items()):
        # If duplicate records exist, retain each observation; plotting coincident points
        # preserves source values and does not invent a combined percentile.
        for value in values:
            latency.append({"date": date, "service": service, "p95_ms": value if _number(value) and value >= 0 else None})

    warnings: list[dict[str, Any]] = []
    missing_p95 = [row for row in rows if row.get("p95_ms") is None]
    if missing_p95:
        warnings.append({"type": "missing_latency", "count": len(missing_p95), "message": f"{len(missing_p95)} record(s) have no P95 latency value."})
    # Missing fields are reported independently from invalid numeric values so that
    # an absent cost or identifier cannot disappear silently from the dashboard.
    fields_to_check = ("date", "service", "region", "requests", "errors", "cost_usd")
    missing_by_field = Counter(
        field for row in rows for field in fields_to_check
        if row.get(field) is None or row.get(field) == ""
    )
    if missing_by_field:
        detail = ", ".join(f"{field}: {count}" for field, count in sorted(missing_by_field.items()))
        warnings.append({"type": "missing_values", "count": sum(missing_by_field.values()), "message": f"Missing required values ({detail})."})
    negative_cost_rows = [row for row in rows if _number(row.get("cost_usd")) and row["cost_usd"] < 0]
    if negative_cost_rows:
        warnings.append({"type": "negative_cost", "count": len(negative_cost_rows), "message": f"{len(negative_cost_rows)} negative cost value(s) excluded from valid cost totals."})

    # Count exact duplicate objects within the current filter. Repeated rows are not
    # removed because that would change source-based totals without user consent.
    fingerprints = Counter(json.dumps(row, sort_keys=True, separators=(",", ":")) for row in rows)
    duplicate_excess = sum(count - 1 for count in fingerprints.values() if count > 1)
    if duplicate_excess:
        warnings.append({"type": "duplicate_records", "count": duplicate_excess, "message": f"{duplicate_excess} exact duplicate record(s) are present and remain included in totals."})

    casing_variants: dict[str, set[str]] = defaultdict(set)
    for row in rows:
        if isinstance(row.get("service"), str):
            casing_variants[_service_key(row)].add(row["service"].strip())
    inconsistent = [(key, names) for key, names in casing_variants.items() if len(names) > 1]
    if inconsistent:
        names = sorted({name for _, variants in inconsistent for name in variants})
        warnings.append({"type": "service_name_variants", "count": len(names), "message": "Service names differ only by capitalization: " + ", ".join(names) + ". They are grouped together in the filter."})

    def invalid_record(row: dict[str, Any]) -> bool:
        date_value = row.get("date")
        try:
            datetime.strptime(date_value, "%Y-%m-%d")
            date_invalid = False
        except (TypeError, ValueError):
            date_invalid = True
        identity_invalid = any(not isinstance(row.get(field), str) or not row[field].strip() for field in ("service", "region"))
        counts_invalid = any(not isinstance(row.get(field), int) or isinstance(row.get(field), bool) or row[field] < 0 for field in ("requests", "errors"))
        latency = row.get("p95_ms")
        latency_invalid = latency is not None and (not _number(latency) or latency < 0)
        cost = row.get("cost_usd")
        cost_invalid = cost is not None and (not _number(cost) or cost < 0)
        return date_invalid or identity_invalid or counts_invalid or latency_invalid or cost_invalid

    invalid_values = sum(1 for row in rows if invalid_record(row))
    if invalid_values:
        warnings.append({"type": "invalid_values", "count": invalid_values, "message": f"{invalid_values} record(s) contain values outside the expected numeric ranges."})

    return {
        "service": selected,
        "metrics": {
            "total_requests": requests,
            "total_errors": errors,
            "error_rate": errors / requests if requests else None,
            "valid_total_cost_usd": valid_cost,
            "cost_per_1000_requests_usd": round(valid_cost * 1000 / requests, 4) if requests else None,
            "records": len(rows),
        },
        "daily_p95": latency,
        "warnings": warnings,
        "date_range": {
            "start": min((str(row.get("date")) for row in rows if row.get("date")), default=None),
            "end": max((str(row.get("date")) for row in rows if row.get("date")), default=None),
        },
    }
