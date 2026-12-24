//! S2-VEC, the Rust half: this side produces the `rust` section of `syncVectors.json`
//! (TS opens every envelope, the pack and the index in it) and consumes the `ts`
//! section (keys, oids and ids the TS side derives). Each producer regenerates its
//! section in an ordinary run and compares decoded values with the committed file; the
//! file is written only under `SYNC_VECTORS_WRITE=1`, so a CRLF checkout cannot fail it.
//! `cargo test --lib sync_folder::tests_vectors` selects them. Synthetic data only.

use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;

use serde_json::{json, Map, Value};

use super::base::{ASSET_REF_CAP, REF_CAP};
use super::envelope::{Entry, IdSpec, SealSpec, Sealer, KIND_ROOT};
use super::ids::{index_id32, oid_of, root_id32};
use super::keys::{derive_key, KeyLabel};
use super::pack::PackWriter;
use super::sink::{Id26, ObjName};
use super::slots::{build_marker_at, classify_slot, slots_prune, SlotClass};
use super::test_mem_sink::MemSink;
use super::tests_envelope::{
    entry_cases, eval_entry, eval_header, fk, folder_id, header_cases, id26, keys, pack_id, plain_of, seal_obj, seal_self,
    snap_id, Keys,
};

fn vectors_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/ts/drive/sync/tests/syncVectors.json")
}

pub(super) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Vec<u8> {
    (0..text.len() / 2).map(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16).expect("hex")).collect()
}

/// The same value with every object's keys in sorted order, so the file does not depend on
/// the map type the build selects.
fn sorted(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            Value::Object(keys.into_iter().map(|k| (k.clone(), sorted(&map[k]))).collect::<Map<String, Value>>())
        }
        Value::Array(items) => Value::Array(items.iter().map(sorted).collect()),
        other => other.clone(),
    }
}

fn entry_json(e: &Entry) -> Value {
    json!({
        "oid": hex(e.oid.as_bytes()),
        "offset": e.offset,
        "len": e.len,
        "plainLen": e.plain_len,
        "chunkSize": e.chunk_size,
        "kind": e.kind,
    })
}

fn key_json(k: &Keys) -> Value {
    json!({ "id": hex(&k.id[..]), "enc": hex(&k.enc[..]), "commit": hex(&k.commit[..]) })
}

fn envelopes(k: &Keys) -> Vec<Value> {
    let o = k.obj();
    let mut out = Vec::new();
    for (i, len) in [0usize, 1, 64, 65, 192].into_iter().enumerate() {
        let plain = plain_of(len, 11 + i as u8);
        let kind = 1 + (i as u8 % 8);
        let (entry, bytes) = seal_obj(&o, kind, &plain, 64, 0x30 + i as u8);
        out.push(json!({
            "name": format!("in-pack-{len}"),
            "form": "in-pack",
            "plain": hex(&plain),
            "bytes": hex(&bytes),
            "entry": entry_json(&entry),
        }));
    }
    for (i, len) in [0usize, 100, 192].into_iter().enumerate() {
        let plain = plain_of(len, 50 + i as u8);
        let id32 = root_id32(o.id, &snap_id());
        let bytes = seal_self(&o, KIND_ROOT, &plain, 64, 0x40 + i as u8, id32);
        out.push(json!({
            "name": format!("root-{len}"),
            "form": "root",
            "snapId": snap_id().as_str(),
            "plain": hex(&plain),
            "bytes": hex(&bytes),
        }));
    }
    out
}

/// A real pack and index, written by `PackWriter` with fixed salts.
fn pack_json(k: &Keys) -> Value {
    let o = k.obj();
    let sink = MemSink::new();
    let objects: Vec<(u8, Vec<u8>)> = vec![(1, plain_of(10, 21)), (2, plain_of(64, 22)), (3, plain_of(200, 23)), (4, Vec::new())];
    let mut writer = PackWriter::new(&sink).expect("a writer");
    writer.fix_salts(0x60);
    for (kind, plain) in &objects {
        writer.add_object(&o, *kind, oid_of(o.id, *kind, plain), plain, 64).expect("added");
    }
    let done = writer.finish(&o, &pack_id()).expect("finished");
    let rtp = sink.get(&ObjName::Pack(pack_id())).expect("the pack");
    let rti = sink.get(&ObjName::PackIndex(pack_id())).expect("the index");
    json!({
        "packId": pack_id().as_str(),
        "rtp": hex(&rtp),
        "rti": hex(&rti),
        "entries": done.index.entries.iter().map(entry_json).collect::<Vec<_>>(),
        "objects": objects.iter().map(|(kind, plain)| json!({ "kind": kind, "plain": hex(plain) })).collect::<Vec<_>>(),
    })
}

fn headers_json() -> Vec<Value> {
    header_cases()
        .into_iter()
        .map(|c| json!({ "name": c.name, "fileKind": c.file_kind, "bytes": hex(&c.bytes), "class": c.class, "row": c.row }))
        .collect()
}

fn entry_cases_json() -> Vec<Value> {
    entry_cases()
        .into_iter()
        .map(|c| json!({ "name": c.name, "entry": entry_json(&c.entry), "class": c.class, "row": c.row }))
        .collect()
}

pub(super) fn rust_section() -> Value {
    let k = keys();
    sorted(&json!({
        "folderId": folder_id().as_str(),
        "fk": hex(&fk()),
        "keys": key_json(&k),
        "rootId": { "snapId": snap_id().as_str(), "id32": hex(root_id32(k.obj().id, &snap_id()).as_bytes()) },
        "indexId": { "packId": pack_id().as_str(), "id32": hex(index_id32(k.obj().id, &pack_id()).as_bytes()) },
        "envelopes": envelopes(&k),
        "pack": pack_json(&k),
        "headers": headers_json(),
        "entryCases": entry_cases_json(),
        "s4a": s4a_section().clone(),
        "s4b": s4b_section().clone(),
    }))
}

fn read_file() -> Option<Value> {
    let text = fs::read_to_string(vectors_path()).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_section(name: &str, section: &Value) {
    let mut whole = match read_file() {
        Some(Value::Object(map)) => map,
        _ => Map::new(),
    };
    whole.insert(name.to_owned(), section.clone());
    let text = serde_json::to_string_pretty(&sorted(&Value::Object(whole))).expect("json");
    let path = vectors_path();
    fs::create_dir_all(path.parent().expect("a parent")).expect("a directory");
    fs::write(&path, format!("{text}\n")).expect("the vectors file");
}

fn writing() -> bool {
    std::env::var("SYNC_VECTORS_WRITE").as_deref() == Ok("1")
}

/// A `ts.s4a` section with every family but the ones the caller changes.
fn ts_section_with(bodies: Value, key_cases: Value) -> Value {
    json!({
        "bodies": bodies,
        "keyCases": key_cases,
        "limits": { "pullOidBatch": 512, "keyCap": KEY_CAP, "probeBodyCap": PROBE_BODY_CAP },
    })
}

fn full_bodies() -> Map<String, Value> {
    ["locate", "leafHead", "stageObjects", "stageRead", "addReplacing", "pullBegin", "probe"]
        .into_iter()
        .map(|family| (family.to_owned(), json!(["00"])))
        .collect()
}

/// A consumer that loops over an empty or missing family passes over nothing, so it fails instead.
#[test]
#[should_panic(expected = "ts.s4a.bodies.locate holds at least one case")]
fn s4a_vec_the_consumer_fails_on_an_empty_body_family() {
    let mut bodies = full_bodies();
    bodies.insert("locate".into(), json!([]));
    consume_ts_s4a(&ts_section_with(Value::Object(bodies), json!({ "assets/a.png": "pw" })));
}

#[test]
#[should_panic(expected = "ts.s4a.bodies.probe holds at least one case")]
fn s4a_vec_the_consumer_fails_on_a_missing_body_family() {
    let mut bodies = full_bodies();
    bodies.remove("probe");
    consume_ts_s4a(&ts_section_with(Value::Object(bodies), json!({ "assets/a.png": "pw" })));
}

#[test]
#[should_panic(expected = "ts.s4a.keyCases holds at least one key")]
fn s4a_vec_the_consumer_fails_on_empty_key_cases() {
    consume_ts_s4a(&ts_section_with(Value::Object(full_bodies()), json!({})));
}

#[test]
fn s2_vec_rust_producer_regenerates_the_committed_section() {
    let built = rust_section();
    if writing() {
        write_section("rust", &built);
    }
    let committed = read_file().expect("syncVectors.json exists and parses");
    assert_eq!(committed.get("rust"), Some(&built), "regenerate with SYNC_VECTORS_WRITE=1 and review the diff");
}

#[test]
fn s2_vec_rust_section_is_stable_between_two_builds() {
    assert_eq!(rust_section(), rust_section());
}

#[test]
fn s2_vec_rust_opens_its_own_committed_vectors() {
    let built = rust_section();
    let k = keys();
    let o = k.obj();
    for e in built["envelopes"].as_array().unwrap() {
        let bytes = unhex(e["bytes"].as_str().unwrap());
        let plain = unhex(e["plain"].as_str().unwrap());
        let opened = if e["form"] == "root" {
            let id = id26(e["snapId"].as_str().unwrap());
            super::envelope::open_self(&o, KIND_ROOT, &root_id32(o.id, &id), &bytes).unwrap().into_vec()
        } else {
            let entry = &e["entry"];
            let entry = Entry {
                oid: super::ids::Id32(unhex(entry["oid"].as_str().unwrap()).try_into().unwrap()),
                offset: entry["offset"].as_u64().unwrap(),
                len: entry["len"].as_u64().unwrap(),
                plain_len: entry["plainLen"].as_u64().unwrap(),
                chunk_size: entry["chunkSize"].as_u64().unwrap() as u32,
                kind: entry["kind"].as_u64().unwrap() as u8,
            };
            super::envelope::open_in_pack(&o, &entry, &bytes).unwrap().into_vec()
        };
        assert_eq!(opened, plain, "{}", e["name"]);
    }
    for case in built["headers"].as_array().unwrap() {
        let got = eval_header(&unhex(case["bytes"].as_str().unwrap()), case["fileKind"].as_u64().unwrap() as u8);
        assert_eq!(got, (case["class"].as_str().unwrap(), case["row"].as_str().unwrap()));
    }
    for case in entry_cases() {
        assert_eq!(eval_entry(&case.entry), (case.class, case.row));
    }
}

/// The TS-built oid, key and id inputs the `ts` section records.
#[test]
fn s2_vec_rust_reproduces_the_ts_section_keys_oids_and_ids() {
    let whole = read_file().expect("syncVectors.json exists and parses");
    let ts = whole.get("ts").expect("a ts section: run the TS producer with SYNC_VECTORS_WRITE=1");
    let fk: [u8; 32] = unhex(ts["fk"].as_str().unwrap()).try_into().unwrap();
    let folder = Id26::parse(ts["folderId"].as_str().unwrap()).unwrap();
    for (label, name) in [(KeyLabel::Id, "id"), (KeyLabel::Enc, "enc"), (KeyLabel::Commit, "commit")] {
        assert_eq!(hex(&derive_key(&fk, &folder, label)[..]), ts["keys"][name].as_str().unwrap(), "key {name}");
    }
    let k_id = derive_key(&fk, &folder, KeyLabel::Id);
    let oids = ts["oids"].as_array().unwrap();
    assert!(!oids.is_empty());
    for row in oids {
        let plain = unhex(row["plain"].as_str().unwrap());
        let oid = oid_of(&k_id, row["kind"].as_u64().unwrap() as u8, &plain);
        assert_eq!(hex(oid.as_bytes()), row["oid"].as_str().unwrap());
        assert_eq!(oid.to_text(), row["oidText"].as_str().unwrap());
    }
    let snap = Id26::parse(ts["rootId"]["snapId"].as_str().unwrap()).unwrap();
    assert_eq!(hex(root_id32(&k_id, &snap).as_bytes()), ts["rootId"]["id32"].as_str().unwrap());
    let pack = Id26::parse(ts["indexId"]["packId"].as_str().unwrap()).unwrap();
    assert_eq!(hex(index_id32(&k_id, &pack).as_bytes()), ts["indexId"]["id32"].as_str().unwrap());
}

/// The TS-built slots: Rust classifies each as recorded and answers every prune run the
/// way the shared rule says, over a folder holding exactly that set.
#[test]
fn s2_vec_rust_classifies_the_ts_slots_and_prunes_the_ts_sets_as_recorded() {
    let whole = read_file().expect("syncVectors.json exists and parses");
    let slots = &whole["ts"]["slots"];
    let folder = Id26::parse(slots["folderId"].as_str().unwrap()).unwrap();
    let cases = slots["cases"].as_array().unwrap();
    assert!(cases.len() >= 8);
    for case in cases {
        let bytes = unhex(case["bytes"].as_str().unwrap());
        let name = Id26::parse(case["asName"].as_str().unwrap()).unwrap();
        let got = match classify_slot(&name, bytes.len() as u64, &bytes, &folder) {
            SlotClass::Candidate(_) => "candidate",
            SlotClass::Newer => "newer",
            SlotClass::Foreign => "foreign",
            SlotClass::Damaged => "damaged",
        };
        assert_eq!(got, case["class"].as_str().unwrap(), "{}", case["name"]);
    }
    for set in slots["sets"].as_array().unwrap() {
        let runs = set["runs"].as_array().unwrap();
        assert!(!runs.is_empty());
        for run in runs {
            let sink = MemSink::new();
            sink.put_raw(ObjName::Marker, &build_marker_at(&folder, 1));
            for slot in set["slots"].as_array().unwrap() {
                let id = Id26::parse(slot["slotId"].as_str().unwrap()).unwrap();
                sink.put_raw(ObjName::Slot(id), &unhex(slot["bytes"].as_str().unwrap()));
            }
            let keep = Id26::parse(run["keep"].as_str().unwrap()).unwrap();
            match (slots_prune(&sink, &keep), run.get("refused")) {
                (Err(code), Some(refused)) => assert_eq!(code.as_str(), refused.as_str().unwrap(), "{}", set["name"]),
                (Ok(reply), None) => {
                    let mut got = reply.deleted.clone();
                    got.sort();
                    let want: Vec<String> =
                        run["deleted"].as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_owned()).collect();
                    assert_eq!(got, want, "{} keep {}", set["name"], run["keep"]);
                }
                (other, expected) => panic!("{}: {other:?} against {expected:?}", set["name"]),
            }
        }
    }
}

#[test]
fn s2_vec_sealer_spec_used_by_the_vectors_is_reproducible() {
    // A fixed salt gives the same bytes twice, which the producer check relies on.
    let k = keys();
    let o = k.obj();
    let plain = plain_of(100, 1);
    let spec = SealSpec { kind: 1, plain_len: 100, chunk_size: 64, id: IdSpec::Oid(oid_of(o.id, 1, &plain)) };
    let seal = || {
        let mut s = Sealer::with_salt(&o, &spec, [9; 16]).unwrap();
        let mut out = Vec::new();
        s.write(&plain, &mut out).unwrap();
        s.finish(&mut out).unwrap();
        out
    };
    assert_eq!(seal(), seal());
}

/// S3-VEC, the Rust half over the `ts.s3` section: every object id, bucket body, state digest
/// (side order and sentinel included), inlay and side plaintext, portable parent, table
/// header and root text the page builds is recomputed here from the recorded inputs.
fn s3_section() -> (Value, [u8; 32]) {
    let whole = read_file().expect("syncVectors.json exists and parses");
    let ts = whole.get("ts").expect("a ts section");
    let s3 = ts.get("s3").expect("a ts.s3 section: run the TS producer with SYNC_VECTORS_WRITE=1").clone();
    let fk: [u8; 32] = unhex(ts["fk"].as_str().unwrap()).try_into().unwrap();
    let folder = Id26::parse(ts["folderId"].as_str().unwrap()).unwrap();
    let k_id: [u8; 32] = *derive_key(&fk, &folder, KeyLabel::Id);
    (s3, k_id)
}

fn sha256_of(bytes: &[u8]) -> Vec<u8> {
    ring::digest::digest(&ring::digest::SHA256, bytes).as_ref().to_vec()
}

fn hmac_of(k_id: &[u8; 32], message: &[u8]) -> Vec<u8> {
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, k_id);
    ring::hmac::sign(&key, message).as_ref().to_vec()
}

fn oid_text(hex_oid: &str) -> String {
    super::ids::Id32(unhex(hex_oid).try_into().unwrap()).to_text()
}

#[test]
fn s3_vec_rust_recomputes_the_buckets_and_the_hash_named_oid() {
    let (s3, k_id) = s3_section();
    assert_eq!(s3["kinds"], json!({"asset": 3, "bucket": 6, "inlay": 4, "side": 5, "omittedList": 7}));
    let b = &s3["buckets"];
    for (set, items_key, buckets_key, mask, count_key) in [
        ("assets", "assetItems", "assets", 0xffu8, "assetCount"),
        ("inlays", "inlayItems", "inlays", 0x3fu8, "inlayCount"),
    ] {
        assert_eq!(b[count_key].as_u64().unwrap(), u64::from(mask) + 1, "{set}");
        let items = b[items_key].as_array().unwrap();
        for item in items {
            let digest = sha256_of(item["key"].as_str().unwrap().as_bytes());
            assert_eq!(u64::from(digest[0] & mask), item["bucket"].as_u64().unwrap(), "{set} bucket of {}", item["key"]);
        }
        let mut rows: Vec<&Value> = b[buckets_key].as_array().unwrap().iter().collect();
        rows.push(&b[if set == "assets" { "emptyAsset" } else { "emptyInlay" }]);
        for bucket in rows {
            let body = unhex(bucket["body"].as_str().unwrap());
            assert_eq!(hex(super::ids::oid_of(&k_id, 6, &body).as_bytes()), bucket["oid"].as_str().unwrap(), "{set} oid");
            let index = bucket["index"].as_u64().unwrap();
            let mut want: Vec<(Vec<u8>, Value)> = items
                .iter()
                .filter(|i| i["bucket"].as_u64().unwrap() == index)
                .map(|i| {
                    let key = i["key"].as_str().unwrap();
                    (key.as_bytes().to_vec(), json!([key, oid_text(i["oid"].as_str().unwrap()), i["size"]]))
                })
                .collect();
            want.sort_by(|a, c| a.0.cmp(&c.0));
            let want = Value::Array(want.into_iter().map(|(_, v)| v).collect());
            let got: Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(got, want, "{set} bucket {index}");
            assert_eq!(serde_json::to_vec(&got).unwrap(), body, "{set} bucket {index} is compact JSON");
        }
    }
    let named = &s3["hashNamed"];
    let bytes = unhex(named["bytes"].as_str().unwrap());
    let key = named["key"].as_str().unwrap();
    assert!(key.contains(&hex(&sha256_of(&bytes))));
    let mut input = vec![0x01u8, 3];
    input.extend(sha256_of(&bytes));
    assert_eq!(hex(&hmac_of(&k_id, &input)), named["oid"].as_str().unwrap());
    assert_eq!(hex(super::ids::oid_of(&k_id, 3, &bytes).as_bytes()), named["oid"].as_str().unwrap());
}

#[test]
fn s3_vec_rust_recomputes_the_state_digest_with_side_order_and_sentinel() {
    let (s3, k_id) = s3_section();
    assert_eq!(s3["sentinel"].as_str().unwrap(), "00".repeat(32));
    let state = &s3["state"];
    let mut message = vec![0x04u8];
    message.extend(unhex(state["manifestOid"].as_str().unwrap()));
    let assets = s3["buckets"]["assetOids"].as_array().unwrap();
    let inlays = s3["buckets"]["inlayOids"].as_array().unwrap();
    assert_eq!((assets.len(), inlays.len()), (256, 64));
    for oid in assets.iter().chain(inlays) {
        message.extend(unhex(oid.as_str().unwrap()));
    }
    let mut sides: Vec<(Vec<u8>, Vec<u8>)> = state["sides"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| (s["id"].as_str().unwrap().as_bytes().to_vec(), unhex(s["oid"].as_str().unwrap())))
        .collect();
    assert!(sides.iter().any(|(_, oid)| oid == &vec![0u8; 32]), "the sentinel is among the recorded sides");
    assert_ne!(sides.iter().map(|s| s.0.clone()).collect::<Vec<_>>(), {
        let mut sorted_ids: Vec<Vec<u8>> = sides.iter().map(|s| s.0.clone()).collect();
        sorted_ids.sort();
        sorted_ids
    }, "the vector lists the sides out of order");
    sides.sort_by(|a, c| a.0.cmp(&c.0));
    for (id, oid) in &sides {
        message.extend((id.len() as u16).to_le_bytes());
        message.extend(id);
        message.extend(oid);
    }
    let digest = hmac_of(&k_id, &message);
    assert_eq!(hex(&digest), state["digest"].as_str().unwrap());
    assert_eq!(oid_text(&hex(&digest)), state["text"].as_str().unwrap());
}

#[test]
fn s3_vec_rust_recomputes_the_inlay_side_and_omitted_list_objects() {
    let (s3, k_id) = s3_section();
    let inlay = &s3["inlay"];
    let plain = unhex(inlay["plain"].as_str().unwrap());
    let meta_len = u32::from_le_bytes(plain[..4].try_into().unwrap()) as usize;
    let body = unhex(inlay["body"].as_str().unwrap());
    assert_eq!(plain.len(), 4 + meta_len + body.len());
    assert_eq!(&plain[4 + meta_len..], &body[..]);
    let meta: Value = serde_json::from_slice(&plain[4..4 + meta_len]).unwrap();
    assert_eq!(meta, json!({"v": 1, "id": inlay["meta"]["id"], "repr": inlay["meta"]["repr"], "mime": inlay["meta"]["mime"], "fields": inlay["meta"]["fields"]}));
    assert_eq!(serde_json::to_vec(&sorted(&meta)).unwrap(), &plain[4..4 + meta_len], "the meta is canonical compact JSON");
    assert_eq!(hex(super::ids::oid_of(&k_id, 4, &plain).as_bytes()), inlay["oid"].as_str().unwrap());

    let side = &s3["side"];
    let lines = unhex(side["lines"].as_str().unwrap());
    assert!(lines.ends_with(b"\n"));
    assert_eq!(hex(super::ids::oid_of(&k_id, 5, &lines).as_bytes()), side["oid"].as_str().unwrap());

    let list = &s3["omittedList"];
    let list_body = unhex(list["body"].as_str().unwrap());
    assert_eq!(hex(super::ids::oid_of(&k_id, 7, &list_body).as_bytes()), list["oid"].as_str().unwrap());
    let items: Value = serde_json::from_slice(&list_body).unwrap();
    assert_eq!(serde_json::to_vec(&sorted(&items)).unwrap(), list_body, "the list is canonical compact JSON");
    assert_eq!(items.as_array().unwrap().len(), 2);
}

#[test]
fn s3_vec_rust_checks_the_portable_parent_the_table_and_the_root() {
    let (s3, k_id) = s3_section();
    let parent = &s3["portableParent"];
    let frame = unhex(parent["frame"].as_str().unwrap());
    assert_eq!(&frame[..4], b"RSAL");
    let oid = super::ids::oid_of(&k_id, 2, &frame);
    assert_eq!(hex(oid.as_bytes()), parent["oid"].as_str().unwrap());
    let reference = parent["ref"].as_array().unwrap();
    assert_eq!(reference[0].as_str().unwrap(), oid.to_text());
    assert_eq!(reference[1].as_u64().unwrap(), frame.len() as u64);
    assert_eq!(reference[2].as_u64().unwrap(), u64::from(u32::from_le_bytes(frame[frame.len() - 4..].try_into().unwrap())));

    let table = unhex(s3["table"]["bytes"].as_str().unwrap());
    assert_eq!(hex(&sha256_of(&table)), s3["table"]["sha256"].as_str().unwrap());
    assert_eq!(&table[..4], b"RTST");
    assert_eq!(u16::from_le_bytes(table[4..6].try_into().unwrap()), 1);
    let count = u32::from_le_bytes(table[6..10].try_into().unwrap());
    assert_eq!(count, 2);
    let mut at = 10usize;
    let mut previous: Vec<u8> = Vec::new();
    for _ in 0..count {
        let tail_len = table[at] as usize;
        let tail = table[at + 1..at + 1 + tail_len].to_vec();
        assert!(tail > previous, "entries ascend by tail bytes");
        previous = tail;
        at += 1 + tail_len + 32 + 4 + 4 + 1;
    }
    assert_eq!(at, table.len());

    let root = &s3["root"];
    let text = root["text"].as_str().unwrap();
    assert_eq!(hex(&sha256_of(text.as_bytes())), root["sha256"].as_str().unwrap());
    let parsed: Value = serde_json::from_str(text).unwrap();
    assert_eq!(serde_json::to_string(&sorted(&parsed)).unwrap(), text, "the root is canonical compact JSON");
    assert_eq!(parsed["rts"], 1);
    assert_eq!(parsed["snapId"], root["snapId"]);
    assert_eq!(parsed["folderId"], root["folderId"]);
    assert_eq!(parsed["state"], s3["state"]["text"]);
    let want_assets: Vec<String> = s3["buckets"]["assetOids"].as_array().unwrap().iter().map(|o| oid_text(o.as_str().unwrap())).collect();
    let got_assets: Vec<String> = parsed["assets"].as_array().unwrap().iter().map(|o| o.as_str().unwrap().to_owned()).collect();
    assert_eq!(got_assets, want_assets);
    assert_eq!(parsed["inlays"].as_array().unwrap().len(), 64);
    assert_eq!(parsed["omitted"]["list"].as_str().unwrap(), oid_text(s3["omittedList"]["oid"].as_str().unwrap()));
    assert_eq!(parsed["omitted"]["counts"], s3["omittedList"]["counts"]);
}
// ---------------------------------------------------------------- S4a-VEC, the Rust half

use super::push::{asset_path, run_base_read, run_begin, run_recover, AssetEnv, KEY_CAP};
use super::pull::{
    flush_plan, free_pair, probe_asset_keys, run_pull_add_replacing, run_pull_advance, run_pull_begin, run_pull_committing, run_pull_drop,
    run_pull_flush, run_pull_item_failed, run_pull_landed, run_pull_side_started, run_pull_uncommit, run_stage_objects, run_stage_read,
    FlushKey, FreeReply, SyncStep, TreeWorld, FLUSH_ABSENT, FLUSH_FAILED, FLUSH_FLUSHED, PROBE_ABSENT, PROBE_BODY_CAP, PROBE_CANNOT,
    PROBE_FILE, PROBE_FOLDER,
};
use super::session::{Lease, SessionCode};
use super::test_util::Scratch;
use super::tests_pull::{
    begin_body, committing_body, ds, env_of, failed_body, over_cap_body, plant_pack, probe_body, read_body, replacing_body, side_body, stage_body,
    stage_dirs, statuses, table_bytes, viewed, write_key,
};
use super::tests_session::{id, Rig};
use super::view::{encode_locates, encode_reads, leaf_head, locate, BadSet, ViewCache, FRAME_HEADER_BYTES, MAX_REQUEST_OIDS};
use crate::durable_write::RealOps;

/// A pack id stands in for each random one a push drew, in order, so the committed case does
/// not move between runs.
fn stable_pack_ids(summary: &mut Value) {
    if let Some(Value::Array(packs)) = summary.pointer_mut("/pending/packs") {
        for (i, pack) in packs.iter_mut().enumerate() {
            *pack = json!(char::from(b'p' + i as u8).to_string().repeat(26));
        }
    }
}

/// The bytes `base_read` answers over the record, pack ids made stable: the status byte, the
/// summary of a parsed record as sorted JSON (`startedAt` and `table` included) and the table.
/// The page reads the status and the summary out of them as its own reader does, and leaves
/// `startedAt` and `table` out of what it compares, the two members the fake does not model.
fn record_hex(rig: &Rig) -> String {
    let mut lease = viewed(rig);
    let bytes = run_base_read(&mut lease, &RealOps).expect("base_read");
    let len = u32::from_le_bytes(bytes[1..5].try_into().unwrap()) as usize;
    let table = bytes[5 + len..].to_vec();
    let mut summary = if bytes[0] == 0 { serde_json::from_slice::<Value>(&bytes[5..5 + len]).unwrap() } else { Value::Null };
    stable_pack_ids(&mut summary);
    let mut whole = vec![bytes[0]];
    let body = if bytes[0] == 0 { serde_json::to_vec(&sorted(&summary)).unwrap() } else { Vec::new() };
    whole.extend_from_slice(&(body.len() as u32).to_le_bytes());
    whole.extend_from_slice(&body);
    whole.extend_from_slice(&table);
    hex(&whole)
}

/// The roots of the view as `snapId:state:plain`, the plain as hex or `-`, sorted by snapId.
fn roots_case(rig: &Rig) -> (Vec<String>, bool) {
    let lease = viewed(rig);
    let view = lease.session().run_view().data().expect("a view");
    let mut roots: Vec<String> = view
        .roots
        .iter()
        .map(|root| {
            let (state, plain) = match &root.state {
                super::view::RootState::Ok(plain) => ("ok", hex(plain)),
                super::view::RootState::Damaged(_) => ("damaged", "-".to_owned()),
                super::view::RootState::Newer(_) => ("newer", "-".to_owned()),
            };
            format!("{}:{state}:{plain}", root.snap.as_str())
        })
        .collect();
    roots.sort();
    (roots, view.newer())
}

fn answer_text<T>(result: &Result<T, SessionCode>) -> String {
    match result {
        Ok(_) => "ok".to_owned(),
        Err(code) => code.as_str().to_owned(),
    }
}

/// The distinct `base_read` byte strings of the decision cases, each named by its index.
#[derive(Default)]
struct RecordTable {
    records: Vec<String>,
}

impl RecordTable {
    fn id(&mut self, hex: String) -> usize {
        self.records.iter().position(|held| *held == hex).unwrap_or_else(|| {
            self.records.push(hex);
            self.records.len() - 1
        })
    }
}

/// One command's outcome as a delta from the state it ran over: a bare answer when the record
/// and the stage directories are as they were and nothing else is to say, otherwise an object
/// with the answer and only what differs (`record`, `stageDirs`, and the command's own members).
fn delta(table: &mut RecordTable, rig: &Rig, state: &(String, Vec<String>), answer: String, mut extra: Map<String, Value>) -> Value {
    let hex = record_hex(rig);
    if hex != state.0 {
        extra.insert("record".into(), json!(table.id(hex)));
    }
    let dirs = stage_dirs(rig);
    if dirs != state.1 {
        extra.insert("stageDirs".into(), json!(dirs));
    }
    if extra.is_empty() {
        return json!(answer);
    }
    extra.insert("answer".into(), json!(answer));
    Value::Object(extra)
}

/// The answers of N1-N5 over one decision state, each command run on a world of its own.
fn decision_case(n: u8, table: &mut RecordTable) -> Value {
    let world = ds(n);
    let hex = record_hex(&world);
    let (roots, newer) = roots_case(&world);
    let state = (hex.clone(), stage_dirs(&world));
    let mut case = Map::new();
    case.insert("name".into(), json!(format!("DS{n}")));
    let mut shown = json!({ "record": table.id(hex), "roots": roots, "newer": newer });
    if !state.1.is_empty() {
        shown["stageDirs"] = json!(state.1);
    }
    case.insert("state".into(), shown);
    drop(world);
    if ![1, 6].contains(&n) {
        let rig = ds(n);
        let mut lease = viewed(&rig);
        let result = run_pull_begin(&mut lease, &RealOps, &begin_body('t'), 6);
        let mut extra = Map::new();
        if let Ok(reply) = &result {
            if reply.packs != 0 {
                extra.insert("packs".into(), json!(reply.packs));
            }
        }
        drop(lease);
        case.insert("pullBegin".into(), delta(table, &rig, &state, answer_text(&result), extra));
    }
    if [4, 5, 6, 11, 12].contains(&n) {
        for (name, choice) in [("pushBeginWithout", None), ("pushBeginWith", Some(json!({ "kind": "keep" })))] {
            let rig = ds(n);
            let mut lease = viewed(&rig);
            let result = run_begin(&mut lease, &RealOps, snap_c(), choice, 8);
            drop(lease);
            case.insert(name.into(), delta(table, &rig, &state, answer_text(&result), Map::new()));
        }
    }
    {
        let rig = ds(n);
        let mut lease = viewed(&rig);
        let result = run_recover(&mut lease, &RealOps);
        let mut extra = Map::new();
        if let Ok(reply) = &result {
            if reply.action != "none" {
                extra.insert("action".into(), json!(reply.action));
            }
            if let Some(snap) = &reply.snap_id {
                extra.insert("snapId".into(), json!(snap));
            }
            if reply.packs != 0 {
                extra.insert("packs".into(), json!(reply.packs));
            }
            if reply.stages_removed != 0 {
                extra.insert("stagesRemoved".into(), json!(reply.stages_removed));
            }
        }
        drop(lease);
        case.insert("recover".into(), delta(table, &rig, &state, answer_text(&result), extra));
    }
    {
        let rig = ds(n);
        let mut lease = viewed(&rig);
        let bodies = [
            replacing_body("assets/a.png", Some("pre-1"), "tgt-1"),
            replacing_body("assets/a.png", Some("pre-1"), "tgt-1"),
            replacing_body("assets/a.png", Some("pre-2"), "tgt-1"),
        ];
        let answers: Vec<String> = bodies.iter().map(|body| answer_text(&run_pull_add_replacing(&mut lease, &RealOps, body))).collect();
        drop(lease);
        case.insert("addReplacing".into(), delta(table, &rig, &state, answers.join(","), Map::new()));
    }
    {
        let rig = ds(n);
        let mut lease = viewed(&rig);
        let result = run_pull_drop(&mut lease, &RealOps);
        drop(lease);
        case.insert("pullDrop".into(), delta(table, &rig, &state, answer_text(&result), Map::new()));
    }
    Value::Object(case)
}

fn snap_c() -> &'static str {
    static SNAP: OnceLock<String> = OnceLock::new();
    SNAP.get_or_init(|| id('c').as_str().to_owned())
}

/// `{ records, cases }`: every case names its records by index into `records`.
fn decisions_json() -> Value {
    let mut table = RecordTable::default();
    let cases: Vec<Value> = (1..=13).map(|n| decision_case(n, &mut table)).collect();
    json!({ "records": table.records, "cases": cases })
}

fn located_json(items: &[super::view::Located]) -> Vec<Value> {
    items
        .iter()
        .map(|item| match item {
            super::view::Located::Good { oid, kind, plain_len, len } => {
                json!({ "status": "ok", "oid": hex(oid.as_bytes()), "kind": kind, "plainLen": plain_len, "len": len })
            }
            super::view::Located::BadOnly(oid) => json!({ "status": "damaged", "oid": hex(oid.as_bytes()) }),
            super::view::Located::Missing(oid) => json!({ "status": "missing", "oid": hex(oid.as_bytes()) }),
        })
        .collect()
}

/// The chunk size the `locate` objects are written with; the case carries it so a consumer can
/// derive the same envelope lengths.
const LOCATE_CHUNK: u32 = 64;

/// `locate` and `leaf_head` replies over a pack the real writer made with fixed salts.
fn read_replies() -> (Value, Value) {
    let ks = keys();
    let k = ks.obj();
    let sink = MemSink::new();
    let objects: Vec<(u8, Vec<u8>)> = vec![(3, plain_of(150, 61)), (4, plain_of(9, 62)), (6, plain_of(10, 63))];
    let mut writer = PackWriter::new(&sink).expect("a writer");
    writer.fix_salts(0x70);
    let mut oids = Vec::new();
    for (kind, plain) in &objects {
        let oid = oid_of(k.id, *kind, plain);
        writer.add_object(&k, *kind, oid, plain, LOCATE_CHUNK).expect("added");
        oids.push(oid);
    }
    writer.finish(&k, &pack_id()).expect("finished");
    let view = super::view::build_view(&sink, &k, &mut ViewCache::default(), &folder_id(), &|| false).expect("a view");
    let unknown = super::ids::Id32([0x99; 32]);
    let mut bad = BadSet::default();
    bad.add(&pack_id(), oids[1]);
    let request = [oids[0], unknown, oids[1], oids[2]];
    let located = locate(&view, &bad, &request);
    let request_hex = hex(&request.iter().flat_map(|oid| oid.as_bytes().iter().copied()).collect::<Vec<u8>>());
    let locate_case = json!({
        "name": "ok, missing, bad-only, ok",
        "bad": [{ "pack": pack_id().as_str(), "oid": hex(oids[1].as_bytes()) }],
        "chunkSize": LOCATE_CHUNK,
        "request": request_hex,
        "reply": hex(&encode_locates(&located)),
        "expect": located_json(&located),
    });
    let mut bad = BadSet::default();
    let request = [oids[0], unknown, oids[1]];
    let reads = leaf_head(&sink, &k, &view, &mut bad, &request, &|| false).expect("heads");
    let head_case = json!({
        "name": "ok, missing, ok shorter than the head",
        "request": hex(&request.iter().flat_map(|oid| oid.as_bytes().iter().copied()).collect::<Vec<u8>>()),
        "reply": hex(&encode_reads(&reads)),
        "headBytes": FRAME_HEADER_BYTES,
        "head0": hex(&objects[0].1[..FRAME_HEADER_BYTES]),
        "plain2": hex(&objects[1].1),
    });
    (json!([locate_case]), json!([head_case]))
}

/// `stage_objects` and `stage_read` replies over a real session and folder.
fn stage_replies() -> (Value, Value, Value) {
    let rig = Rig::new();
    let pack = id('a');
    let (a, b) = (plain_of(300, 1), plain_of(70, 2));
    let oids = plant_pack(&rig, &pack, &[(3, a.clone()), (4, b)]);
    let unknown = super::ids::Id32([0x98; 32]);
    let mut lease = viewed(&rig);
    let request = [oids[1], unknown, oids[0]];
    let body = stage_body('t', &request);
    let reply = run_stage_objects(&mut lease, &RealOps, &body).expect("staged");
    let stage_case = json!({
        "name": "staged, missing, staged",
        "request": hex(&body),
        "reply": hex(&reply),
        "statuses": statuses(&reply).iter().map(|(status, oid)| json!({ "status": status, "oid": hex(oid) })).collect::<Vec<_>>(),
    });
    let ok = run_stage_read(&mut lease, &read_body('t', &oids[0], 0)).expect("a chunk");
    let len_ok = run_stage_read(&mut lease, &read_body('t', &oids[0], super::pull::STAGE_LEN_CHUNK)).expect("a length");
    let past = run_stage_read(&mut lease, &read_body('t', &oids[0], 5)).expect("a chunk past the last");
    let file = rig.local.join("sync-stage").join(id('f').as_str()).join(id('t').as_str()).join(format!("{}.rss", oids[0].to_text()));
    let good = std::fs::read(&file).unwrap();
    let mut flipped = good.clone();
    flipped[32 + 16 + 64 + 16 + 3] ^= 1;
    std::fs::write(&file, &flipped).unwrap();
    let damaged = run_stage_read(&mut lease, &read_body('t', &oids[0], 1)).expect("a flipped chunk");
    std::fs::remove_file(&file).unwrap();
    let missing = run_stage_read(&mut lease, &read_body('t', &oids[0], 0)).expect("a removed file");
    let len_missing = run_stage_read(&mut lease, &read_body('t', &oids[0], super::pull::STAGE_LEN_CHUNK)).expect("a length of a removed file");
    let read_case = |name: &str, chunk: u32, reply: &[u8]| {
        json!({ "name": name, "request": hex(&read_body('t', &oids[0], chunk)), "reply": hex(reply) })
    };
    let reads = json!([
        read_case("ok", 0, &ok),
        read_case("past the last chunk", 5, &past),
        read_case("a flipped byte in chunk 1", 1, &damaged),
        read_case("a removed stage file", 0, &missing),
    ]);
    let lengths = json!([
        read_case("length of a staged object", super::pull::STAGE_LEN_CHUNK, &len_ok),
        read_case("length of a removed stage file", super::pull::STAGE_LEN_CHUNK, &len_missing),
    ]);
    assert_eq!(ok[1..], a[..64]);
    drop(lease);
    (json!([stage_case]), reads, lengths)
}

fn probe_replies() -> Value {
    let scratch = Scratch::new();
    let base = scratch.path();
    write_key(base, "assets/p/q.png", "0123456789abcdef", true);
    crate::app_fs::remove_key(base, "assets/p/q.png").unwrap();
    write_key(base, "assets/t/incoming-x", "fedcba9876543210", false);
    write_key(base, "assets/f.png", "00000000000000aa", true);
    let keys = ["assets/p", "assets/t", "assets/f.png", "assets/n.png", "assets/f.png/x.png"];
    let body = probe_body(&keys);
    let reply = probe_asset_keys(&env_of(base), &body).expect("a probe");
    json!([{ "name": "folder, folder, file, absent, cannot-hold", "keys": keys, "request": hex(&body), "reply": hex(&reply) }])
}

fn free_replies() -> Value {
    let known = serde_json::to_value(FreeReply { app_data: Some(4_096), stage: Some(9_007_199_254_740_991) }).unwrap();
    let unknown = serde_json::to_value(FreeReply { app_data: None, stage: Some(0) }).unwrap();
    let live = free_pair(std::env::temp_dir().as_path(), std::env::temp_dir().as_path());
    assert!(live.app_data.is_some_and(|n| n <= 9_007_199_254_740_991));
    json!([{ "name": "both known", "reply": known }, { "name": "one unknown", "reply": unknown }])
}

/// N12: operation sequences on a real app data directory, with the entries a listing would
/// show and the probe's answer for the keys they leave.
fn folder_cases() -> Value {
    struct Case {
        name: &'static str,
        ops: Vec<Value>,
        probes: Vec<&'static str>,
    }
    let cases = vec![
        Case {
            name: "written then removed leaves an empty folder",
            ops: vec![json!({"op": "write", "key": "assets/p/q.png"}), json!({"op": "remove", "key": "assets/p/q.png"})],
            probes: vec!["assets/p", "assets/p/q.png", "assets/p/other.png"],
        },
        Case {
            name: "an abandoned writer leaves its temp in its folder",
            ops: vec![json!({"op": "open", "key": "assets/t/incoming-x"})],
            probes: vec!["assets/t", "assets/t/incoming-x"],
        },
        Case {
            name: "an aborted writer keeps the folders chunk 0 made",
            ops: vec![json!({"op": "open", "key": "assets/u/v/incoming-x"}), json!({"op": "abort", "key": "assets/u/v/incoming-x"})],
            probes: vec!["assets/u", "assets/u/v"],
        },
        Case {
            name: "finish refuses a final key outside the writer folder",
            ops: vec![json!({"op": "open", "key": "assets/w/incoming-x"}), json!({"op": "finish", "key": "assets/w/incoming-x", "finalKey": "assets/other.png"})],
            probes: vec!["assets/w", "assets/other.png"],
        },
        Case {
            name: "finish onto a folder fails",
            ops: vec![
                json!({"op": "write", "key": "assets/d/inner.png"}),
                json!({"op": "open", "key": "assets/incoming-y"}),
                json!({"op": "finish", "key": "assets/incoming-y", "finalKey": "assets/d"}),
            ],
            probes: vec!["assets/d", "assets/d/inner.png"],
        },
        Case {
            name: "a written file is a file and its descendants cannot be held",
            ops: vec![json!({"op": "write", "key": "assets/f.png"})],
            probes: vec!["assets/f.png", "assets/f.png/x.png"],
        },
    ];
    let mut out = Vec::new();
    for case in cases {
        let scratch = Scratch::new();
        let base = scratch.path();
        let mut outcomes = Vec::new();
        for (i, op) in case.ops.iter().enumerate() {
            let key = op["key"].as_str().unwrap();
            let writer = format!("{:016x}", i + 1);
            let outcome = match op["op"].as_str().unwrap() {
                "write" => crate::chunked_io::write_chunk_key(base, key, &writer, 0, "AAAA", true, false, None).map(|_| ()),
                "open" => crate::chunked_io::write_chunk_key(base, key, &writer, 0, "AAAA", false, false, None).map(|_| ()),
                "abort" => crate::chunked_io::abort_chunk_key(base, key, &format!("{:016x}", i)),
                "finish" => {
                    let final_key = op["finalKey"].as_str().unwrap();
                    crate::chunked_io::write_chunk_key(base, key, &format!("{:016x}", i), 4, "AAAA", true, false, Some(final_key)).map(|_| ())
                }
                "remove" => crate::app_fs::remove_key(base, key),
                other => panic!("{other}"),
            };
            outcomes.push(json!(if outcome.is_ok() { "ok" } else { "refused" }));
        }
        let probes: Vec<Value> = case
            .probes
            .iter()
            .map(|key| {
                let reply = probe_asset_keys(&env_of(base), &probe_body(&[key])).expect("a probe");
                json!({ "key": key, "answer": reply[0] })
            })
            .collect();
        out.push(json!({ "name": case.name, "ops": case.ops, "outcomes": outcomes, "probes": probes }));
    }
    Value::Array(out)
}

fn s4a_section() -> &'static Value {
    static SECTION: OnceLock<Value> = OnceLock::new();
    SECTION.get_or_init(|| {
        let (locate_replies, leaf_head_replies) = read_replies();
        let (stage_objects_replies, stage_read_replies, stage_len_replies) = stage_replies();
        sorted(&json!({
            "limits": {
                "maxRequestOids": MAX_REQUEST_OIDS,
                "keyCap": KEY_CAP,
                "probeBodyCap": PROBE_BODY_CAP,
                "assetRefCap": ASSET_REF_CAP,
                "refCap": REF_CAP,
                "probeAnswers": { "absent": PROBE_ABSENT, "file": PROBE_FILE, "folder": PROBE_FOLDER, "cannot-hold": PROBE_CANNOT },
            },
            "decisions": decisions_json(),
            "replies": {
                "locate": locate_replies,
                "leafHead": leaf_head_replies,
                "stageObjects": stage_objects_replies,
                "stageRead": stage_read_replies,
                "stageLen": stage_len_replies,
                "probe": probe_replies(),
                "free": free_replies(),
            },
            "folderCases": folder_cases(),
        }))
    })
}

/// A command's answer in a case: the bare string, or the object's `answer`.
fn entry_answer(entry: &Value) -> Option<String> {
    entry.as_str().or_else(|| entry["answer"].as_str()).map(str::to_owned)
}

#[test]
fn s4a_vec_rust_producer_regenerates_the_committed_section_and_carries_every_case_the_plan_names() {
    let built = s4a_section();
    let records = built["decisions"]["records"].as_array().unwrap();
    let decisions = built["decisions"]["cases"].as_array().unwrap();
    assert_eq!(decisions.len(), 13);
    for (i, case) in decisions.iter().enumerate() {
        assert_eq!(case["name"], format!("DS{}", i + 1));
        assert!(records[case["state"]["record"].as_u64().unwrap() as usize].as_str().is_some_and(|hex| !hex.is_empty()));
        assert!(entry_answer(&case["recover"]).is_some() && entry_answer(&case["pullDrop"]).is_some() && entry_answer(&case["addReplacing"]).is_some());
    }
    let answer = |ds: usize, command: &str| entry_answer(&decisions[ds - 1][command]);
    assert_eq!(answer(4, "pullBegin"), Some("pull-pending".into()));
    assert_eq!(answer(6, "pushBeginWith"), Some("pull-pending".into()));
    assert_eq!(answer(11, "pushBeginWithout"), Some("newer".into()));
    assert_eq!(answer(12, "recover"), Some("base-damaged".into()));
    assert_eq!(answer(8, "pullBegin"), Some("order".into()));
    assert_eq!(answer(10, "pullBegin"), Some("needs-choice".into()));
    assert_eq!(decisions[12]["recover"]["stagesRemoved"], 1, "DS13: the orphan stage is removed by recover");
    assert_eq!(decisions[6]["pullBegin"]["packs"], 1, "DS7: the push's pack is handed on");
    assert!(decisions[0].get("pullBegin").is_none() && decisions[5].get("pullBegin").is_none(), "(a): no pullBegin over DS1 and DS6");
    if writing() {
        // `rust_section` carries the `s4a` member, so the S2 producer test writes it; two tests
        // writing one file at once would lose a section.
        return;
    }
    let committed = read_file().expect("syncVectors.json exists and parses");
    assert_eq!(committed["rust"].get("s4a"), Some(built), "regenerate with SYNC_VECTORS_WRITE=1 and review the diff");
}

#[test]
fn s4a_vec_rust_section_is_stable_between_two_worlds() {
    // The section is memoised per process, so a second build proves nothing; rebuild two states
    // from scratch and compare them.
    for n in [4u8, 9] {
        let (mut first, mut second) = (RecordTable::default(), RecordTable::default());
        assert_eq!(decision_case(n, &mut first), decision_case(n, &mut second), "DS{n}");
        assert_eq!(first.records, second.records, "DS{n} records");
    }
}

/// The `ts.s4a` section: bodies the page encodes, which each command's own parser must take, and
/// the key rule's answers, which the probe's guard must not contradict. `None` only when the
/// committed file has no section: the consumer test then fails.
fn ts_s4a() -> Option<Value> {
    read_file()?.get("ts")?.get("s4a").cloned()
}

fn unhex_all(values: &Value) -> Vec<Vec<u8>> {
    values.as_array().map(|items| items.iter().map(|v| unhex(v.as_str().expect("hex"))).collect()).unwrap_or_default()
}

/// Runs every body of `ts.s4a.bodies` and every key case through Rust's own parsers.
fn consume_ts_s4a(ts: &Value) {
    let bodies = &ts["bodies"];
    // An empty or missing family fails: each loop below would otherwise pass over nothing.
    for family in ["locate", "leafHead", "stageObjects", "stageRead", "addReplacing", "pullBegin", "probe"] {
        assert!(bodies[family].as_array().is_some_and(|items| !items.is_empty()), "ts.s4a.bodies.{family} holds at least one case");
    }
    assert!(ts["keyCases"].as_object().is_some_and(|cases| !cases.is_empty()), "ts.s4a.keyCases holds at least one key");
    assert!(ts["limits"].is_object(), "ts.s4a.limits is present");
    let rig = ds(3);
    let mut lease = viewed(&rig);
    for body in unhex_all(&bodies["locate"]) {
        assert!(super::view::run_locate(&mut lease, &body).is_ok(), "a locate body the page encodes");
    }
    for body in unhex_all(&bodies["leafHead"]) {
        assert!(super::view::run_leaf_head(&mut lease, &RealOps, &body).is_ok(), "a leaf_head body");
    }
    for body in unhex_all(&bodies["stageObjects"]) {
        let reply = run_stage_objects(&mut lease, &RealOps, &body);
        assert!(reply.is_ok(), "a stage_objects body: {reply:?}");
    }
    for body in unhex_all(&bodies["stageRead"]) {
        assert!(matches!(run_stage_read(&mut lease, &body), Ok(_)), "a stage_read body");
    }
    for body in unhex_all(&bodies["addReplacing"]) {
        assert_ne!(run_pull_add_replacing(&mut lease, &RealOps, &body), Err(SessionCode::BadRequest), "an add_replacing entry");
    }
    for body in unhex_all(&bodies["pullBegin"]) {
        assert_ne!(run_pull_begin(&mut lease, &RealOps, &body, 6), Err(SessionCode::BadRequest), "a pull_begin body");
    }
    let scratch = Scratch::new();
    for case in bodies["probe"].as_array().unwrap() {
        let body = unhex(case["body"].as_str().unwrap());
        let keys = case["keys"].as_array().unwrap().len();
        assert_eq!(probe_asset_keys(&env_of(scratch.path()), &body).unwrap().len(), keys, "a probe body the page encodes");
    }
    for (key, platforms) in ts["keyCases"].as_object().unwrap() {
        let platforms = platforms.as_str().unwrap();
        for (letter, windows) in [('p', false), ('w', true)] {
            if platforms.contains(letter) {
                let env = AssetEnv { base: scratch.path(), open: &super::push::open_asset_file, windows };
                assert!(key.len() <= KEY_CAP && asset_path(&env, key).is_some(), "the probe's guard admits every key rule 1 admits: {key:?}");
            }
        }
    }
    let limits = &ts["limits"];
    assert!(limits["pullOidBatch"].as_u64().unwrap() <= MAX_REQUEST_OIDS as u64);
    assert_eq!(limits["keyCap"].as_u64().unwrap(), KEY_CAP as u64);
    assert_eq!(limits["probeBodyCap"].as_u64().unwrap(), PROBE_BODY_CAP as u64);
}

#[test]
fn s4a_vec_rust_consumes_the_ts_section_when_the_page_has_produced_it() {
    let ts = ts_s4a().expect("a ts.s4a section: run the TS producer with SYNC_VECTORS_WRITE=1");
    consume_ts_s4a(&ts);
}

#[test]
fn s4a_vec_the_consumer_takes_a_section_in_the_documented_shape() {
    let rig = ds(3);
    let a_pack = id('a');
    let oids = plant_pack(&rig, &a_pack, &[(3, plain_of(100, 1))]);
    let join = |oids: &[super::ids::Id32]| hex(&oids.iter().flat_map(|oid| oid.as_bytes().iter().copied()).collect::<Vec<u8>>());
    let ts = json!({
        "bodies": {
            "locate": [join(&oids)],
            "leafHead": [join(&oids)],
            "stageObjects": [hex(&stage_body('t', &oids))],
            "stageRead": [hex(&read_body('t', &oids[0], 0))],
            "addReplacing": [hex(&replacing_body("assets/a.png", None, "t-1"))],
            "pullBegin": [hex(&begin_body('t'))],
            "probe": [{ "keys": ["assets/a.png", "assets/b/c.png"], "body": hex(&probe_body(&["assets/a.png", "assets/b/c.png"])) }],
        },
        "keyCases": { "assets/a.png": "pw", "assets/a:b.png": "p", "docs/x.png": "" },
        "limits": { "pullOidBatch": 512, "keyCap": KEY_CAP, "probeBodyCap": PROBE_BODY_CAP },
    });
    consume_ts_s4a(&ts);
    drop(rig);
}

// ---------------------------------------------------------------- S4b-1 vectors, the Rust half

/// The six records of S4a's real `begin_pull`, as `base_read` showed them (hex), frozen: once `rust.s4b.frozen` is
/// committed it is read back and never rebuilt, so no later writer can move what S4a wrote. The first generation takes
/// them from the committed `rust.s4a` records that carry the S4a form `"sideStarted":false`.
fn frozen_records() -> Vec<String> {
    let committed = read_file().expect("syncVectors.json exists and parses");
    if let Some(held) = committed["rust"]["s4b"]["frozen"]["records"].as_array() {
        return held.iter().map(|record| record.as_str().expect("a hex string").to_owned()).collect();
    }
    let needle = hex(br#""sideStarted":false"#);
    committed["rust"]["s4a"]["decisions"]["records"]
        .as_array()
        .expect("committed rust.s4a records")
        .iter()
        .filter_map(Value::as_str)
        .filter(|record| record.match_indices(&needle).any(|(at, _)| at % 2 == 0))
        .map(str::to_owned)
        .collect()
}

/// The record file S4a's writer made for a frozen `base_read` reply: its summary without `table`, plus the members
/// `base_read` leaves out.
fn raw_record_of(frozen: &str) -> Value {
    let bytes = unhex(frozen);
    let len = u32::from_le_bytes(bytes[1..5].try_into().unwrap()) as usize;
    let mut record: Value = serde_json::from_slice(&bytes[5..5 + len]).expect("a summary");
    let members = record.as_object_mut().unwrap();
    members.remove("table");
    for member in ["bad", "seen", "gc"] {
        members.insert(member.into(), json!({}));
    }
    members.insert("runSeq".into(), json!(0));
    record
}

/// DS4's world with the record file replaced by a frozen S4a record.
fn frozen_world(index: usize) -> Rig {
    let rig = ds(4);
    fs::write(rig.base_path(), serde_json::to_vec(&raw_record_of(&frozen_records()[index])).unwrap()).unwrap();
    rig
}

/// DS19 is the frozen S4a record of a pull pending over a base (the DS4 shape); every other state is a real one.
fn s4b_world(n: u8) -> Rig {
    if n == 19 {
        frozen_world(1)
    } else {
        ds(n)
    }
}

/// The plan's name of decision state `n`: 23 and 24 are DS22b and DS23.
fn ds_name(n: u8) -> String {
    match n {
        23 => "DS22b".to_owned(),
        24 => "DS23".to_owned(),
        other => format!("DS{other}"),
    }
}

/// The answers of N16-N21 and of the S4a commands over one decision state, each on a world of its own.
fn commit_case(n: u8, table: &mut RecordTable) -> Value {
    let world = s4b_world(n);
    let hex = record_hex(&world);
    let (roots, newer) = roots_case(&world);
    let state = (hex.clone(), stage_dirs(&world));
    let mut case = Map::new();
    case.insert("name".into(), json!(ds_name(n)));
    let mut shown = json!({ "record": table.id(hex), "roots": roots, "newer": newer });
    if !state.1.is_empty() {
        shown["stageDirs"] = json!(state.1);
    }
    case.insert("state".into(), shown);
    drop(world);
    let commands: Vec<(&str, Box<dyn Fn(&mut Lease<'_>) -> String>)> = vec![
        ("committing", Box::new(|l| answer_text(&run_pull_committing(l, &RealOps, &committing_body("st-new", &['c'], Some("om-2")))))),
        ("uncommit", Box::new(|l| answer_text(&run_pull_uncommit(l, &RealOps)))),
        ("landed", Box::new(|l| answer_text(&run_pull_landed(l, &RealOps)))),
        ("sideStarted", Box::new(|l| answer_text(&run_pull_side_started(l, &RealOps, &side_body("side.hypa-vector"))))),
        ("itemFailed", Box::new(|l| answer_text(&run_pull_item_failed(l, &RealOps, &failed_body("asset", "assets/a.png"))))),
        ("advance", Box::new(|l| answer_text(&run_pull_advance(l, &RealOps, &table_bytes())))),
        ("pullBegin", Box::new(|l| answer_text(&run_pull_begin(l, &RealOps, &begin_body('t'), 6)))),
        ("pushBegin", Box::new(|l| answer_text(&run_begin(l, &RealOps, snap_c(), None, 8)))),
        (
            "recover",
            Box::new(|l| match run_recover(l, &RealOps) {
                Ok(reply) => format!("ok:{}", reply.action),
                Err(code) => code.as_str().to_owned(),
            }),
        ),
        ("pullDrop", Box::new(|l| answer_text(&run_pull_drop(l, &RealOps)))),
    ];
    for (name, run) in &commands {
        let rig = s4b_world(n);
        let mut lease = viewed(&rig);
        let answer = run(&mut lease);
        drop(lease);
        case.insert((*name).into(), delta(table, &rig, &state, answer, Map::new()));
    }
    Value::Object(case)
}

/// 22 to 24 are the plan's DS22, DS22b and DS23 (the states of a dropped pull).
const S4B_STATES: [u8; 11] = [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];

fn s4b_decisions_json() -> Value {
    let mut table = RecordTable::default();
    let cases: Vec<Value> = S4B_STATES.iter().map(|n| commit_case(*n, &mut table)).collect();
    json!({ "records": table.records, "cases": cases })
}

/// A request key of the flush: the tree is named by its folder with a trailing `/`.
fn flush_key_of(key: &str) -> FlushKey {
    if key == "derived/chromemory-vectors/" {
        FlushKey::Tree
    } else {
        FlushKey::File(key.to_owned())
    }
}

fn step_text(step: &SyncStep) -> String {
    match step {
        SyncStep::File(key) => format!("f:{key}"),
        SyncStep::Dir(key) => format!("d:{key}"),
    }
}

/// `flush_plan` over request keys and a tree: the plan of each entry, and the distinct syncs of the call in the order
/// they are made (a directory once; a file as often as its entry names it).
fn flush_plan_cases() -> Value {
    let key = |name: &str| format!("derived/chromemory-vectors/{name}");
    let full = TreeWorld {
        dirs: ["derived", "derived/chromemory-vectors", "a", "b", "b/c", "d"].iter().map(|d| if d.starts_with("derived") { (*d).to_owned() } else { key(d) }).collect(),
        files: ["top.bin", "b/c/f2.bin", "a/f1.bin"].iter().map(|f| key(f)).collect(),
    };
    let derived = TreeWorld { dirs: vec!["derived".into()], files: Vec::new() };
    let empty = TreeWorld::default();
    let tree = "derived/chromemory-vectors/";
    let cases: Vec<(&str, Vec<String>, &TreeWorld)> = vec![
        ("a nested key", vec!["assets/p/q/a.png".into()], &derived),
        ("two keys of one folder and an inlay", vec!["assets/p/a.png".into(), "assets/p/b.png".into(), "inlays/m-1".into()], &derived),
        ("a tree with nested, created and empty folders", vec![tree.into()], &full),
        ("an absent tree under derived", vec![tree.into()], &derived),
        ("an absent tree and no derived", vec![tree.into()], &empty),
        ("a file of the tree, then the tree", vec![key("a/f1.bin"), tree.into()], &full),
    ];
    let out: Vec<Value> = cases
        .into_iter()
        .map(|(name, entries, world)| {
            let keys: Vec<FlushKey> = entries.iter().map(|entry| flush_key_of(entry)).collect();
            let plan: Vec<Vec<String>> = flush_plan(&keys, world).iter().map(|steps| steps.iter().map(step_text).collect()).collect();
            let mut syncs: Vec<String> = Vec::new();
            for step in plan.iter().flatten() {
                if step.starts_with("f:") || !syncs.contains(step) {
                    syncs.push(step.clone());
                }
            }
            json!({ "name": name, "entries": entries, "world": { "dirs": world.dirs, "files": world.files }, "plan": plan, "syncs": syncs })
        })
        .collect();
    Value::Array(out)
}

/// `pull_flush` over a real app data directory: the request, the reply bytes per status and every refusal with its code.
fn flush_replies() -> Value {
    let app = Scratch::new();
    let base = app.path();
    write_key(base, "assets/f.png", "00000000000000aa", true);
    std::fs::create_dir_all(base.join("assets/dir")).unwrap();
    write_key(base, "inlays/m-abc", "00000000000000ab", true);
    write_key(base, "inlays/b-abc", "00000000000000ac", true);
    write_key(base, "derived/chromemory-vectors/a/f1.bin", "00000000000000ad", true);
    let bare = Scratch::new();
    let rig = ds(4);
    let mut lease = viewed(&rig);
    let mut run = |name: &str, root: &std::path::Path, keys: &[&str]| {
        let body = probe_body(keys);
        let reply = run_pull_flush(&mut lease, &RealOps, &env_of(root), &body).expect("a flush reply");
        json!({ "name": name, "keys": keys, "request": hex(&body), "reply": hex(&reply) })
    };
    let tree = "derived/chromemory-vectors/";
    let cases = vec![
        run("flushed, absent, failed", base, &["assets/f.png", "assets/n.png", "assets/dir"]),
        run("every prefix and the tree", base, &["assets/f.png", "inlays/m-abc", "inlays/b-abc", "derived/chromemory-vectors/a/f1.bin", tree]),
        run("an absent tree", bare.path(), &[tree]),
        run("an empty request", base, &[]),
    ];
    let mut bad = |name: &str, body: &[u8]| json!({ "name": name, "request": hex(body), "code": answer_text(&run_pull_flush(&mut lease, &RealOps, &env_of(base), body)) });
    let one = |key: &str| probe_body(&[key]);
    let long_key = format!("assets/{}", "a".repeat(KEY_CAP));
    let mut refused = vec![
        bad("a key that is not UTF-8", &[2, 0, 0, 0, 0xff, 0xfe]),
        bad("a key cut short", &[9, 0, 0, 0, b'a']),
        bad("a key over the key cap", &one(&long_key)),
        bad("a key outside the prefixes", &one("docs/x.png")),
        bad("the tree folder without its slash", &one("derived/chromemory-vectors")),
        bad("another tree", &one("derived/other/")),
        bad("a key the addressable rules refuse", &one("assets/../x")),
        bad("an inlay key the addressable rules refuse", &one("inlays/m-1/../x")),
    ];
    let huge = over_cap_body();
    let many = probe_body(&vec!["assets/a.png"; MAX_REQUEST_OIDS + 1]);
    let mut large = |name: &str, body: &[u8], generate: Value| {
        json!({ "name": name, "generate": generate, "code": answer_text(&run_pull_flush(&mut lease, &RealOps, &env_of(base), body)) })
    };
    refused.push(large("a body over the body cap", &huge, json!({ "key": format!("assets/{}", "a".repeat(100)), "count": 40_000, "bytesOver": huge.len() - PROBE_BODY_CAP })));
    refused.push(large("more entries than the request cap", &many, json!({ "key": "assets/a.png", "count": MAX_REQUEST_OIDS + 1 })));
    drop(lease);
    let none = ds(3);
    let mut lease = viewed(&none);
    let body = probe_body(&["assets/f.png"]);
    refused.push(json!({ "name": "no pull pending", "request": hex(&body), "code": answer_text(&run_pull_flush(&mut lease, &RealOps, &env_of(base), &body)) }));
    json!({
        "statuses": { "flushed": FLUSH_FLUSHED, "absent": FLUSH_ABSENT, "failed": FLUSH_FAILED },
        "cases": cases,
        "refused": refused,
    })
}

/// What `base_read` answers over a record the new reader meets: S4a's own form, each lenient arm, the new members and
/// the shapes it keeps damaged. Every case names the record file's text and the reply bytes.
fn base_read_replies() -> Value {
    let frozen = frozen_records();
    let seed = raw_record_of(&frozen[2]);
    fn pending(record: &mut Value) -> &mut Map<String, Value> {
        record["pending"].as_object_mut().unwrap()
    }
    let cases: Vec<(&str, Box<dyn Fn(&mut Value)>)> = vec![
        ("s4aFalse", Box::new(|_| {})),
        ("sideAbsent", Box::new(move |v| drop(pending(v).remove("sideStarted")))),
        ("sideNull", Box::new(move |v| drop(pending(v).insert("sideStarted".into(), Value::Null)))),
        ("sideId", Box::new(move |v| drop(pending(v).insert("sideStarted".into(), json!("side.iris"))))),
        ("sideTrue", Box::new(move |v| drop(pending(v).insert("sideStarted".into(), json!(true))))),
        ("failedCounted", Box::new(|v| v["pending"]["replacing"][0]["failed"] = json!(3))),
        (
            "committed",
            Box::new(move |v| {
                let members = pending(v);
                members.insert("committing".into(), json!(true));
                members.insert("baseState".into(), json!("st-after"));
                members.insert("lineage".into(), json!([id('a').as_str(), id('b').as_str()]));
                members.insert("omittedList".into(), json!("om-1"));
            }),
        ),
        ("lineageBad", Box::new(move |v| drop(pending(v).insert("lineage".into(), json!(["x"]))))),
        ("flushOwedTrue", Box::new(|v| v["flushOwed"] = json!(true))),
        ("flushOwedFalse", Box::new(|v| v["flushOwed"] = json!(false))),
        ("flushOwedBad", Box::new(|v| v["flushOwed"] = json!("yes"))),
    ];
    let replies: Vec<Value> = cases
        .iter()
        .map(|(name, edit)| {
            let rig = ds(4);
            let mut record = seed.clone();
            edit(&mut record);
            let text = serde_json::to_string(&record).unwrap();
            fs::write(rig.base_path(), &text).unwrap();
            json!({ "name": name, "record": text, "reply": record_hex(&rig) })
        })
        .collect();
    Value::Array(replies)
}

fn s4b_section() -> &'static Value {
    static SECTION: OnceLock<Value> = OnceLock::new();
    SECTION.get_or_init(|| {
        sorted(&json!({
            "decisions": s4b_decisions_json(),
            "frozen": { "records": frozen_records() },
            "flushPlan": flush_plan_cases(),
            "replies": { "baseRead": base_read_replies(), "flush": flush_replies() },
        }))
    })
}

#[test]
fn s4b_vec_rust_producer_regenerates_the_committed_section_and_carries_every_case_the_plan_names() {
    let built = s4b_section();
    let cases = built["decisions"]["cases"].as_array().unwrap();
    let names: Vec<&str> = cases.iter().map(|case| case["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["DS14", "DS15", "DS16", "DS17", "DS18", "DS19", "DS20", "DS21", "DS22", "DS22b", "DS23"]);
    let answer = |ds: usize, command: &str| entry_answer(&cases[ds - 14][command]);
    assert_eq!(answer(14, "committing"), Some("order".into()));
    assert_eq!(answer(14, "uncommit"), Some("ok".into()));
    assert_eq!(answer(14, "landed"), Some("ok".into()));
    assert_eq!(answer(14, "sideStarted"), Some("order".into()));
    assert_eq!(answer(14, "pushBegin"), Some("pull-pending".into()));
    assert_eq!(answer(14, "pullDrop"), Some("order".into()), "a committing pull is never dropped");
    assert_eq!(answer(15, "committing"), Some("ok".into()));
    assert_eq!(answer(15, "uncommit"), Some("order".into()));
    assert_eq!(answer(16, "landed"), Some("ok".into()));
    assert_eq!(answer(16, "sideStarted"), Some("ok".into()));
    assert_eq!(answer(16, "itemFailed"), Some("internal".into()), "DS16 names no entry");
    assert_eq!(answer(16, "advance"), Some("ok".into()));
    assert_eq!(answer(16, "recover"), Some("ok:none".into()), "a landed pull pending is kept by recover");
    assert_eq!(answer(17, "itemFailed"), Some("ok".into()));
    assert_eq!(answer(18, "advance"), Some("order".into()), "the pending is gone");
    assert_eq!(answer(18, "pushBegin"), Some("ok".into()), "no pull pending after the advance");
    assert_eq!(answer(19, "committing"), Some("ok".into()), "S4a's record takes the new commands");
    assert_eq!(answer(19, "landed"), Some("order".into()));
    for command in ["committing", "uncommit", "landed", "sideStarted", "itemFailed", "advance", "recover", "pullDrop"] {
        assert_eq!(answer(20, command), Some("base-damaged".into()), "DS20 {command}");
        assert_eq!(answer(21, command), Some("base-damaged".into()), "DS21 {command}");
    }
    assert_eq!(answer(22, "pullDrop"), Some("order".into()), "DS22: no pull pending after the drop");
    assert_eq!(answer(22, "pullBegin"), Some("ok".into()));
    assert_eq!(answer(23, "pullDrop"), Some("ok".into()), "DS22b: a pull pending again");
    assert_eq!(answer(23, "committing"), Some("ok".into()));
    assert_eq!(answer(24, "advance"), Some("order".into()), "DS23: the pending is gone");
    if writing() {
        // `rust_section` carries the `s4b` member, so the S2 producer test writes it.
        return;
    }
    let committed = read_file().expect("syncVectors.json exists and parses");
    assert_eq!(committed["rust"].get("s4b"), Some(built), "regenerate with SYNC_VECTORS_WRITE=1 and review the diff");
}

#[test]
fn s4b_vec_rust_section_is_stable_between_two_worlds() {
    for n in [14u8, 18, 19] {
        let (mut first, mut second) = (RecordTable::default(), RecordTable::default());
        assert_eq!(commit_case(n, &mut first), commit_case(n, &mut second), "DS{n}");
        assert_eq!(first.records, second.records, "DS{n} records");
    }
}

#[test]
fn s4b_vec_the_frozen_records_are_s4as_six_false_form_records_and_the_new_reader_shows_them_unchanged() {
    let frozen = frozen_records();
    assert_eq!(frozen.len(), 6, "the six records of S4a's real begin_pull");
    let needle = hex(br#""sideStarted":false"#);
    for (i, record) in frozen.iter().enumerate() {
        assert_eq!(&record[..2], "00", "frozen {i} is a parsed record");
        assert!(record.contains(&needle), "frozen {i} carries S4a's false form");
        assert!(!record.contains(&hex(b"\"failed\"")) && !record.contains(&hex(b"\"lineage\":[\"")), "frozen {i} predates the S4b members");
    }
    // The S4b reader over a frozen record answers the very bytes S4a answered.
    for (i, record) in frozen.iter().enumerate() {
        let rig = ds(4);
        fs::write(rig.base_path(), serde_json::to_vec(&raw_record_of(record)).unwrap()).unwrap();
        assert_eq!(&record_hex(&rig), record, "frozen {i}");
    }
    // S4a's own writer still writes the false form: the S4b producer left `rust.s4a` in place.
    let committed = read_file().expect("syncVectors.json exists and parses");
    let s4a: Vec<&str> = committed["rust"]["s4a"]["decisions"]["records"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
    for record in &frozen {
        assert!(s4a.contains(&record.as_str()), "a frozen record is still one of rust.s4a's");
    }
}

#[test]
fn s4b_lenient_base_read_replies_decode_each_arm_as_the_plan_states() {
    let replies = base_read_replies();
    let by = |name: &str| replies.as_array().unwrap().iter().find(|case| case["name"] == name).unwrap_or_else(|| panic!("{name}")).clone();
    let summary = |name: &str| -> Option<Value> {
        let bytes = unhex(by(name)["reply"].as_str().unwrap());
        (bytes[0] == 0).then(|| serde_json::from_slice::<Value>(&bytes[5..5 + u32::from_le_bytes(bytes[1..5].try_into().unwrap()) as usize]).unwrap())
    };
    assert_eq!(summary("s4aFalse").unwrap()["pending"]["sideStarted"], json!(false), "S4a's form is shown as S4a showed it");
    assert!(summary("sideAbsent").unwrap()["pending"].get("sideStarted").is_none(), "absence is kept absent, never invented");
    assert!(summary("sideNull").unwrap()["pending"].get("sideStarted").is_none());
    assert_eq!(summary("sideId").unwrap()["pending"]["sideStarted"], json!("side.iris"));
    assert!(summary("sideTrue").is_none(), "true is base-damaged and the record is kept");
    assert!(summary("lineageBad").is_none());
    let failed = summary("failedCounted").unwrap();
    assert_eq!(failed["pending"]["replacing"][0]["failed"], json!(3));
    assert!(summary("s4aFalse").unwrap()["pending"]["replacing"][0].get("failed").is_none(), "zero is not shown");
    let committed = summary("committed").unwrap();
    assert_eq!(committed["pending"]["omittedList"], json!("om-1"));
    assert_eq!(committed["pending"]["lineage"], json!([id('a').as_str(), id('b').as_str()]));
    assert_eq!(summary("flushOwedTrue").unwrap()["flushOwed"], json!(true), "an owed flush is shown to the page");
    assert_eq!(summary("flushOwedFalse").unwrap()["flushOwed"], json!(false), "a false member is read as false, not dropped");
    assert!(summary("s4aFalse").unwrap().get("flushOwed").is_none(), "a record without the member reads as before");
    assert!(summary("committed").unwrap().get("flushOwed").is_none());
    assert!(summary("flushOwedBad").is_none(), "a member that is no boolean is base-damaged and the record is kept");
}

fn flush_section() -> Value {
    s4b_section()["replies"]["flush"].clone()
}

#[test]
fn s4bd_vec_flush_replies_carry_every_status_and_every_refusal_the_plan_names() {
    let section = flush_section();
    assert_eq!(section["statuses"], json!({ "flushed": 0, "absent": 1, "failed": 2 }));
    let reply_of = |name: &str| -> Vec<u8> {
        let case = section["cases"].as_array().unwrap().iter().find(|case| case["name"] == name).unwrap_or_else(|| panic!("{name}"));
        unhex(case["reply"].as_str().unwrap())
    };
    assert_eq!(reply_of("flushed, absent, failed"), [FLUSH_FLUSHED, FLUSH_ABSENT, FLUSH_FAILED]);
    assert_eq!(reply_of("every prefix and the tree"), [FLUSH_FLUSHED; 5]);
    assert_eq!(reply_of("an absent tree"), [FLUSH_FLUSHED]);
    assert_eq!(reply_of("an empty request"), Vec::<u8>::new());
    let refused = section["refused"].as_array().unwrap();
    assert_eq!(refused.len(), 11);
    for case in refused {
        let want = if case["name"] == "no pull pending" { "order" } else { "bad-request" };
        assert_eq!(case["code"], want, "{}", case["name"]);
    }
}

#[test]
fn s4bd_vec_flush_plan_cases_decode_to_the_ordered_syncs_the_plan_names() {
    let plans = s4b_section()["flushPlan"].clone();
    let plans = plans.as_array().unwrap();
    assert_eq!(plans.len(), 6);
    let by = |name: &str| plans.iter().find(|case| case["name"] == name).unwrap_or_else(|| panic!("{name}")).clone();
    assert_eq!(by("a nested key")["plan"], json!([["f:assets/p/q/a.png", "d:assets/p/q", "d:assets/p", "d:assets", "d:"]]));
    assert_eq!(
        by("two keys of one folder and an inlay")["syncs"],
        json!(["f:assets/p/a.png", "d:assets/p", "d:assets", "d:", "f:assets/p/b.png", "f:inlays/m-1", "d:inlays"])
    );
    let tree = by("a tree with nested, created and empty folders");
    let steps = tree["plan"][0].as_array().unwrap();
    assert_eq!(steps.first().unwrap(), "f:derived/chromemory-vectors/a/f1.bin");
    assert_eq!(&steps[3..], &[json!("d:derived/chromemory-vectors/b/c"), json!("d:derived/chromemory-vectors/a"), json!("d:derived/chromemory-vectors/b"), json!("d:derived/chromemory-vectors/d"), json!("d:derived/chromemory-vectors"), json!("d:derived"), json!("d:")]);
    assert_eq!(by("an absent tree under derived")["plan"], json!([["d:derived", "d:"]]));
    assert_eq!(by("an absent tree and no derived")["plan"], json!([["d:"]]));
    assert_eq!(by("a file of the tree, then the tree")["syncs"][0], "f:derived/chromemory-vectors/a/f1.bin");
}
