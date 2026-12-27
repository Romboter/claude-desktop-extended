use super::*;
use std::path::PathBuf;

fn temp(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("cdx-patcher-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn testdata(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("testdata").join(name)
}

/// An archive holding one file before index.pre.js, laid out the way Electron writes it.
fn archive(source: &str) -> Vec<u8> {
    let header = json!({"files": {".vite": {"files": {"build": {"files": {
        "other.js": {"size": 5, "offset": "0"},
        "index.pre.js": {"size": source.len(), "offset": "5",
            "integrity": {"algorithm": "SHA256", "hash": "x", "blockSize": 8, "blocks": []}},
    }}}}}});
    let text = serde_json::to_vec(&header).unwrap();
    let padded = text.len().div_ceil(4) * 4;
    let mut out = Vec::new();
    for n in [4, padded + 8, padded + 4, text.len()] {
        out.extend_from_slice(&(n as u32).to_le_bytes());
    }
    out.extend_from_slice(&text);
    out.resize(16 + padded, 0);
    out.extend_from_slice(b"other");
    out.extend_from_slice(source.as_bytes());
    out
}

fn read_entry(asar: &[u8], name: &str) -> (Value, Vec<u8>) {
    let base = 8 + u32_at(asar, 4).unwrap();
    let header: Value = serde_json::from_slice(&asar[16..16 + u32_at(asar, 12).unwrap()]).unwrap();
    let entry = header["files"][".vite"]["files"]["build"]["files"][name].clone();
    let at = base + entry["offset"].as_str().unwrap().parse::<usize>().unwrap();
    let size = entry["size"].as_u64().unwrap() as usize;
    (entry, asar[at..at + size].to_vec())
}

#[test]
fn splice_adds_the_loader_and_leaves_other_files_alone() {
    let before = archive("\"use strict\";console.log(1)");
    let (after, old, new) = splice(&before).unwrap();
    let (entry, source) = read_entry(&after, "index.pre.js");
    assert_eq!(source, format!("{HEAD}{LINE}console.log(1)").into_bytes());
    assert_eq!(entry["integrity"]["hash"], sha(&source));
    assert_eq!(entry["integrity"]["blocks"].as_array().unwrap().len(), source.len().div_ceil(8));
    assert_eq!(read_entry(&after, "other.js").1, b"other");
    assert_ne!(old, new);
    assert_eq!(new, sha(&after[16..16 + u32_at(&after, 12).unwrap()]));
    assert!(splice(&after).is_err(), "a second splice must be refused");
}

#[test]
fn splice_refuses_what_it_does_not_recognise() {
    assert!(splice(b"not an archive").is_err());
    assert!(splice(&archive("console.log(1)")).is_err());
}

#[test]
fn the_record_moves_only_from_the_expected_hash() {
    let (old, new) = ("a".repeat(64), "b".repeat(64));
    let record = format!(r#"..{{"file":"resources\\app.asar","alg":"SHA256","value":"{old}"}}.."#);
    let mut exe = record.clone().into_bytes();
    assert!(move_record(&mut exe, &new, &old).is_err());
    assert_eq!(exe, record.as_bytes());
    move_record(&mut exe, &old, &new).unwrap();
    assert_eq!(exe, record.replace(&old, &new).into_bytes());
    assert!(move_record(&mut record.repeat(2).into_bytes(), &old, &new).is_err());
}

#[test]
fn newest_compares_versions_as_numbers() {
    let list = "\u{feff}AA AnthropicClaude-9.2.0-full.nupkg 1\nBB AnthropicClaude-10.0.0-full.nupkg 2\nCC AnthropicClaude-11.0.0-delta.nupkg 3\n";
    let (version, file, sha1, size) = newest(list).unwrap();
    assert_eq!((version, file.as_str(), sha1.as_str(), size), (vec![10, 0, 0], "AnthropicClaude-10.0.0-full.nupkg", "bb", 2));
    assert!(newest("").is_err());
}

#[test]
fn only_a_payload_signed_under_its_own_number_passes() {
    let key = fs::read_to_string(testdata("test-key.pub.pem")).unwrap();
    assert_eq!(check_payload(&testdata("cdx-payload-7.zip"), &key).unwrap(), 7);
    assert!(check_payload(&testdata("cdx-payload-7.zip"), KEY).is_err(), "another key");

    let dir = temp("payload");
    let zip = fs::read(testdata("cdx-payload-7.zip")).unwrap();
    for (name, bytes) in [("cdx-payload-8.zip", zip.clone()), ("cdx-payload-7.zip", [zip, b"x".to_vec()].concat())] {
        fs::write(dir.join(name), bytes).unwrap();
        fs::copy(testdata("cdx-payload-7.zip.sig"), dir.join(format!("{name}.sig"))).unwrap();
        assert!(check_payload(&dir.join(name), &key).is_err(), "{name}");
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn swap_keeps_the_old_build_and_can_go_back() {
    let dir = temp("swap");
    let make = |path: &str, mark: &str| {
        fs::create_dir_all(dir.join(path)).unwrap();
        fs::write(dir.join(path).join("claude.exe"), mark).unwrap();
    };
    let mark = |path: &str| fs::read_to_string(dir.join(path).join("claude.exe")).unwrap();
    make("app", "one");
    make("work/app", "two");
    swap(&dir, &dir.join("work/app")).unwrap();
    assert_eq!((mark("app"), mark("previous")), ("two".into(), "one".into()));
    // the app starts the patcher from inside app/, and Windows will not rename a running program's folder
    std::env::set_current_dir(dir.join("app")).unwrap();
    switch(&dir, "previous", None).unwrap();
    assert_eq!((mark("app"), mark("previous")), ("one".into(), "two".into()));
    assert!(switch(&dir, "next", None).is_err(), "nothing was prepared");
    std::env::set_current_dir(std::env::temp_dir()).unwrap();
    assert_eq!(mark("app"), "one");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_payload_patcher_that_cannot_run_is_not_taken() {
    let dir = temp("self");
    fs::create_dir_all(dir.join("app/resources/cdx/bin")).unwrap();
    fs::write(dir.join("cdx-patcher.exe"), "working").unwrap();
    for arch in ["x64", "arm64"] {
        fs::write(dir.join(format!("app/resources/cdx/bin/cdx-patcher-{arch}.exe")), "broken").unwrap();
    }
    assert!(update_self(&dir).is_err());
    assert_eq!(fs::read_to_string(dir.join("cdx-patcher.exe")).unwrap(), "working");
    fs::remove_dir_all(dir).unwrap();
}
