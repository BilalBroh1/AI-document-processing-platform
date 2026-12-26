import csv
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from statistics import mean

from .extraction import MODEL, extract

ROOT = Path(__file__).resolve().parents[1] / "samples"


def samples():
    with (ROOT / "labels.csv").open() as f:
        for row in csv.DictReader(f):
            file = ROOT / (row["number"] + ".txt")
            yield file.name, file.read_bytes(), row


def matches(key, a, b):
    if key in {"subtotal", "tax", "total"}:
        try:
            return Decimal(a) == Decimal(b)
        except InvalidOperation:
            return False
    return a.strip().casefold() == b.strip().casefold()


def evaluate():
    rows = []
    for name, data, truth in samples():
        result = extract(data, "text/plain")
        misses = [k for k, v in truth.items() if not matches(k, result["fields"][k], v)]
        rows.append(dict(name=name, misses=misses, **result))
    count = len(rows) * len(truth)
    return {
        "rows": rows,
        "model": MODEL,
        "created": datetime.now(UTC).isoformat(),
        "accuracy": 1 - sum(len(r["misses"]) for r in rows) / count,
        "ms": mean(r["ms"] for r in rows),
        "cost": sum(r["cost"] for r in rows),
    }
