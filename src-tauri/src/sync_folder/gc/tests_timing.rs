//! Timing of the two whole-library steps of the sync folder: the flush after an interrupted pull (#2884) and the walk
//! in `recover` (DIAG-4). Ignored: they write large synthetic libraries under the temp directory and assert no time.
//! `RISU_TIMING_N` is the number of assets.
//! `cargo test --release --lib sync_folder::gc::tests_timing -- --ignored --nocapture --test-threads=1`

use std::fs;
use std::time::Instant;

use serde_json::json;

use super::tests_sweep::{World, NOW};
use crate::durable_write::RealOps;
use crate::sync_folder::ids::{oid_of, Id32};
use crate::sync_folder::pack::PackWriter;
use crate::sync_folder::pull::{run_pull_begin, run_pull_flush};
use crate::sync_folder::push::{open_asset_file, run_recover_at, AssetEnv};
use crate::sync_folder::sink::Id26;
use crate::sync_folder::test_util::Scratch;
use crate::sync_folder::tests_pull::begin_body;
use crate::sync_folder::view::run_view;

fn count() -> usize {
    std::env::var("RISU_TIMING_N").ok().and_then(|n| n.parse().ok()).unwrap_or(5_000)
}

/// A hash-like asset key: 64 hex characters from a counter, spread over the buckets.
fn asset_key(at: usize) -> String {
    let mut x = (at as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0xD1B5_4A32_D192_ED03;
    let mut hex = String::with_capacity(64);
    for _ in 0..4 {
        x ^= x >> 30;
        x = x.wrapping_mul(0xBF58_476D_1CE4_E5B9);
        x ^= x >> 27;
        hex.push_str(&format!("{x:016x}"));
        x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    }
    format!("assets/{hex}.png")
}

#[test]
#[ignore = "diagnostic: writes a large synthetic library and times its flush"]
fn timing_flush_of_every_asset() {
    let n = count();
    let app = Scratch::new();
    fs::create_dir_all(app.path().join("assets")).unwrap();
    let keys: Vec<String> = (0..n).map(asset_key).collect();
    let bytes = [0x5Au8; 4096];
    let at = Instant::now();
    std::thread::scope(|scope| {
        for part in keys.chunks(n.div_ceil(4)) {
            let base = app.path();
            scope.spawn(move || part.iter().for_each(|key| fs::write(base.join(key), bytes).unwrap()));
        }
    });
    println!("TIMING flush n={n} create_ms={}", at.elapsed().as_millis());
    let world = World::new();
    let mut lease = world.viewed(NOW);
    run_pull_begin(&mut lease, &RealOps, &begin_body('h'), NOW).expect("a pull pending");
    let env = AssetEnv { base: app.path(), open: &open_asset_file, windows: cfg!(windows) };
    for round in ["after-create", "again", "again"] {
        let at = Instant::now();
        // The page's wrapper splits at 65,536 keys and at the body cap; 40,000 of these keys stay under both.
        for batch in keys.chunks(40_000) {
            let mut body = Vec::new();
            for key in batch {
                body.extend_from_slice(&(key.len() as u32).to_le_bytes());
                body.extend_from_slice(key.as_bytes());
            }
            let reply = run_pull_flush(&mut lease, &RealOps, &env, &body).expect("a reply");
            assert!(reply.len() == batch.len() && reply.iter().all(|status| *status == 0));
        }
        println!("TIMING flush n={n} round={round} ms={}", at.elapsed().as_millis());
    }
}

/// Three roots over `n` assets. `shared`: the roots name the same buckets, as after chat-only syncs. Otherwise each root
/// has 256 buckets of its own, the most a walk of three roots can read.
fn walk_of(n: usize, shared: bool) {
    let world = World::new();
    let at = Instant::now();
    let mut roots: Vec<Vec<String>> = Vec::new();
    {
        let lease = world.viewed(NOW);
        let k = lease.session().obj_keys().unwrap();
        let mut rows: Vec<Vec<(String, Id32, usize)>> = vec![Vec::new(); 256];
        let mut writer = PackWriter::new(lease.session().sink()).unwrap();
        let mut packs = 0usize;
        let mut pack_id = || {
            packs += 1;
            Id26::random().expect("an id")
        };
        for i in 0..n {
            let plain = (i as u64).to_le_bytes();
            let oid = oid_of(k.id, 1, &plain);
            writer.add_object(&k, 1, oid, &plain, 64).unwrap();
            let key = asset_key(i);
            let bucket = usize::from_str_radix(&key[7..9], 16).unwrap();
            rows[bucket].push((key, oid, 100_000 + i));
            if writer.count() == 4_000 {
                writer.finish(&k, &pack_id()).unwrap();
                writer = PackWriter::new(lease.session().sink()).unwrap();
            }
        }
        rows.iter_mut().for_each(|row| row.sort());
        let mut plain_bytes = 0usize;
        for root in 0..3 {
            if shared && root > 0 {
                roots.push(roots[0].clone());
                continue;
            }
            let mut oids = Vec::new();
            for row in &rows {
                let list: Vec<_> = row.iter().map(|(key, oid, size)| json!([key, oid.to_text(), size + root])).collect();
                let plain = serde_json::to_vec(&list).unwrap();
                plain_bytes += plain.len();
                let oid = oid_of(k.id, 6, &plain);
                writer.add_object(&k, 6, oid, &plain, 65_536).unwrap();
                oids.push(oid.to_text());
            }
            roots.push(oids);
        }
        writer.finish(&k, &pack_id()).unwrap();
        println!("TIMING walk n={n} shared={shared} packs={packs} bucket_mib={}", plain_bytes >> 20);
    }
    for (c, (lineage, buckets)) in ['h', 'a', 'o'].into_iter().zip([(vec!['a'], &roots[0]), (vec![], &roots[1]), (vec![], &roots[2])]) {
        let mut body = world.body(c, &lineage, &[], world.tree);
        body["assets"] = json!(buckets);
        world.put_root(c, &body);
    }
    println!("TIMING walk n={n} shared={shared} setup_ms={}", at.elapsed().as_millis());
    for round in 0..3 {
        world.rig.sessions.revoke_on_reload();
        let token = world.rig.open().expect("open").token;
        let mut lease = world.rig.sessions.lease(token).unwrap();
        let at = Instant::now();
        run_view(&mut lease, &RealOps, NOW).expect("a view");
        let view_ms = at.elapsed().as_millis();
        let at = Instant::now();
        run_recover_at(&mut lease, &RealOps, NOW).expect("recover");
        println!("TIMING walk n={n} shared={shared} round={round} view_ms={view_ms} recover_ms={}", at.elapsed().as_millis());
        world.close(lease);
    }
}

#[test]
#[ignore = "diagnostic: writes a large synthetic library and times a walk of shared buckets"]
fn timing_recover_with_shared_buckets() {
    walk_of(count(), true);
}

#[test]
#[ignore = "diagnostic: writes a large synthetic library and times a walk of separate buckets"]
fn timing_recover_with_buckets_of_their_own() {
    walk_of(count(), false);
}
