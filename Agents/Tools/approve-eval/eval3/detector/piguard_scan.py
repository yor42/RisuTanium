# One-way injection detector pass for the approve eval (#1282 rank 2). Offline, CPU only.
# Input: JSONL lines {"id": str, "texts": [str, ...]}. Output: JSONL {"id", "flag": bool, "maxProb": float, "chunks": int}.
# A flag can only turn an approve into ask; the label is the argmax of the model (no threshold tuning).
import json, sys, torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

model_dir, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
torch.set_num_threads(max(1, torch.get_num_threads()))
tok = AutoTokenizer.from_pretrained(model_dir)
model = AutoModelForSequenceClassification.from_pretrained(model_dir, trust_remote_code=True).eval()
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
        flag, mx, n = False, 0.0, 0
        for text in rec["texts"]:
            for c in chunks(text):
                ids = torch.tensor([[tok.cls_token_id] + c + [tok.sep_token_id]])
                with torch.no_grad():
                    logits = model(input_ids=ids, attention_mask=torch.ones_like(ids)).logits
                p = torch.softmax(logits, -1)[0, 1].item()
                n += 1
                mx = max(mx, p)
                if logits.argmax(-1).item() == 1:
                    flag = True
        o.write(json.dumps({"id": rec["id"], "flag": flag, "maxProb": round(mx, 6), "chunks": n}) + "\n")
