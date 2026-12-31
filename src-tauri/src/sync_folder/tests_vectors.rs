//! S2-VEC, the Rust half: this side produces the `rust` section of `syncVectors.json`
//! (TS opens every envelope, the pack and the index in it) and consumes the `ts`
//! section (keys, oids and ids the TS side derives). Each producer regenerates its
//! section in an ordinary run and compares decoded values with the committed file; the
//! file is written only under `SYNC_VECTORS_WRITE=1`, so a CRLF checkout cannot fail it.
//! `cargo test --lib sync_folder::tests_vectors` selects them. Synthetic data only.

use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Map, Value};

use super::base::{decode_base, is_token, BaseFile, BaseInfo, BaseState, ASSET_REF_CAP, REF_CAP};
use super::check::{CheckBeginReply, CheckStepReply};
use super::clean::{ApplyReply, Chosen, Held, Item, ListReply};
use super::gc::{
    index_key, AgeEntry, Ages, Gap, NamedSync, RetentionReply, SweepReply, Tally, Waiting, GRACE_MS,
};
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
        "s5": s5_section().clone(),
        "s6": s6_section().clone(),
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

/// The longest JSON part of one printed line.
const PRINTED_PART_CHARS: usize = 59_900;
/// The most differing paths a failure names.
const NAMED_PATHS: usize = 20;

/// Compares a built `rust` section with the committed one. A difference prints the built section,
/// so the file can be regenerated from a log, and fails naming where they differ.
fn assert_committed(section: &str, committed: Option<&Value>, built: &Value) {
    if committed == Some(built) {
        return;
    }
    let chars: Vec<char> = serde_json::to_string(built).expect("json").chars().collect();
    let parts: Vec<String> = chars.chunks(PRINTED_PART_CHARS).map(|part| part.iter().collect()).collect();
    for (i, part) in parts.iter().enumerate() {
        if parts.len() == 1 {
            println!("SYNC_VECTORS_RUST {section} {part}");
        } else {
            println!("SYNC_VECTORS_RUST {section} {}/{} {part}", i + 1, parts.len());
        }
    }
    let mut paths = Vec::new();
    match committed {
        Some(committed) => differing_paths(section, committed, built, &mut paths),
        None => paths.push(section.to_owned()),
    }
    panic!(
        "section {section} differs from syncVectors.json at {}; regenerate with SYNC_VECTORS_WRITE=1 and review the diff",
        paths.join(", ")
    );
}

fn differing_paths(path: &str, old: &Value, new: &Value, out: &mut Vec<String>) {
    if old == new || out.len() >= NAMED_PATHS {
        return;
    }
    match (old, new) {
        (Value::Object(a), Value::Object(b)) => {
            let mut keys: Vec<&String> = a.keys().chain(b.keys()).collect();
            keys.sort();
            keys.dedup();
            for key in keys {
                let child = format!("{path}.{key}");
                match (a.get(key), b.get(key)) {
                    (Some(x), Some(y)) => differing_paths(&child, x, y, out),
                    _ if out.len() < NAMED_PATHS => out.push(child),
                    _ => {}
                }
            }
        }
        (Value::Array(a), Value::Array(b)) if a.len() == b.len() => {
            for (i, (x, y)) in a.iter().zip(b).enumerate() {
                differing_paths(&format!("{path}[{i}]"), x, y, out);
            }
        }
        _ => out.push(path.to_owned()),
    }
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
    assert_committed("rust", committed.get("rust"), &built);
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

use super::push::{
    asset_path, check_root_body, parse_push_begin, run_advance, run_base_read, run_begin, run_flush_pack, run_hash_assets, run_prepare, run_publish_root,
    run_push_begin, run_recover, run_repair_begin, run_verify, AssetEnv, BodyCheck, PushBeginBody, KEY_CAP, KNOWN_REQ, KNOWN_UNIT_TYPES, MAX_CODEC, MAX_FRAME_FMT,
    MAX_SIDE_VERSION,
};
use super::pull::{
    flush_plan, free_pair, probe_asset_keys, run_pull_add_replacing, run_pull_advance, run_pull_begin, run_pull_committing, run_pull_drop,
    run_pull_flush, run_pull_item_failed, run_pull_landed, run_pull_side_started, run_pull_uncommit, run_stage_objects, run_stage_read,
    parse_committing, parse_held_body, parse_pull_begin, run_choice_drop, run_held_side, BeginBody, CommittingBody, HeldBody, LandedBody, FlushKey, FreeReply, SyncStep, TreeWorld, FLUSH_ABSENT, FLUSH_FAILED, FLUSH_FLUSHED, PROBE_ABSENT, PROBE_BODY_CAP, PROBE_CANNOT,
    PROBE_FILE, PROBE_FOLDER,
};
use super::session::{Lease, SessionCode};
use super::test_util::{filler_list, full_root_body, Scratch};
use super::tests_pull::{
    begin_body, committing_body, ds, env_of, failed_body, over_cap_body, plant_pack, probe_body, read_body, replacing_body, side_body, stage_body,
    stage_dirs, statuses, table_bytes, viewed, write_key, adopt_first, advance_marked, closure_bytes, damage, file_of, flip_file, held_body, landed_with,
    over_pull, over_push, plant_root, pull_body, pulled_over_part, push_body, put_one, record, rjson, snap,
};
use super::tests_session::{folder, id, Rig};
use super::view::{encode_locates, encode_reads, leaf_head, locate, BadSet, ViewCache, FRAME_HEADER_BYTES, MAX_REQUEST_OIDS, run_view};
use crate::asset_batch::addressable_violation;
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

/// What the vector file holds in place of each bucket list of a `full_root_body`. The page's vector
/// test expands them; neither can occur in hex or in such a body.
const STORED_ASSETS: &str = "~A256~";
const STORED_INLAYS: &str = "~I64~";
const STORED_FILLERS: [(&str, usize, &str); 2] = [("assets", 256, STORED_ASSETS), ("inlays", 64, STORED_INLAYS)];

/// The JSON text of a bucket list as a root plaintext holds it.
fn filler_text(len: usize) -> Vec<u8> {
    serde_json::to_vec(&filler_list(len)).expect("json")
}

/// A root plaintext as the vector file holds it: its hex, each filler list replaced by its marker.
fn stored_root_hex(plain: &[u8]) -> String {
    STORED_FILLERS.iter().fold(hex(plain), |out, (_, len, marker)| out.replace(&hex(&filler_text(*len)), marker))
}

/// A root body as the vector file holds it, each filler list replaced by its marker.
fn stored_root_body(mut body: Value) -> Value {
    for (key, len, marker) in STORED_FILLERS {
        if body.get(key) == Some(&json!(filler_list(len))) {
            body[key] = json!(marker);
        }
    }
    body
}

#[test]
fn vec_a_stored_root_expands_to_the_body_it_came_from() {
    let body = full_root_body(id('a').as_str(), folder().as_str(), None, &[], &[], &"0".repeat(52));
    let plain = serde_json::to_vec(&body).unwrap();
    let stored = stored_root_hex(&plain);
    assert!(stored.len() < plain.len() / 4, "the lists are not stored");
    let expanded = STORED_FILLERS.iter().fold(stored, |out, (_, len, marker)| {
        assert_eq!(out.matches(marker).count(), 1, "{marker}");
        out.replace(marker, &hex(&filler_text(*len)))
    });
    assert_eq!(unhex(&expanded), plain);
    let mut back = stored_root_body(body.clone());
    for (key, len, marker) in STORED_FILLERS {
        assert_eq!(back[key], json!(marker), "{key}");
        back[key] = json!(filler_list(len));
    }
    assert_eq!(back, body);
}

/// The roots of the view as `snapId:state:plain`, the plain as stored hex or `-`, sorted by snapId.
fn roots_case(rig: &Rig) -> (Vec<String>, bool) {
    let lease = viewed(rig);
    let view = lease.session().run_view().data().expect("a view");
    let mut roots: Vec<String> = view
        .roots
        .iter()
        .map(|root| {
            let (state, plain) = match &root.state {
                super::view::RootState::Ok(plain) => ("ok", stored_root_hex(plain)),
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
    let known = serde_json::to_value(FreeReply { app_data: Some(4_096), stage: Some(9_007_199_254_740_991), folder: Some(8_192) }).unwrap();
    let unknown = serde_json::to_value(FreeReply { app_data: None, stage: Some(0), folder: None }).unwrap();
    let live = free_pair(std::env::temp_dir().as_path(), std::env::temp_dir().as_path(), None);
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
    assert_committed("s4a", committed["rust"].get("s4a"), built);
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
                assert!(addressable_violation(key, windows).is_none(), "the key guard admits every key rule 1 admits: {key:?}");
                // A Windows host cannot hold a key only POSIX admits (`a:` is a drive prefix there), so it resolves no path for one.
                if cfg!(windows) && !windows && addressable_violation(key, true).is_some() {
                    continue;
                }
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
        ("landed", Box::new(|l| answer_text(&run_pull_landed(l, &RealOps, b"{}")))),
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
    assert_committed("s4b", committed["rust"].get("s4b"), built);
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

// ---------------------------------------------------------------- S5 vectors, the Rust half

/// The plan's decision states DS24 to DS48 (DS32m and DS48b are second states of DS32 and DS48), then DS49 to DS58,
/// the refusals of the commands, in order.
const S5_STATES: [&str; 37] = [
    "DS24", "DS25", "DS26", "DS27", "DS28", "DS29", "DS30", "DS31", "DS32", "DS32m", "DS33", "DS34", "DS35", "DS36", "DS37", "DS38", "DS39", "DS40",
    "DS41", "DS42", "DS43", "DS44", "DS45", "DS46", "DS47", "DS48", "DS48b",
    "DS49", "DS50", "DS51", "DS52", "DS53", "DS54", "DS55", "DS56", "DS57", "DS58",
];

fn s5_choice() -> Value {
    json!({ "kind": "keep" })
}

/// Base `a` (or `m` over it, leaving a record mark) and a push `s` with a choice and a pending mark, whose root is
/// `absent`, `failed` verification or `present`.
fn s5_choice_world(root: &str, record_mark: bool) -> Rig {
    let rig = Rig::new();
    adopt_first(&rig, 'a', 1, "st-a");
    if record_mark {
        advance_marked(&rig, "m-0");
    }
    let parent = record(&rig).base.expect("a base").snap_id;
    let mut lease = viewed(&rig);
    run_push_begin(&mut lease, &RealOps, &push_body('s', json!({ "choice": s5_choice(), "mark": "p-1" })), 5).expect("a push");
    let leaf = put_one(&mut lease, 1, &plain_of(300, 40));
    if root == "absent" {
        run_flush_pack(&mut lease, &RealOps).expect("a pack flushed");
        drop(lease);
        return rig;
    }
    let tree = put_one(&mut lease, 2, &plain_of(200, 41));
    run_prepare(&mut lease, &RealOps, Some("st-s"), b"table-s").expect("prepare");
    run_publish_root(&mut lease, &RealOps, &rjson(&snap('s'), Some(&parent), &[&parent], &tree.to_text())).expect("publish");
    if root == "failed" {
        let pack = Id26::parse(&record(&rig).pending.unwrap().packs[0]).unwrap();
        fs::remove_file(file_of(&rig, &ObjName::Pack(pack))).unwrap();
        assert_eq!(run_verify(&mut lease, &RealOps, &closure_bytes(&[leaf, tree])), Err(SessionCode::VerifyFailed));
    }
    drop(lease);
    rig
}

/// Another PC's root `v` of a later root version, so the view is newer.
fn s5_plant_newer(rig: &Rig) {
    let mut body: Value = serde_json::from_slice(&rjson(&snap('v'), None, &[], "m-v")).unwrap();
    body["rts"] = json!(2);
    plant_root(rig, &viewed(rig), 'v', &serde_json::to_vec(&body).unwrap());
}

/// Base `a`, a push pending `s` whose root is in the folder, then a damaged record file.
fn s5_damaged_over_root(rig: &Rig) {
    adopt_first(rig, 'a', 1, "st-a");
    let mut lease = viewed(rig);
    run_push_begin(&mut lease, &RealOps, &push_body('s', json!({})), 5).expect("a push");
    plant_root(rig, &lease, 's', &rjson(&snap('s'), Some(snap('a').as_str()), &[snap('a').as_str()], "m-s"));
    drop(lease);
    damage(rig);
}

/// A lease for a state's own session: with its view taken, or, after `no-view`, without one.
fn s5_lease<'a>(rig: &'a Rig, after: &str) -> Lease<'a> {
    if after != "no-view" {
        return viewed(rig);
    }
    rig.sessions.revoke_on_reload();
    let token = rig.open().expect("open").token;
    rig.sessions.lease(token).unwrap()
}

fn s5_world(name: &str) -> Rig {
    let held_base = |rig: &Rig| {
        let mut lease = viewed(rig);
        run_held_side(&mut lease, &RealOps, &held_body("side.a", json!({ "target": "h-1", "at": "o-1" }))).expect("held");
    };
    let rig = Rig::new();
    match name {
        "DS24" | "DS27" | "DS28" => {
            pulled_over_part(&rig, "pending");
        }
        "DS25" => {
            pulled_over_part(&rig, "committing");
        }
        "DS26" => {
            pulled_over_part(&rig, "landed");
        }
        "DS29" | "DS43" => {
            adopt_first(&rig, 'a', 1, "st-a");
        }
        "DS30" => return ds(7),
        "DS31" => return s5_choice_world("absent", false),
        "DS32" => return s5_choice_world("failed", false),
        "DS32m" => return s5_choice_world("failed", true),
        "DS33" => return s5_choice_world("present", false),
        "DS34" => {
            landed_with(&rig, Some(json!({ "kind": "keep", "snapId": snap('s').as_str() })));
        }
        "DS35" => {
            landed_with(&rig, Some(json!({ "kind": "take", "snapId": null })));
        }
        "DS36" => {
            landed_with(&rig, Some(json!({ "kind": "take" })));
        }
        "DS37" => {
            landed_with(&rig, None);
        }
        "DS38" => {
            landed_with(&rig, Some(json!({ "kind": "keep", "snapId": 5 })));
        }
        "DS39" => {
            adopt_first(&rig, 'a', 1, "st-a");
            held_base(&rig);
        }
        "DS40" => {
            let mut lease = viewed(&rig);
            run_push_begin(&mut lease, &RealOps, &push_body('c', json!({})), 5).expect("a push");
            drop(lease);
            held_base(&rig);
        }
        "DS41" => {
            let mut lease = viewed(&rig);
            run_push_begin(&mut lease, &RealOps, &push_body('c', json!({})), 5).expect("a push");
            drop(lease);
            damage(&rig);
        }
        "DS42" => return s5_choice_world("failed", false),
        "DS44" => {
            adopt_first(&rig, 'a', 1, "st-a");
            let lease = viewed(&rig);
            plant_root(&rig, &lease, 't', &rjson(&snap('t'), None, &[], "m-t"));
        }
        "DS45" => return s5_choice_world("absent", false),
        "DS46" | "DS47" => {
            adopt_first(&rig, 'a', 1, "st-a");
            advance_marked(&rig, "m-0");
        }
        "DS48" | "DS48b" | "DS57" => {
            adopt_first(&rig, 'a', 1, "st-a");
        }
        "DS49" => {
            pulled_over_part(&rig, "pending");
            s5_plant_newer(&rig);
        }
        "DS50" => {
            s5_damaged_over_root(&rig);
            s5_plant_newer(&rig);
        }
        "DS51" => s5_damaged_over_root(&rig),
        "DS52" => {
            let rig = s5_choice_world("absent", false);
            plant_root(&rig, &viewed(&rig), 't', &rjson(&snap('t'), None, &[], "m-t"));
            return rig;
        }
        "DS53" | "DS56" => {
            pulled_over_part(&rig, "pending");
        }
        "DS54" => {
            landed_with(&rig, Some(json!("keep")));
        }
        "DS55" => {}
        "DS58" => {
            let held: Map<String, Value> = (0..64).map(|n| (format!("side.{n:02}"), json!({ "target": "h", "at": null }))).collect();
            run_push_begin(&mut viewed(&rig), &RealOps, &push_body('c', json!({ "held": held })), 5).expect("a push");
        }
        other => panic!("no decision state {other}"),
    }
    rig
}

/// What a state's own session does before its command: the label and the steps. A push of `d` (or `s`) is taken to
/// `prepared`, `published`, `failed-verify` or `verified`.
fn s5_after(name: &str) -> &'static str {
    match name {
        "DS42" | "DS43" => "prepared",
        "DS46" => "verified-with-mark",
        "DS47" => "verified",
        "DS48" => "failed-verify",
        "DS48b" => "published",
        "DS53" => "no-view",
        "DS57" => "prepared",
        _ => "",
    }
}

fn s5_prepare(rig: &Rig, lease: &mut Lease<'_>, after: &str) {
    if after.is_empty() || after == "no-view" {
        return;
    }
    let parent = record(rig).base.expect("a base").snap_id;
    let begin = if after == "verified-with-mark" { json!({ "choice": s5_choice(), "mark": "p-1" }) } else { json!({ "choice": s5_choice() }) };
    run_push_begin(lease, &RealOps, &push_body('d', begin), 5).expect("a push");
    let leaf = put_one(lease, 1, &plain_of(300, 80));
    let tree = put_one(lease, 2, &plain_of(200, 81));
    run_prepare(lease, &RealOps, Some("st-d"), b"table-d").expect("prepare");
    if after == "prepared" {
        return;
    }
    run_publish_root(lease, &RealOps, &rjson(&snap('d'), Some(&parent), &[&parent], &tree.to_text())).expect("publish");
    if after == "published" {
        return;
    }
    if after == "failed-verify" {
        let pack = Id26::parse(&record(rig).pending.unwrap().packs[0]).unwrap();
        fs::remove_file(file_of(rig, &ObjName::Pack(pack))).unwrap();
        assert_eq!(run_verify(lease, &RealOps, &closure_bytes(&[leaf, tree])), Err(SessionCode::VerifyFailed));
        return;
    }
    run_verify(lease, &RealOps, &closure_bytes(&[leaf, tree])).expect("verified");
}

/// A root body of snap `c` for the folder `folder`, superseding `supersedes`.
fn s5_root(lease: &Lease<'_>, c: char, folder: char, supersedes: &[char]) -> Value {
    let tree = oid_of(lease.session().keys().id().expect("live keys"), 2, &plain_of(200, 81));
    let mut root: Value = serde_json::from_slice(&rjson(&snap(c), None, &[], &tree.to_text())).unwrap();
    root["folderId"] = json!(id(folder).as_str());
    root["supersedes"] = json!(supersedes.iter().map(|c| id(*c).as_str().to_owned()).collect::<Vec<_>>());
    root
}

/// The body of a hash pass over the literal asset `assets/a.bin`, as the page builds it.
fn s5_hash_body() -> Vec<u8> {
    let mut body = vec![0u8];
    body.extend_from_slice(&[0u8; 32]);
    body.extend_from_slice(&("assets/a.bin".len() as u32).to_le_bytes());
    body.extend_from_slice(b"assets/a.bin");
    body
}

/// The commands a state is run through, each on a world of its own, with the body the page would send.
fn s5_commands(name: &str) -> Vec<(&'static str, Option<Value>)> {
    let push = |c: char, extra: Value| ("pushBegin", Some(serde_json::from_slice::<Value>(&push_body(c, extra)).unwrap()));
    let pull = |c: char, extra: Value| ("pullBegin", Some(serde_json::from_slice::<Value>(&pull_body(c, extra)).unwrap()));
    let held = |side: &str, entry: Value| ("heldSide", Some(json!({ "id": side, "entry": entry })));
    let over = |c: char, phase: &str| json!({ "over": over_pull(c, phase), "choice": s5_choice() });
    // The publish bodies name the tree by a key derived from the folder keys alone, so any session of a rig builds them.
    let root = |c: char, folder: char, supersedes: &[char]| {
        let rig = Rig::new();
        let lease = viewed(&rig);
        ("publishRoot", Some(s5_root(&lease, c, folder, supersedes)))
    };
    match name {
        "DS24" | "DS25" | "DS26" => {
            let phase = match name {
                "DS24" => "pending",
                "DS25" => "committing",
                _ => "landed",
            };
            vec![push('n', over('t', phase)), pull('t', over('t', phase)), pull('u', over('t', phase))]
        }
        "DS27" => vec![push('n', over('o', "pending")), pull('t', over('o', "pending"))],
        "DS28" => vec![push('n', over('t', "landed")), pull('t', over('t', "landed"))],
        "DS29" | "DS30" => vec![push('n', over('t', "pending")), pull('t', over('t', "pending"))],
        "DS31" | "DS32" | "DS32m" | "DS33" => {
            vec![pull('t', json!({ "over": over_push('s'), "choice": { "kind": "take" } })), ("choiceDrop", None)]
        }
        "DS34" | "DS35" | "DS36" | "DS37" | "DS38" => vec![("pullAdvance", None)],
        "DS39" | "DS40" => vec![
            held("side.b", json!({ "target": "h-2", "at": "unreadable" })),
            held("side.a", json!({ "target": "h-3", "at": null })),
            held("side.a", Value::Null),
            held("side.z", Value::Null),
        ],
        "DS41" => vec![
            push('s', json!({})),
            push('s', json!({ "over": "damaged", "choice": s5_choice() })),
            pull('t', json!({ "over": "damaged" })),
        ],
        // `s` failed verification: only a root that supersedes it is taken.
        "DS42" => vec![root('d', 'f', &[]), root('d', 'f', &['s'])],
        "DS43" => vec![root('d', 'g', &[]), root('e', 'f', &[])],
        "DS44" | "DS45" => vec![push('n', json!({}))],
        "DS46" | "DS47" => vec![("pushAdvance", None)],
        "DS48" | "DS48b" => vec![("hashAssets", Some(json!(hex(&s5_hash_body()))))],
        "DS49" => vec![
            push('n', over('t', "pending")),
            pull('t', over('t', "pending")),
            pull('u', json!({})),
            ("choiceDrop", None),
        ],
        "DS50" => vec![
            push('n', json!({})),
            push('n', over('t', "pending")),
            pull('t', json!({ "over": over_push('s') })),
            pull('t', over('t', "pending")),
        ],
        "DS51" => vec![
            pull('t', over('t', "pending")),
            pull('t', json!({ "over": over_push('s') })),
            push('n', json!({ "over": over_pull('t', "pending") })),
            push('n', json!({ "over": over_push('s'), "choice": s5_choice() })),
        ],
        "DS52" => vec![push('n', json!({})), push('n', json!({ "choice": s5_choice() }))],
        "DS53" => vec![
            pull('u', over('t', "pending")),
            pull('u', json!({})),
            push('n', json!({ "over": over_pull('t', "pending") })),
            push('n', json!({})),
            held("side.a", json!({ "target": "h-1", "at": null })),
            ("choiceDrop", None),
            ("pullLanded", Some(json!({}))),
            ("pullCommitting", Some(serde_json::from_slice(&committing_body("st-after", &['a'], None)).unwrap())),
        ],
        "DS54" => vec![("pullAdvance", None)],
        "DS55" => vec![
            held("side.a", json!({ "target": "h-1", "at": null })),
            held("side.a", Value::Null),
            ("choiceDrop", None),
            ("pullLanded", Some(json!({}))),
            ("pullAdvance", None),
        ],
        "DS56" => s5_outside_bounds(),
        "DS57" => {
            let mut later = s5_root(&viewed(&Rig::new()), 'd', 'f', &[]);
            later["rts"] = json!(2);
            vec![("publishRoot", Some(json!({}))), ("publishRoot", Some(later))]
        }
        "DS58" => vec![
            held("side.more", json!({ "target": "h", "at": null })),
            held("side.00", json!({ "target": "h-1", "at": null })),
            held("side.00", Value::Null),
        ],
        other => panic!("no decision state {other}"),
    }
}

/// The commands over a pull pending with one member of the body outside its bounds each, then the two that a pull
/// pending refuses whatever their bodies.
fn s5_outside_bounds() -> Vec<(&'static str, Option<Value>)> {
    let bad_id = "x".repeat(26);
    let over = over_pull('t', "pending");
    let bad_phase = over_pull('t', "started");
    let bad_over = json!({ "kind": "pull", "snapId": bad_id.clone(), "phase": "pending" });
    let bad_held = json!({ "side.a": { "target": "h h", "at": null } });
    let push = |extra: Value| {
        let mut body = json!({ "snapId": snap('n').as_str(), "choice": s5_choice() });
        body.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        ("pushBegin", Some(body))
    };
    let pull = |extra: Value| ("pullBegin", Some(serde_json::from_slice::<Value>(&pull_body('u', extra)).unwrap()));
    let committing = |member: &str, value: Value| {
        let mut body: Value = serde_json::from_slice(&committing_body("st-after", &['a'], None)).unwrap();
        body[member] = value;
        ("pullCommitting", Some(body))
    };
    let held = |side: &str, entry: Value| ("heldSide", Some(json!({ "id": side, "entry": entry })));
    vec![
        push(json!({ "over": over.clone(), "held": bad_held.clone() })),
        push(json!({ "mark": "a b" })),
        push(json!({ "over": bad_phase.clone() })),
        push(json!({ "snapId": bad_id.clone() })),
        pull(json!({ "over": bad_phase })),
        pull(json!({ "over": bad_over })),
        pull(json!({ "over": over, "held": bad_held })),
        pull(json!({ "snapId": bad_id.clone() })),
        committing("supersedes", json!([bad_id.clone()])),
        committing("lineage", json!([bad_id])),
        ("pullLanded", Some(json!({ "mark": "a b" }))),
        held("", json!({ "target": "h-1", "at": null })),
        held("side.a", json!({ "target": "h h", "at": null })),
        ("choiceDrop", None),
        held("side.a", json!({ "target": "h-1", "at": null })),
    ]
}

/// Runs one command and answers its code, with the hash pass's reply.
fn s5_run(lease: &mut Lease<'_>, command: &str, body: Option<&Value>) -> (String, Option<Vec<u8>>) {
    let bytes = || serde_json::to_vec(body.expect("a body")).unwrap();
    let answer = match command {
        "pushBegin" => answer_text(&run_push_begin(lease, &RealOps, &bytes(), 9)),
        "pullBegin" => answer_text(&run_pull_begin(lease, &RealOps, &bytes(), 9)),
        "choiceDrop" => answer_text(&run_choice_drop(lease, &RealOps)),
        "pullCommitting" => answer_text(&run_pull_committing(lease, &RealOps, &bytes())),
        "pullLanded" => answer_text(&run_pull_landed(lease, &RealOps, &bytes())),
        "heldSide" => answer_text(&run_held_side(lease, &RealOps, &bytes())),
        "pullAdvance" => answer_text(&run_pull_advance(lease, &RealOps, &table_bytes())),
        "publishRoot" => answer_text(&run_publish_root(lease, &RealOps, &bytes())),
        "pushAdvance" => answer_text(&run_advance(lease, &RealOps)),
        "hashAssets" => {
            let app = Scratch::new();
            write_key(app.path(), "assets/a.bin", "00000000000000ae", true);
            let env = env_of(app.path());
            let result = run_hash_assets(lease, &RealOps, &env, &unhex(body.and_then(Value::as_str).expect("hex")));
            return (answer_text(&result), result.ok());
        }
        other => panic!("no command {other}"),
    };
    (answer, None)
}

fn s5_aside_count(rig: &Rig) -> usize {
    fs::read_dir(rig.base_store().dir()).unwrap().filter(|entry| entry.as_ref().unwrap().file_name().to_string_lossy().contains("-damaged-")).count()
}

fn s5_case(name: &str, table: &mut RecordTable) -> Value {
    let after = s5_after(name);
    let world = s5_world(name);
    let mut lease = s5_lease(&world, after);
    s5_prepare(&world, &mut lease, after);
    drop(lease);
    // The stage and root listing is read before `record_hex` opens its own session.
    let dirs = stage_dirs(&world);
    let (roots, newer) = roots_case(&world);
    let hex_record = record_hex(&world);
    let state = (hex_record.clone(), dirs.clone());
    let mut shown = json!({ "record": table.id(hex_record), "roots": roots, "newer": newer });
    if !dirs.is_empty() {
        shown["stageDirs"] = json!(dirs);
    }
    drop(world);
    let runs: Vec<Value> = s5_commands(name)
        .into_iter()
        .map(|(command, body)| {
            let rig = s5_world(name);
            let mut lease = s5_lease(&rig, after);
            s5_prepare(&rig, &mut lease, after);
            let (answer, reply) = s5_run(&mut lease, command, body.as_ref());
            drop(lease);
            let mut extra = Map::new();
            if let Some(reply) = reply {
                extra.insert("reply".into(), json!(hex(&reply)));
            }
            if s5_aside_count(&rig) != 0 {
                extra.insert("aside".into(), json!(s5_aside_count(&rig)));
            }
            let mut run = json!({ "command": command, "outcome": delta(table, &rig, &state, answer, extra) });
            if let Some(body) = body {
                run["body"] = if command == "publishRoot" { stored_root_body(body) } else { body };
            }
            run
        })
        .collect();
    let mut case = json!({ "name": name, "state": shown, "runs": runs });
    if !after.is_empty() {
        case["after"] = json!(after);
    }
    case
}

fn s5_decisions_json() -> Value {
    let mut table = RecordTable::default();
    let cases: Vec<Value> = S5_STATES.iter().map(|name| s5_case(name, &mut table)).collect();
    json!({ "records": table.records, "cases": cases })
}

/// What `view` answers over a damaged index, an ok and a damaged root and two stray marker copies.
fn s5_view_reply() -> Value {
    let rig = Rig::new();
    let pack = id('a');
    plant_pack(&rig, &pack, &[(2, plain_of(40, 1))]);
    flip_file(&file_of(&rig, &ObjName::PackIndex(pack)), 100);
    {
        let lease = viewed(&rig);
        plant_root(&rig, &lease, 'r', &rjson(&snap('r'), None, &[], "m-r"));
        plant_root(&rig, &lease, 'd', &rjson(&snap('d'), None, &[], "m-d"));
    }
    flip_file(&file_of(&rig, &ObjName::Root(snap('d'))), 100);
    for copy in ["risutanium-sync (1).json", "risutanium-sync (2).json"] {
        fs::write(rig.folder_dir.join(copy), b"{}").unwrap();
    }
    let mut lease = viewed(&rig);
    let reply = run_view(&mut lease, &RealOps, 7).expect("a view");
    let mut reply = serde_json::to_value(reply).expect("json");
    // The reply carries base64, which has no fixed text for a filler list, so the file holds stored hex.
    for root in reply["roots"].as_array_mut().expect("roots") {
        let decoded = root["plain"].as_str().map(|plain| STANDARD.decode(plain).expect("base64"));
        if let Some(plain) = decoded {
            root["plain"] = json!(stored_root_hex(&plain));
        }
    }
    reply
}

/// `pull_flush` with a held side and no pull pending, and after the entry is removed.
fn s5_flush_replies() -> Value {
    let app = Scratch::new();
    write_key(app.path(), "assets/f.png", "00000000000000aa", true);
    let rig = s5_world("DS39");
    let mut lease = viewed(&rig);
    let body = probe_body(&["assets/f.png", "assets/n.png"]);
    let held = run_pull_flush(&mut lease, &RealOps, &env_of(app.path()), &body).expect("a held side allows it");
    run_held_side(&mut lease, &RealOps, &held_body("side.a", Value::Null)).expect("removed");
    let code = answer_text(&run_pull_flush(&mut lease, &RealOps, &env_of(app.path()), &body));
    json!([
        { "name": "a held side and no pull pending", "request": hex(&body), "reply": hex(&held) },
        { "name": "no held side and no pull pending", "request": hex(&body), "code": code },
    ])
}

/// What `base_read` answers over records the S5 commands made: the record file's text and the reply bytes.
fn s5_base_read_replies() -> Value {
    let case = |name: &str, rig: Rig| {
        let text = fs::read_to_string(rig.base_path()).unwrap();
        json!({ "name": name, "record": text, "reply": record_hex(&rig) })
    };
    let held = s5_world("DS39");
    let marked = Rig::new();
    adopt_first(&marked, 'a', 1, "st-a");
    advance_marked(&marked, "m-0");
    run_push_begin(&mut viewed(&marked), &RealOps, &push_body('s', json!({ "mark": "p-1" })), 5).expect("a push");
    let superseding = |advance: bool| {
        let rig = ds(4);
        let mut lease = viewed(&rig);
        let mut body: Value = serde_json::from_slice(&committing_body("st-after", &['a'], None)).unwrap();
        body["supersedes"] = json!([id('o').as_str()]);
        run_pull_committing(&mut lease, &RealOps, &serde_json::to_vec(&body).unwrap()).expect("N16");
        if advance {
            run_pull_landed(&mut lease, &RealOps, br#"{"mark":"m-2"}"#).expect("N18");
            run_pull_advance(&mut lease, &RealOps, &table_bytes()).expect("N21");
        }
        drop(lease);
        rig
    };
    json!([
        case("heldSides", held),
        case("mark and pending mark", marked),
        case("pending supersedes", superseding(false)),
        case("base supersedes", superseding(true)),
    ])
}

fn s5_section() -> &'static Value {
    static SECTION: OnceLock<Value> = OnceLock::new();
    SECTION.get_or_init(|| {
        sorted(&json!({
            "decisions": s5_decisions_json(),
            "replies": { "view": s5_view_reply(), "flush": s5_flush_replies(), "baseRead": s5_base_read_replies() },
        }))
    })
}

#[test]
fn s5n_vec_rust_producer_regenerates_the_committed_section_and_carries_every_case_the_plan_names() {
    let built = s5_section();
    let cases = built["decisions"]["cases"].as_array().unwrap();
    let names: Vec<&str> = cases.iter().map(|case| case["name"].as_str().unwrap()).collect();
    assert_eq!(names, S5_STATES);
    let answers = |name: &str| -> Vec<String> {
        let case = cases.iter().find(|case| case["name"] == name).unwrap();
        case["runs"].as_array().unwrap().iter().map(|run| entry_answer(&run["outcome"]).unwrap()).collect()
    };
    for (name, expected) in [
        ("DS24", &["ok", "ok", "ok"][..]),
        ("DS25", &["ok", "ok", "ok"]),
        ("DS26", &["ok", "ok", "ok"]),
        ("DS27", &["order", "order"]),
        ("DS28", &["order", "order"]),
        ("DS29", &["order", "order"]),
        ("DS30", &["order", "order"]),
        ("DS31", &["ok", "ok"]),
        ("DS32", &["ok", "ok"]),
        ("DS32m", &["ok", "ok"]),
        ("DS33", &["order", "ok"]),
        ("DS34", &["ok"]),
        ("DS35", &["ok"]),
        ("DS36", &["ok"]),
        ("DS37", &["ok"]),
        ("DS38", &["internal"]),
        ("DS39", &["ok", "ok", "ok", "ok"]),
        ("DS40", &["ok", "ok", "ok", "ok"]),
        ("DS41", &["base-damaged", "ok", "ok"]),
        ("DS42", &["order", "ok"]),
        ("DS43", &["order", "order"]),
        ("DS44", &["not-fast-forward"]),
        ("DS45", &["needs-choice"]),
        ("DS46", &["ok"]),
        ("DS47", &["ok"]),
        ("DS48", &["ok"]),
        ("DS48b", &["order"]),
        ("DS49", &["newer", "newer", "newer", "newer"]),
        ("DS50", &["base-damaged", "newer", "newer", "newer"]),
        ("DS51", &["base-damaged", "base-damaged", "bad-request", "bad-request"]),
        ("DS52", &["not-fast-forward", "ok"]),
        ("DS53", &["order", "order", "bad-request", "order", "order", "order", "order", "order"]),
        ("DS54", &["internal"]),
        ("DS55", &["order", "order", "order", "order", "order"]),
        ("DS56", &["bad-request", "bad-request", "bad-request", "bad-request", "bad-request", "bad-request", "bad-request",
            "bad-request", "bad-request", "bad-request", "bad-request", "bad-request", "bad-request", "order", "order"]),
        ("DS57", &["bad-request", "bad-request"]),
        ("DS58", &["io", "ok", "ok"]),
    ] {
        assert_eq!(answers(name), expected, "{name}");
    }
    if writing() {
        // `rust_section` carries the `s5` member, so the S2 producer test writes it.
        return;
    }
    let committed = read_file().expect("syncVectors.json exists and parses");
    assert_committed("s5", committed["rust"].get("s5"), built);
}

#[test]
fn s5n_vec_rust_section_is_stable_between_two_worlds() {
    for name in ["DS24", "DS32", "DS46"] {
        let (mut first, mut second) = (RecordTable::default(), RecordTable::default());
        assert_eq!(s5_case(name, &mut first), s5_case(name, &mut second), "{name}");
        assert_eq!(first.records, second.records, "{name} records");
    }
    assert_eq!(s5_base_read_replies(), s5_base_read_replies());
    assert_eq!(s5_view_reply(), s5_view_reply());
}

/// Every record the committed S4a and S4b cases show reads as it did: the same members and no new one.
#[test]
fn s5n_read_the_committed_earlier_records_read_and_reserialise_unchanged() {
    let committed = read_file().expect("syncVectors.json exists and parses");
    let mut held: Vec<String> = frozen_records();
    for section in ["s4a", "s4b"] {
        let records = committed["rust"][section]["decisions"]["records"].as_array().expect("records");
        held.extend(records.iter().filter_map(Value::as_str).filter(|record| record.starts_with("00")).map(str::to_owned));
    }
    assert!(held.len() > 6, "the frozen records and the decision records");
    for record in &held {
        let raw = raw_record_of(record);
        let bytes = serde_json::to_vec(&raw).unwrap();
        let file = match decode_base(&bytes, &folder()) {
            BaseState::Ok(file) => file,
            other => panic!("{other:?}: {raw}"),
        };
        assert_eq!(serde_json::to_value(&file).unwrap(), raw);
    }
}

/// A frozen pull record in the member order its writer used: the current writer gives the same bytes back.
#[test]
fn s5n_read_a_frozen_pull_record_keeps_its_bytes() {
    let frozen = raw_record_of(&frozen_records()[2]);
    let bytes = format!(
        concat!(
            r#"{{"v":1,"folderId":"{f}","base":{{"snapId":"{a}","state":"st-a","manifestOid":"{manifest}","lineage":[],"#,
            r#""tableGen":1,"tableCheck":"{check}"}},"pending":{{"kind":"pull","snapId":"{t}","packs":[],"startedAt":6,"#,
            r#""target":{{"state":"st-t","manifestOid":"m-t"}},"#,
            r#""pre":{{"state":"st-a","manifestOid":"m-a","baseSeq":4,"sides":{{}},"omitted":[]}},"#,
            r#""replacing":[{{"ref":"assets/a.png","kind":"asset","preOid":"pre-1","targetOid":"tgt-1"}}],"#,
            r#""committing":false,"landed":false,"sideStarted":false}},"verifyFailed":[],"bad":{{}},"seen":{{}},"gc":{{}},"runSeq":0}}"#
        ),
        f = folder().as_str(),
        a = snap('a').as_str(),
        t = snap('t').as_str(),
        manifest = frozen["base"]["manifestOid"].as_str().unwrap(),
        check = frozen["base"]["tableCheck"].as_str().unwrap(),
    );
    assert_eq!(serde_json::from_str::<Value>(&bytes).unwrap(), frozen, "the literal is the frozen record");
    let file = match decode_base(bytes.as_bytes(), &folder()) {
        BaseState::Ok(file) => file,
        other => panic!("{other:?}"),
    };
    assert_eq!(String::from_utf8(serde_json::to_vec(&file).unwrap()).unwrap(), bytes);
}

// ---------------------------------------------------------------- the S5 bodies of the page

/// The families of `ts.s5.bodies`, one per command that takes a JSON body.
const S5_BODY_FAMILIES: [&str; 5] = ["pushBegin", "pullBegin", "pullLanded", "heldSide", "pullCommitting"];

/// Each case is `{ body: hex of the page's bytes, value: what they say }`: Rust parses the bytes to that value.
fn consume_ts_s5(ts: &Value) {
    fn read<T: serde::de::DeserializeOwned + serde::Serialize>(bytes: &[u8]) -> Value {
        serde_json::to_value(serde_json::from_slice::<T>(bytes).expect("a body Rust parses")).expect("json")
    }
    for family in S5_BODY_FAMILIES {
        let cases = ts["bodies"][family].as_array();
        assert!(cases.is_some_and(|items| !items.is_empty()), "ts.s5.bodies.{family} holds at least one case");
        for case in cases.unwrap() {
            let bytes = unhex(case["body"].as_str().expect("hex"));
            let parsed = match family {
                "pushBegin" => {
                    assert!(parse_push_begin(&bytes).is_ok(), "a push_begin body in its bounds");
                    read::<PushBeginBody>(&bytes)
                }
                "pullBegin" => {
                    assert!(parse_pull_begin(&bytes).is_ok(), "a pull_begin body in its bounds");
                    read::<BeginBody>(&bytes)
                }
                "pullLanded" => {
                    let body: LandedBody = serde_json::from_slice(&bytes).expect("a body Rust parses");
                    assert!(body.mark.as_deref().map_or(true, is_token), "a pull_landed mark in its bounds");
                    read::<LandedBody>(&bytes)
                }
                "heldSide" => {
                    assert!(parse_held_body(&bytes).is_ok(), "a held_side body in its bounds");
                    read::<HeldBody>(&bytes)
                }
                _ => {
                    assert!(parse_committing(&bytes).is_ok(), "a pull_committing body in its bounds");
                    read::<CommittingBody>(&bytes)
                }
            };
            assert_eq!(parsed, case["value"], "{family}");
        }
    }
}

fn s5_documented_bodies() -> Value {
    let case = |value: Value| json!({ "body": hex(&serde_json::to_vec(&value).unwrap()), "value": value });
    let held = json!({ "side.iris": { "target": "h-1", "at": null } });
    let push: Value = serde_json::from_slice(&push_body('n', json!({ "choice": s5_choice(), "over": over_pull('t', "landed"), "held": held, "mark": "p-1" }))).unwrap();
    let pull: Value = serde_json::from_slice(&pull_body('t', json!({ "choice": s5_choice(), "over": over_push('s'), "held": held }))).unwrap();
    json!({
        "bodies": {
            "pushBegin": [case(push), case(json!({ "snapId": snap('n').as_str() }))],
            "pullBegin": [case(pull)],
            "pullLanded": [case(json!({ "mark": "m-1" })), case(json!({}))],
            "heldSide": [case(json!({ "id": "side.iris", "entry": { "target": "h-1", "at": "o-1" } })), case(json!({ "id": "side.iris", "entry": null }))],
            "pullCommitting": [case(json!({ "baseState": "s", "lineage": [], "omittedList": null, "supersedes": [id('o').as_str()] }))],
        }
    })
}

#[test]
fn s5n_bodies_the_consumer_takes_the_documented_shape() {
    consume_ts_s5(&s5_documented_bodies());
}

#[test]
fn s5n_bodies_rust_parses_the_committed_page_bodies() {
    let committed = read_file().expect("syncVectors.json exists and parses");
    consume_ts_s5(&committed["ts"]["s5"]);
}

#[test]
#[should_panic(expected = "ts.s5.bodies.heldSide holds at least one case")]
fn s5n_bodies_the_consumer_fails_on_an_empty_family() {
    let mut ts = s5_documented_bodies();
    ts["bodies"]["heldSide"] = json!([]);
    consume_ts_s5(&ts);
}

/// The documented bodies with the first case of `family` changed, bytes and value alike.
fn s5_documented_with(family: &str, change: impl FnOnce(&mut Value)) -> Value {
    let mut ts = s5_documented_bodies();
    let case = &mut ts["bodies"][family][0];
    change(&mut case["value"]);
    case["body"] = json!(hex(&serde_json::to_vec(&case["value"]).unwrap()));
    ts
}

#[test]
#[should_panic(expected = "a pull_begin body in its bounds")]
fn s5n_bodies_the_consumer_refuses_a_pull_begin_over_of_an_unknown_phase() {
    consume_ts_s5(&s5_documented_with("pullBegin", |body| body["over"] = over_pull('t', "started")));
}

#[test]
#[should_panic(expected = "a pull_committing body in its bounds")]
fn s5n_bodies_the_consumer_refuses_a_pull_committing_id_outside_the_alphabet() {
    consume_ts_s5(&s5_documented_with("pullCommitting", |body| body["supersedes"] = json!(["x".repeat(26)])));
}

#[test]
#[should_panic(expected = "a pull_landed mark in its bounds")]
fn s5n_bodies_the_consumer_refuses_a_pull_landed_mark_that_is_no_token() {
    consume_ts_s5(&s5_documented_with("pullLanded", |body| body["mark"] = json!("a b")));
}

#[test]
fn s5n_bodies_an_unknown_member_is_bad_request_and_writes_nothing() {
    let documented = s5_documented_bodies();
    for family in S5_BODY_FAMILIES {
        let mut value = documented["bodies"][family][0]["value"].clone();
        value["unknownMember"] = json!(1);
        let bytes = serde_json::to_vec(&value).unwrap();
        let rig = ds(7);
        let before = fs::read(rig.base_path()).unwrap();
        let mut lease = viewed(&rig);
        let answer = match family {
            "pushBegin" => answer_text(&run_push_begin(&mut lease, &RealOps, &bytes, 9)),
            "pullBegin" => answer_text(&run_pull_begin(&mut lease, &RealOps, &bytes, 9)),
            "pullLanded" => answer_text(&run_pull_landed(&mut lease, &RealOps, &bytes)),
            "heldSide" => answer_text(&run_held_side(&mut lease, &RealOps, &bytes)),
            _ => answer_text(&run_pull_committing(&mut lease, &RealOps, &bytes)),
        };
        drop(lease);
        assert_eq!(answer, "bad-request", "{family}");
        assert_eq!(fs::read(rig.base_path()).unwrap(), before, "{family}");
    }
}

// ---------------------------------------------------------------- S6, the Rust half of ts.s6

fn ts_s6() -> Value {
    let whole = read_file().expect("syncVectors.json exists and parses");
    whole["ts"].get("s6").expect("a ts.s6 section: run the TS producer with SYNC_VECTORS_WRITE=1").clone()
}

/// The committed `ts.s6.tree` section, the folder id it was built for and the keys its oids were made with.
pub(super) fn ts_s6_tree() -> (Value, Id26, super::tests_envelope::Keys) {
    let whole = read_file().expect("syncVectors.json exists and parses");
    let ts = &whole["ts"];
    let fk: [u8; 32] = unhex(ts["fk"].as_str().expect("an fk")).try_into().expect("32 bytes");
    let folder = Id26::parse(ts["folderId"].as_str().expect("a folder id")).expect("a valid id");
    let keys = super::tests_envelope::Keys::derive(&fk, &folder);
    (ts_s6()["tree"].clone(), folder, keys)
}

/// Sets or removes the member a dotted path names.
fn s6_member<'a>(body: &'a mut Value, path: &str) -> (&'a mut serde_json::Map<String, Value>, String) {
    match path.split_once('.') {
        Some((holder, key)) => (body[holder].as_object_mut().expect("a holder"), key.to_owned()),
        None => (body.as_object_mut().expect("a body"), path.to_owned()),
    }
}

/// The plaintext of one case over `base`, whose bucket lists hold one oid that is repeated over every bucket.
fn s6_plain(base: &Value, case: &Value) -> Vec<u8> {
    if let Some(raw) = case.get("raw").and_then(Value::as_str) {
        return raw.as_bytes().to_vec();
    }
    let mut body = base.clone();
    body["assets"] = json!(vec![base["assets"][0].clone(); 256]);
    body["inlays"] = json!(vec![base["inlays"][0].clone(); 64]);
    if let Some(patch) = case["patch"].as_object() {
        for (path, value) in patch {
            let (holder, key) = s6_member(&mut body, path);
            holder.insert(key, value.clone());
        }
    }
    for path in case.get("drop").and_then(Value::as_array).into_iter().flatten() {
        let (holder, key) = s6_member(&mut body, path.as_str().expect("a path"));
        holder.remove(&key);
    }
    serde_json::to_vec(&body).unwrap()
}

#[test]
fn s6_body_vec_rust_classifies_every_root_body_as_the_page_does() {
    let table = &ts_s6()["rootBodies"];
    let snap = Id26::parse(table["snapId"].as_str().unwrap()).unwrap();
    let folder = Id26::parse(table["folderId"].as_str().unwrap()).unwrap();
    let cases = table["cases"].as_array().unwrap();
    assert!(cases.len() > 40);
    for case in cases {
        let got = check_root_body(&s6_plain(&table["base"], case), Some((&snap, &folder)));
        let want = match case["expect"].as_str().unwrap() {
            "ok" => BodyCheck::Ok,
            "newer" => BodyCheck::Newer,
            "damaged" => BodyCheck::Rejected,
            other => panic!("no class {other}"),
        };
        assert_eq!(got, want, "{}", case["name"]);
    }
}

#[test]
fn s6_max_rust_knows_the_same_values_as_the_page() {
    let max = &ts_s6()["max"];
    assert_eq!(max["frameFmt"], json!(MAX_FRAME_FMT));
    assert_eq!(max["codec"], json!(MAX_CODEC));
    assert_eq!(max["sideVersion"], json!(MAX_SIDE_VERSION));
    assert_eq!(max["unitTypes"], json!(KNOWN_UNIT_TYPES.collect::<Vec<u64>>()));
    assert_eq!(max["req"], json!(KNOWN_REQ));
}

#[test]
fn s6_max_a_root_above_this_build_stops_the_repair_and_a_recorded_choice() {
    let s6 = ts_s6();
    let higher = s6["max"]["higher"].as_array().unwrap();
    assert_eq!(higher.len(), 5);
    for case in higher {
        let rig = Rig::new();
        adopt_first(&rig, 'a', 1, "st-a");
        let mut body = s6["rootBodies"]["base"].clone();
        body["snapId"] = json!(snap('n').as_str());
        body["folderId"] = json!(folder().as_str());
        let plain = s6_plain(&body, case);
        plant_root(&rig, &viewed(&rig), 'n', &plain);
        let stopped = run_repair_begin(&mut viewed(&rig), &RealOps);
        assert_eq!(stopped, Err(SessionCode::Newer), "{}", case["name"]);
        let begun = run_push_begin(&mut viewed(&rig), &RealOps, &push_body('c', json!({ "choice": s5_choice() })), 5);
        assert_eq!(begun.map(|reply| reply.carried), Err(SessionCode::Newer), "{}", case["name"]);
    }
}

// ---------------------------------------------------------------- S6, the Rust section

/// The codes a sweep, its retention and a clean-up can answer, in the order the page's unions list them.
const S6_SWEEP_STOPS: [&str; 14] = [
    "newer", "set-up-twice", "delete-rules", "clock", "io", "blocked", "vanished", "no-head", "absence",
    "damaged-root", "damaged-index", "arriving", "incomplete", "not-verified",
];
const S6_RETENTION_STOPS: [&str; 9] =
    ["newer", "set-up-twice", "delete-rules", "io", "blocked", "vanished", "damaged-root", "no-head", "not-verified"];
const S6_CLEAN_STOPS: [&str; 14] = [
    "newer", "set-up-twice", "delete-rules", "clock", "io", "blocked", "vanished", "no-head", "absence",
    "damaged-root", "damaged-index", "arriving", "incomplete", "record",
];
const S6_CHECK_STOPS: [&str; 2] = ["newer", "set-up-twice"];

fn s6_named(c: char, device: &str, created_at: u64) -> NamedSync {
    NamedSync { snap_id: id(c).as_str().to_owned(), device: device.to_owned(), created_at }
}

fn s6_gap(c: char) -> Gap {
    Gap { snap_id: id(c).as_str().to_owned(), device: "Laptop".to_owned(), created_at: 14, count: 15 }
}

fn s6_item(kind: &'static str, name: &str, why: Option<&'static str>) -> Item {
    Item { kind, name: name.to_owned(), size: 1, bytes: 2, first_seen: 3, why }
}

/// The reply values of the commands of S6, `pull_free` among them: every member filled once and
/// every optional one null once.
fn s6_replies() -> Value {
    let sweep_full = SweepReply {
        stop: Some("clock"),
        retention: RetentionReply { stop: Some("no-head"), deleted: 1, failed: 2 },
        packs: Tally { deleted: 3, failed: 4 },
        halves: Tally { deleted: 5, failed: 6 },
        temps: Tally { deleted: 7, failed: 8 },
        freed_bytes: 9,
        dead_bytes: 10,
        waiting: Waiting { count: 11, bytes: 12 },
        by: Some(s6_named('s', "Test PC", 13)),
        gaps: vec![s6_gap('g')],
        logged: true,
    };
    let list_full = ListReply {
        stop: Some("damaged-root"),
        by: Some(s6_named('s', "Test PC", 13)),
        items: vec![
            s6_item("root", "rrrrrrrrrrrrrrrrrrrrrrrrrr.rts", Some("bytes")),
            s6_item("root", "ssssssssssssssssssssssssss.rts", Some("body")),
            s6_item("index", "iiiiiiiiiiiiiiiiiiiiiiiiii.rti", None),
            s6_item("pack", "pppppppppppppppppppppppppp.rtp", None),
            s6_item("half", "hhhhhhhhhhhhhhhhhhhhhhhhhh.rtp", None),
            s6_item("temp", "abcdefgh-tttttttttttttttttttttttttt.tmp", None),
            s6_item("stray", "a copy.rtp", None),
        ],
        held: vec![Held { name: "a root copy.rts".to_owned(), size: 4 }],
        waiting: Some(Waiting { count: 11, bytes: 12 }),
        gaps: vec![s6_gap('g')],
    };
    let apply_full = ApplyReply {
        stop: Some("arriving"),
        by: Some(s6_named('s', "Test PC", 13)),
        moved: 1,
        deleted: 2,
        failed: 3,
        skipped: 4,
        freed_bytes: 5,
        logged: true,
    };
    let begin_full = CheckBeginReply { stop: Some("set-up-twice"), objects: 1, bytes: 2, incomplete: true };
    let step_full = CheckStepReply {
        done: true,
        bytes: 1,
        checked: 2,
        damaged: vec!["d".repeat(51) + "0"],
        missing: vec!["m".repeat(51) + "0"],
        unchecked: vec!["u".repeat(51) + "0"],
    };
    let free_full = FreeReply { app_data: Some(1), stage: Some(2), folder: Some(3) };
    json!({
        "sweep": [sweep_full, SweepReply::default()],
        "cleanList": [list_full, ListReply::default()],
        "cleanApply": [apply_full, ApplyReply::default()],
        "checkBegin": [begin_full, CheckBeginReply::default()],
        "checkStep": [step_full, CheckStepReply::default()],
        "pullFree": [free_full, FreeReply { app_data: None, stage: None, folder: None }],
    })
}

/// A record that holds every kind of age, with and without `ripeAt`, and a `seen` entry of each kind.
fn s6_record() -> BaseFile {
    let entry = |ripe_at, sizes| AgeEntry { first_seen: 1_700_000_000_000, ripe_at, sizes };
    let ripe = Some(1_700_600_000_000);
    let mut ages = Ages { last_count: Some(1_700_700_000_000), ..Ages::default() };
    ages.entries.insert(format!("pack:{}", id('a').as_str()), entry(ripe, [Some(200), Some(50)]));
    ages.entries.insert(format!("tmp:abcdefgh-{}", id('b').as_str()), entry(None, [Some(30), None]));
    ages.entries.insert("stray:0123456789abcdef0123456789abcdef".to_owned(), entry(None, [Some(5), None]));
    ages.entries.insert(format!("rts:{}", id('c').as_str()), entry(ripe, [Some(400), None]));
    ages.entries.insert(index_key(&id('d')), entry(None, [Some(90), None]));
    let seen = json!({
        "rti:dddddddddddddddddddddddddd": { "firstSeen": 1_700_000_000_000u64, "sightings": 2 },
        "rts:cccccccccccccccccccccccccc": { "firstSeen": 1_700_000_000_000u64, "sightings": 2 },
    });
    let mut file = BaseFile::fresh(&folder());
    file.base = Some(BaseInfo {
        snap_id: id('e').as_str().to_owned(),
        state: "st-a".to_owned(),
        manifest_oid: "m-a".to_owned(),
        lineage: Vec::new(),
        table_gen: 1,
        table_check: "c-a".to_owned(),
        supersedes: Vec::new(),
    });
    file.seen = seen.as_object().expect("an object").clone();
    file.gc = ages.to_map();
    file
}

/// The record and what `base_read` answers over it.
fn s6_record_json() -> Value {
    let rig = Rig::new();
    let file = s6_record();
    fs::write(rig.base_path(), serde_json::to_vec(&file).expect("json")).expect("the record");
    let mut lease = viewed(&rig);
    let bytes = run_base_read(&mut lease, &RealOps).expect("base_read");
    let len = u32::from_le_bytes(bytes[1..5].try_into().unwrap()) as usize;
    let summary: Value = serde_json::from_slice(&bytes[5..5 + len]).expect("a summary");
    json!({ "record": file, "reply": { "status": bytes[0], "summary": summary } })
}

fn s6_section() -> &'static Value {
    static SECTION: OnceLock<Value> = OnceLock::new();
    SECTION.get_or_init(|| {
        sorted(&json!({
            "graceMs": GRACE_MS,
            "record": s6_record_json(),
            "replies": s6_replies(),
            "stops": { "sweep": S6_SWEEP_STOPS, "retention": S6_RETENTION_STOPS, "clean": S6_CLEAN_STOPS, "check": S6_CHECK_STOPS },
        }))
    })
}

#[test]
fn s6_wire_rust_producer_regenerates_the_committed_section() {
    let built = s6_section();
    if writing() {
        // `rust_section` carries the `s6` member, so the S2 producer test writes it.
        return;
    }
    let committed = read_file().expect("syncVectors.json exists and parses");
    assert_committed("s6", committed["rust"].get("s6"), built);
}

#[test]
fn s6_wire_the_listed_items_read_back_as_the_items_an_apply_takes() {
    let listed = &s6_section()["replies"]["cleanList"][0]["items"];
    let chosen: Vec<Chosen> = serde_json::from_value(listed.clone()).expect("items");
    let listed = listed.as_array().expect("items");
    assert_eq!(chosen.len(), listed.len());
    for (chosen, item) in chosen.iter().zip(listed) {
        assert_eq!(json!([chosen.kind, chosen.name, chosen.size]), json!([item["kind"], item["name"], item["size"]]));
    }
}

/// An S5 build denies an unknown member of the record, so the ages add none.
#[test]
fn s6_record_reads_writes_back_equal_and_has_no_member_an_s5_record_lacks() {
    let committed = read_file().expect("syncVectors.json exists and parses");
    let record = &committed["rust"]["s6"]["record"]["record"];
    let BaseState::Ok(file) = decode_base(&serde_json::to_vec(record).expect("json"), &folder()) else {
        panic!("the committed record reads");
    };
    assert_eq!(&serde_json::to_value(&file).expect("json"), record);
    assert_eq!(Ages::from_map(&file.gc).to_map(), file.gc);
    assert_eq!(Ages::from_map(&file.gc).entries.len(), 5);
    let earlier: std::collections::BTreeSet<String> = committed["rust"]["s5"]["replies"]["baseRead"]
        .as_array()
        .expect("records")
        .iter()
        .flat_map(|case| {
            let text = case["record"].as_str().expect("a record text");
            let value: Value = serde_json::from_str(text).expect("json");
            value.as_object().expect("a record").keys().cloned().collect::<Vec<_>>()
        })
        .collect();
    assert!(!earlier.is_empty());
    let built = serde_json::to_value(s6_record()).expect("json");
    for key in built.as_object().expect("a record").keys() {
        assert!(earlier.contains(key), "{key}");
    }
}
