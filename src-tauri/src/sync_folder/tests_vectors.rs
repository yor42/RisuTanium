//! S2-VEC, the Rust half: this side produces the `rust` section of `syncVectors.json`
//! (TS opens every envelope, the pack and the index in it) and consumes the `ts`
//! section (keys, oids and ids the TS side derives). Each producer regenerates its
//! section in an ordinary run and compares decoded values with the committed file; the
//! file is written only under `SYNC_VECTORS_WRITE=1`, so a CRLF checkout cannot fail it.
//! `cargo test --lib sync_folder::tests_vectors` selects them. Synthetic data only.

use std::fs;
use std::path::PathBuf;

use serde_json::{json, Map, Value};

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
