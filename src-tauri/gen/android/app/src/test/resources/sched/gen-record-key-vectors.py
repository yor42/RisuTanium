# Generates record-key-vectors.json beside this file: the per-attempt outbox record key of a scheduled
# run, a lowercase RFC 9562 UUIDv5 over the UTF-8 name "<id>\n<slotKey>\n<slotAt>\n<attempt>".
#
# Namespace derivation (the value is the constant SchedRecordKey.NAMESPACE):
#   python -I -c "import uuid;print(uuid.uuid5(uuid.NAMESPACE_URL,'urn:risutanium:sched:record-key:v1'))"
#   -> bfea0ad8-3343-5ccf-81b4-63097c527e49
#
# Run (Python 3 standard library only):
#   python -I gen-record-key-vectors.py <output-path>
# Without an argument the file is written next to this script.
import json
import os
import sys
import uuid

LABEL = "urn:risutanium:sched:record-key:v1"
NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, LABEL)

# (id, slotKey, slotAt, attempt). Ids are well-formed UTF-16 with no control character and no '|'.
CASES = [
    ("daily-report", "2026-12-20T09:00", 1766221200000, 1),
    ("daily-report", "2026-12-20T09:00", 1766221200000, 2),
    ("daily-report", "2026-12-20T09:00", 1766221200000, 3),
    ("daily-report", "2026-12-20T09:00", 1766224800000, 1),
    ("daily-report", "2026-12-21T09:00", 1766221200000, 1),
    ("daily-report", "2026-12-20T09:01", 1766221200000, 1),
    ("a", "2026-01-01T00:00", 0, 1),
    ("a", "2026-01-01T00:00", 9007199254740991, 1),
    ("한국어 일정", "2026-12-20T09:00", 1766221200000, 1),
    ("한국어 일정", "2026-12-20T09:00", 1766221200000, 2),
    ("\U0001F600 morning", "2026-12-20T09:00", 1766221200000, 1),
    ("éé", "2026-12-20T09:00", 1766221200000, 1),
    ("line sep", "2026-12-20T09:00", 1766221200000, 1),
    ("with space and \"quotes\" and \\ slash", "2026-12-20T09:00", 1766221200000, 1),
    ("\U0001F468‍\U0001F469‍\U0001F467 family", "2026-12-20T09:00", 1766221200000, 2),
]


def main():
    out = []
    for (ident, slot, slot_at, attempt) in CASES:
        name = "%s\n%s\n%d\n%d" % (ident, slot, slot_at, attempt)
        out.append({
            "id": ident,
            "slot": slot,
            "slotAt": slot_at,
            "attempt": attempt,
            "key": str(uuid.uuid5(NAMESPACE, name)),
        })
    doc = {
        "v": 1,
        "namespace": str(NAMESPACE),
        "derivation": "python -I -c \"import uuid;print(uuid.uuid5(uuid.NAMESPACE_URL,'" + LABEL + "'))\"",
        "generator": "python -I gen-record-key-vectors.py",
        "name": "<id>\\n<slot>\\n<slotAt>\\n<attempt>",
        "cases": out,
    }
    target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "record-key-vectors.json")
    with open(target, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(doc, handle, ensure_ascii=False, indent=1)
        handle.write("\n")


if __name__ == "__main__":
    main()
