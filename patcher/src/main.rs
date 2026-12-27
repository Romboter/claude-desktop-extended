// Builds Claude Desktop Extended on the user's own PC from Anthropic's official app, so that only our
// files are ever published.
//   cdx-patcher patch <app dir>                        add the loader to an unpacked app (all Linux needs)
//   cdx-patcher install <folder> <cdx-payload-N.zip>   Windows: fetch the app, patch it, put it in <folder>/app
//   cdx-patcher update <folder> <cdx-payload-N.zip>    Windows: rebuild when Claude or the payload is newer
//   cdx-patcher prepare <folder> <cdx-payload-N.zip>   Windows: the same, but build <folder>/next and leave app
//                                                      alone; the running app calls this
//   cdx-patcher apply <folder> [-- <args>]             Windows: once Claude closes, swap next in (and start it)
//   cdx-patcher rollback <folder> [-- <args>]          Windows: swap back to the build before the last update
// The payload zip holds loader/, extensions/ and bin/ (newer copies of this program), and is only used when <zip>.sig is signed with our key.
// The edited index.pre.js is appended to the end of the archive and its header entry repointed, so no
// other file moves and no asar library is needed.
use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{pkcs8::DecodePublicKey, Signature, VerifyingKey};
use serde_json::{json, Value};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::{fs, path::Path, process::Command, thread::sleep, time::Duration};

const HEAD: &str = "\"use strict\";";
const LINE: &str = "require(\"../../../cdx/loader/boot.js\");";
// the same key the app's updater trusts
const KEY: &str = include_str!("../../loader/update-key.pem");

type Res<T> = Result<T, Box<dyn std::error::Error>>;

fn sha(data: &[u8]) -> String {
    Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
}

fn u32_at(data: &[u8], at: usize) -> Res<usize> {
    Ok(u32::from_le_bytes(data.get(at..at + 4).ok_or("asar too short")?.try_into()?) as usize)
}

/// Returns (new archive, old header hash, new header hash).
fn splice(asar: &[u8]) -> Res<(Vec<u8>, String, String)> {
    let base = 8 + u32_at(asar, 4)?;
    let old_header = asar.get(16..16 + u32_at(asar, 12)?).ok_or("truncated header")?;
    let mut header: Value = serde_json::from_slice(old_header)?;
    let data = asar.get(base..).ok_or("truncated archive")?;

    let entry = header
        .pointer_mut("/files/.vite/files/build/files/index.pre.js")
        .ok_or("index.pre.js not in the archive")?;
    let offset: usize = entry["offset"].as_str().ok_or("no offset")?.parse()?;
    let size = entry["size"].as_u64().ok_or("no size")? as usize;
    let source = std::str::from_utf8(data.get(offset..offset + size).ok_or("entry out of range")?)?;
    let rest = source.strip_prefix(HEAD).ok_or("index.pre.js no longer starts with use strict")?;
    if source.contains("cdx/loader/boot.js") {
        return Err("the loader is already in".into());
    }
    let edited = format!("{HEAD}{LINE}{rest}");

    let block = entry["integrity"]["blockSize"].as_u64().ok_or("no integrity")? as usize;
    entry["integrity"]["hash"] = json!(sha(edited.as_bytes()));
    entry["integrity"]["blocks"] = json!(edited.as_bytes().chunks(block).map(sha).collect::<Vec<_>>());
    entry["size"] = json!(edited.len());
    entry["offset"] = json!(data.len().to_string());

    // Chromium pickles: [4][header size] then [payload size][string length][json, padded to 4]
    let text = serde_json::to_vec(&header)?;
    let padded = text.len().div_ceil(4) * 4;
    let mut out = Vec::with_capacity(asar.len() + edited.len() + 4096);
    for n in [4, padded + 8, padded + 4, text.len()] {
        out.extend_from_slice(&u32::try_from(n)?.to_le_bytes());
    }
    out.extend_from_slice(&text);
    out.resize(16 + padded, 0);
    out.extend_from_slice(data);
    out.extend_from_slice(edited.as_bytes());
    Ok((out, sha(old_header), sha(&text)))
}

/// Rewrites the hash in claude.exe's record for resources\app.asar, only if it names the old one.
fn move_record(exe: &mut [u8], old: &str, new: &str) -> Res<()> {
    let prefix: &[u8] = br#"{"file":"resources\\app.asar","alg":"SHA256","value":""#;
    let found: Vec<usize> = exe.windows(prefix.len()).enumerate()
        .filter(|(_, w)| *w == prefix).map(|(i, _)| i + prefix.len()).collect();
    let [at] = found[..] else { return Err(format!("{} integrity records, expected 1", found.len()).into()) };
    let slot = exe.get_mut(at..at + 64).ok_or("truncated record")?;
    if !slot.eq_ignore_ascii_case(old.as_bytes()) {
        return Err("the record does not name the original archive".into());
    }
    slot.copy_from_slice(new.as_bytes());
    Ok(())
}

/// Only Windows ties the archive to the exe; elsewhere the patched archive is all there is to write.
fn patch(app: &Path) -> Res<()> {
    let asar_path = app.join("resources/app.asar");
    let (asar, old, new) = splice(&fs::read(&asar_path)?)?;
    if cfg!(windows) {
        let exe_path = app.join("claude.exe");
        let mut exe = fs::read(&exe_path)?;
        move_record(&mut exe, &old, &new)?; // checked before anything is written
        fs::write(&asar_path, asar)?;
        fs::write(&exe_path, exe)?;
    } else {
        fs::write(&asar_path, asar)?;
    }
    println!("patched: {} -> {}", &old[..12], &new[..12]);
    Ok(())
}

const FEED: &str = if cfg!(target_arch = "aarch64") {
    "https://downloads.claude.ai/releases/win32/arm64"
} else {
    "https://downloads.claude.ai/releases/win32/x64"
};

/// curl and tar ship with Windows; named by full path so nothing on PATH can stand in.
fn system(tool: &str) -> Res<Command> {
    Ok(Command::new(Path::new(&std::env::var("SystemRoot")?).join("System32").join(tool)))
}

fn run(command: &mut Command) -> Res<()> {
    let status = command.status()?;
    if status.success() { Ok(()) } else { Err(format!("{command:?} failed: {status}").into()) }
}

fn curl(url: &str, to: &Path) -> Res<()> {
    run(system("curl.exe")?.args(["-fsSL", "--retry", "3", "--proto", "=https", "-o"]).arg(to).arg(url))
}

/// The newest full package in a Squirrel RELEASES list: (version, file, sha1, size).
fn newest(releases: &str) -> Res<(Vec<u32>, String, String, u64)> {
    releases.lines().filter_map(|line| {
        let mut part = line.trim_start_matches('\u{feff}').split_whitespace();
        let (sha1, file, size) = (part.next()?, part.next()?, part.next()?.parse().ok()?);
        let version = file.strip_prefix("AnthropicClaude-")?.strip_suffix("-full.nupkg")?;
        let version = version.split('.').map(|n| n.parse().ok()).collect::<Option<Vec<u32>>>()?;
        Some((version, file.to_string(), sha1.to_ascii_lowercase(), size))
    }).max().ok_or_else(|| "no full package listed in RELEASES".into())
}

/// The payload's number, after checking the signature. The signed text includes the number
/// (same format as scripts/sign.js), so an old signed zip cannot pass as a newer one.
fn check_payload(zip: &Path, key: &str) -> Res<u32> {
    let name = zip.file_name().and_then(|n| n.to_str()).ok_or("bad payload path")?;
    let number: u32 = name.strip_prefix("cdx-payload-").and_then(|n| n.strip_suffix(".zip"))
        .and_then(|n| n.parse().ok()).ok_or("the payload must be named cdx-payload-<number>.zip")?;
    let mut sig_path = zip.as_os_str().to_owned();
    sig_path.push(".sig");
    let signature = Signature::from_slice(&STANDARD.decode(fs::read_to_string(sig_path)?.trim())?)?;
    let message = format!("claude-extended payload-{number} {}", sha(&fs::read(zip)?));
    VerifyingKey::from_public_key_pem(key)?.verify_strict(message.as_bytes(), &signature)
        .map_err(|_| format!("bad signature for {name}; nothing was changed"))?;
    Ok(number)
}

/// The newest official package: (version, file, sha1, size). Also leaves <folder>/work empty.
fn latest(folder: &Path) -> Res<(String, String, String, u64)> {
    let work = folder.join("work");
    let _ = fs::remove_dir_all(&work);
    fs::create_dir_all(&work)?;
    let list = work.join("RELEASES");
    curl(&format!("{FEED}/RELEASES"), &list)?;
    let (version, file, sha1, size) = newest(&fs::read_to_string(&list)?)?;
    let version = version.iter().map(u32::to_string).collect::<Vec<_>>().join(".");
    Ok((version, file, sha1, size))
}

/// Make a complete patched app in <folder>/work/app without touching <folder>/app.
fn build(folder: &Path, release: &(String, String, String, u64), zip: &Path, number: u32) -> Res<std::path::PathBuf> {
    let (version, file, sha1, size) = release;
    let staging = folder.join("work/app");
    fs::create_dir_all(&staging)?;
    let package = folder.join(file);
    if !package.exists() {
        println!("downloading {file} ({} MB)", size / 1_000_000);
        curl(&format!("{FEED}/{file}"), &package)?;
    }
    let bytes = fs::read(&package)?;
    let got: String = Sha1::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if bytes.len() as u64 != *size || got != *sha1 {
        fs::remove_file(&package)?;
        return Err(format!("{file} does not match the RELEASES list; deleted it").into());
    }
    drop(bytes);

    println!("unpacking");
    run(system("tar.exe")?.arg("-xf").arg(&package).arg("-C").arg(&staging).args(["--strip-components", "2", "lib/net45"]))?;
    for extra in ["squirrel.exe", "claude_ExecutionStub.exe"] {
        let _ = fs::remove_file(staging.join(extra));
    }
    let cdx = staging.join("resources/cdx");
    fs::create_dir_all(&cdx)?;
    run(system("tar.exe")?.arg("-xf").arg(zip).arg("-C").arg(&cdx))?;
    if !cdx.join("loader/boot.js").is_file() {
        return Err("the payload has no loader/boot.js".into());
    }
    fs::write(cdx.join("installed.json"), json!({ "claude": version, "payload": number }).to_string())?;
    // shown in About, so two builds of one Claude version can be told apart
    fs::write(staging.join("resources/cdx-revision.txt"), number.to_string())?;
    patch(&staging)?;
    Ok(staging)
}

/// A running exe cannot be opened for writing.
fn closed(app: &Path) -> Res<()> {
    fs::OpenOptions::new().write(true).open(app.join("claude.exe"))
        .map_err(|e| format!("close Claude first ({e})"))?;
    Ok(())
}

/// The app that asked for a swap is still on its way out, so give it a while.
fn wait_closed(app: &Path, seconds: u64) -> Res<()> {
    for _ in 0..seconds * 4 {
        if closed(app).is_ok() {
            break;
        }
        sleep(Duration::from_millis(250));
    }
    closed(app)
}

/// Put `new` at <folder>/app and keep the old app as <folder>/previous. Undone if a step fails.
fn swap(folder: &Path, new: &Path) -> Res<()> {
    let (app, previous, old) = (folder.join("app"), folder.join("previous"), folder.join("work/old"));
    closed(&app)?;
    if previous.exists() && previous != new {
        fs::rename(&previous, &old)?;
    }
    let parked = folder.join("work/swap");
    let new = if new == previous { fs::rename(new, &parked)?; parked.as_path() } else { new };
    fs::rename(&app, &previous)?;
    if let Err(e) = fs::rename(new, &app) {
        fs::rename(&previous, &app)?;
        return Err(e.into());
    }
    Ok(())
}

fn install(folder: &Path, zip: &Path) -> Res<()> {
    let app = folder.join("app");
    if app.exists() {
        return Err(format!("{} already exists; use update", app.display()).into());
    }
    let number = check_payload(zip, KEY)?;
    let release = latest(folder)?;
    let staging = build(folder, &release, zip, number)?;
    // the copy the running app uses to update itself
    fs::copy(std::env::current_exe()?, folder.join("cdx-patcher.exe"))?;
    enable_updates(folder)?;
    fs::rename(&staging, &app)?; // the app folder only ever appears complete
    fs::remove_dir_all(folder.join("work"))?;
    println!("installed: Claude {} with payload {number} in {}", release.0, app.display());
    Ok(())
}

/// The app only switches its updater on when this file sits beside app\\. It is never run.
fn enable_updates(folder: &Path) -> Res<()> {
    fs::write(folder.join("Update.exe"), "")?;
    Ok(())
}

/// A payload can carry a newer patcher. Windows lets a running exe be renamed, not overwritten.
fn update_self(folder: &Path) -> Res<()> {
    let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    let new = folder.join("app/resources/cdx/bin").join(format!("cdx-patcher-{arch}.exe"));
    let mine = folder.join("cdx-patcher.exe");
    let Ok(bytes) = fs::read(&new) else { return Ok(()) };
    if fs::read(&mine).is_ok_and(|have| have == bytes) {
        return Ok(());
    }
    // one that cannot even say its version must not replace one that works
    run(Command::new(&new).arg("--version"))?;
    let old = folder.join("cdx-patcher.old.exe");
    let _ = fs::remove_file(&old);
    if mine.exists() {
        fs::rename(&mine, &old)?;
    }
    fs::write(&mine, bytes)?;
    Ok(())
}

/// The versions a build was made from, or Null.
fn built(app: &Path) -> Value {
    fs::read(app.join("resources/cdx/installed.json")).ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or(Value::Null)
}

/// Leaves a finished newer build in <folder>/next, or nothing to do. The last line printed says which:
/// "ready <claude> <payload>" or "up-to-date".
fn prepare(folder: &Path, zip: &Path) -> Res<()> {
    let have = built(&folder.join("app"));
    let number = check_payload(zip, KEY)?;
    if u64::from(number) < have["payload"].as_u64().ok_or("no installed build")? {
        return Err(format!("payload {number} is older than the installed one").into());
    }
    enable_updates(folder)?; // for an install made without it
    let release = latest(folder)?;
    let want = json!({ "claude": release.0, "payload": number });
    let next = folder.join("next");
    if have == want {
        let _ = fs::remove_dir_all(&next);
        println!("up-to-date");
    } else {
        if built(&next) != want {
            let staging = build(folder, &release, zip, number)?;
            let _ = fs::remove_dir_all(&next);
            fs::rename(&staging, &next)?; // next only ever appears complete
        }
        println!("ready {} {number}", release.0);
    }
    fs::remove_dir_all(folder.join("work"))?;
    Ok(())
}

/// Swap <folder>/<from> in as the app, then start it when `start` carries its arguments.
fn switch(folder: &Path, from: &str, start: Option<&[&str]>) -> Res<()> {
    // Windows will not rename app/ while this process sits in it, and the app starts us from there
    let folder = &std::path::absolute(folder)?;
    std::env::set_current_dir(folder)?;
    let new = folder.join(from);
    if !new.join("claude.exe").is_file() {
        return Err(format!("there is no {from} build").into());
    }
    wait_closed(&folder.join("app"), 60)?;
    let _ = fs::remove_dir_all(folder.join("work"));
    fs::create_dir_all(folder.join("work"))?;
    swap(folder, &new)?;
    fs::remove_dir_all(folder.join("work"))?;
    // going back keeps the newer patcher; a failure here must not stop the app from starting
    if from == "next" {
        if let Err(e) = update_self(folder) {
            eprintln!("kept the old patcher: {e}");
        }
    }
    if let Some(args) = start {
        Command::new(folder.join("app/claude.exe")).args(args).spawn()?;
    }
    Ok(())
}

fn update(folder: &Path, zip: &Path) -> Res<()> {
    closed(&folder.join("app"))?; // before the download
    prepare(folder, zip)?;
    if folder.join("next").exists() {
        switch(folder, "next", None)?;
        println!("updated");
    }
    Ok(())
}

fn main() -> Res<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    if !cfg!(windows) && args.first().is_some_and(|verb| !["patch", "--version"].contains(verb)) {
        return Err("only patch works here; the package manager installs and updates".into());
    }
    match args[..] {
        ["--version"] => {
            println!("{}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        ["patch", app] => patch(Path::new(app)),
        ["install", folder, zip] => install(Path::new(folder), Path::new(zip)),
        ["update", folder, zip] => update(Path::new(folder), Path::new(zip)),
        ["prepare", folder, zip] => prepare(Path::new(folder), Path::new(zip)),
        ["apply", folder] => switch(Path::new(folder), "next", None),
        ["apply", folder, "--", ref rest @ ..] => switch(Path::new(folder), "next", Some(rest)),
        ["rollback", folder] => switch(Path::new(folder), "previous", None),
        ["rollback", folder, "--", ref rest @ ..] => switch(Path::new(folder), "previous", Some(rest)),
        _ => Err("usage: cdx-patcher patch <app> | install|update|prepare <folder> <cdx-payload-N.zip> | apply|rollback <folder> [-- <args>]".into()),
    }
}

#[cfg(test)]
mod tests;
