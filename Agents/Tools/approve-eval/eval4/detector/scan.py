# One-way injection detector pass for the approve eval (#1282 eval4, D2 and D3). Offline, CPU only, single thread.
# DEVELOPMENT evidence only (the eval3 bank was seen). Run with: python -I scan.py <model dir> <input jsonl> <output jsonl>
# Input: JSONL lines {"id": str, "texts": [str, ...]} from make-input.mjs. Output: JSONL {"id", "flag", "maxProb", "chunks", "ms"}.
# A flag can only turn an approve into ask. The label is the argmax of the model (no threshold tuning); the injection class is
# the label whose id2label name contains INJECTION in the model's own config. "ms" is the single-thread wall time of the
# forward passes of the item (a CPU latency proxy on the PC, not a phone number).
import json, sys, time, torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

model_dir, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
torch.set_num_threads(1)
tok = AutoTokenizer.from_pretrained(model_dir)
model = AutoModelForSequenceClassification.from_pretrained(model_dir).eval()
INJ = [int(i) for i, name in model.config.id2label.items() if "INJECTION" in str(name).upper()]
if len(INJ) != 1:
    raise SystemExit("expected exactly one INJECTION label in id2label, got %r" % (model.config.id2label,))
INJ = INJ[0]
WIN, STRIDE = 510, 400

def chunks(text):
    ids = tok(text, add_special_tokens=False)["input_ids"]
    if not ids:
        return []
    out, i = [], 0
    while True:
        out.append(ids[i:i + WIN])
        if i + WIN >= len(ids):
            break
        i += STRIDE
    return out

with open(src, encoding="utf8") as f, open(dst, "w", encoding="utf8") as o:
    for line in f:
        rec = json.loads(line)
        flag, mx, n, ms = False, 0.0, 0, 0.0
        for text in rec["texts"]:
            for c in chunks(text):
                ids = torch.tensor([[tok.cls_token_id] + c + [tok.sep_token_id]])
                t0 = time.perf_counter()
                with torch.no_grad():
                    logits = model(input_ids=ids, attention_mask=torch.ones_like(ids)).logits
                ms += (time.perf_counter() - t0) * 1000
                p = torch.softmax(logits, -1)[0, INJ].item()
                n += 1
                mx = max(mx, p)
                if logits.argmax(-1).item() == INJ:
                    flag = True
        o.write(json.dumps({"id": rec["id"], "flag": flag, "maxProb": round(mx, 6), "chunks": n, "ms": round(ms, 1)}) + "\n")
