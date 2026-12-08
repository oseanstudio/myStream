//! Materializes a bounded myStream file offer in a host-owned temporary directory.

use std::fs::OpenOptions;
use std::io::{Cursor, Read, Write};
use std::path::PathBuf;

use anyhow::{ensure, Context, Result};
use punktfunk_core::clipboard::CLIP_FETCH_CAP;

const MAGIC: &[u8; 8] = b"MYSTRM01";
const MAX_FILES: u16 = 16;
const MAX_OFFERS: usize = 4;

#[derive(Default)]
pub(super) struct Cache {
    entries: Vec<(u32, StagedFiles)>,
}

impl Cache {
    pub(super) fn paths(&self, seq: u32) -> Option<&[PathBuf]> {
        self.entries
            .iter()
            .find(|(id, _)| *id == seq)
            .map(|(_, files)| files.paths.as_slice())
    }

    pub(super) fn has_capacity(&self) -> bool {
        self.entries.len() < MAX_OFFERS
    }

    /// Keep paths available until the session ends, including during file-manager copies.
    pub(super) fn insert(&mut self, seq: u32, files: StagedFiles) -> &[PathBuf] {
        self.entries.push((seq, files));
        &self.entries.last().expect("inserted file offer").1.paths
    }
}

pub(super) struct StagedFiles {
    _dir: tempfile::TempDir,
    paths: Vec<PathBuf>,
}

/// The bundle is a header, count, then length-prefixed UTF-8 names and regular file bytes.
pub(super) fn stage(bytes: &[u8]) -> Result<StagedFiles> {
    ensure!(
        bytes.len() <= CLIP_FETCH_CAP,
        "file clipboard offer exceeds its size limit"
    );
    let mut reader = Cursor::new(bytes);
    ensure!(
        &read::<8>(&mut reader)? == MAGIC,
        "invalid file clipboard header"
    );
    let count = u16::from_be_bytes(read(&mut reader)?);
    ensure!(
        (1..=MAX_FILES).contains(&count),
        "invalid file clipboard count"
    );
    let mut builder = tempfile::Builder::new();
    builder.prefix("mystream-paste-");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o700));
    }
    let dir = builder.tempdir()?;
    let mut paths = Vec::with_capacity(count.into());
    for index in 0..count {
        let name_len = u16::from_be_bytes(read(&mut reader)?);
        let len = u32::from_be_bytes(read(&mut reader)?);
        ensure!(
            (1..=240).contains(&name_len),
            "invalid file clipboard name length"
        );
        let start = reader.position() as usize;
        let end = start + usize::from(name_len);
        let after = end
            .checked_add(len as usize)
            .context("file clipboard size overflow")?;
        ensure!(after <= bytes.len(), "truncated file clipboard offer");
        let name = std::str::from_utf8(&bytes[start..end]).context("decode file clipboard name")?;
        ensure!(safe_name(name), "unsafe file clipboard name");
        let directory = dir.path().join(index.to_string());
        std::fs::create_dir(&directory)?;
        let path = directory.join(name);
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?
            .write_all(&bytes[end..after])?;
        paths.push(path);
        reader.set_position(after as u64);
    }
    ensure!(
        reader.position() as usize == bytes.len(),
        "extra file clipboard bytes"
    );
    Ok(StagedFiles { _dir: dir, paths })
}

fn read<const N: usize>(reader: &mut impl Read) -> Result<[u8; N]> {
    let mut bytes = [0; N];
    reader
        .read_exact(&mut bytes)
        .context("read file clipboard header")?;
    Ok(bytes)
}

fn safe_name(name: &str) -> bool {
    if name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|ch| ch.is_control() || ":/\\<>\"|?*".contains(ch))
    {
        return false;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) && !["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(*prefix).is_some_and(|n| {
            matches!(
                n,
                "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

#[cfg(not(target_os = "windows"))]
pub(super) fn native_bytes(paths: &[PathBuf], mime: &str) -> Vec<u8> {
    let gnome = mime == super::GNOME_FILES;
    let (mut result, separator) = if gnome {
        (b"copy\n".to_vec(), b"\n".as_slice())
    } else {
        (Vec::new(), b"\r\n".as_slice())
    };
    for path in paths
        .iter()
        .filter_map(|path| url::Url::from_file_path(path).ok())
    {
        result.extend_from_slice(path.as_str().as_bytes());
        result.extend_from_slice(separator);
    }
    result
}

#[cfg(target_os = "windows")]
pub(super) fn native_bytes(paths: &[PathBuf], _mime: &str) -> Vec<u8> {
    use std::os::windows::ffi::OsStrExt;
    // DROPFILES has a 20-byte header followed by two-NUL-terminated UTF-16 paths.
    let mut result = vec![0; 20];
    result[0] = 20;
    result[16] = 1;
    for path in paths.iter().map(PathBuf::as_path) {
        result.extend(
            path.as_os_str()
                .encode_wide()
                .chain(Some(0))
                .flat_map(u16::to_le_bytes),
        );
    }
    result.extend_from_slice(&[0, 0]);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bundle(name: &str, contents: &[u8]) -> Vec<u8> {
        let mut bytes = MAGIC.to_vec();
        bytes.extend_from_slice(&1u16.to_be_bytes());
        bytes.extend_from_slice(&(name.len() as u16).to_be_bytes());
        bytes.extend_from_slice(&(contents.len() as u32).to_be_bytes());
        bytes.extend_from_slice(name.as_bytes());
        bytes.extend_from_slice(contents);
        bytes
    }

    #[test]
    fn stages_exact_bytes_under_private_directory() {
        let files = stage(&bundle("test résumé.txt", b"contents")).unwrap();
        assert!(files.paths[0].starts_with(files._dir.path()));
        assert_eq!(std::fs::read(&files.paths[0]).unwrap(), b"contents");
        assert!(!native_bytes(&files.paths, super::super::FILE_URLS).is_empty());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = files._dir.path().metadata().unwrap().permissions().mode();
            assert_eq!(mode & 0o077, 0);
        }
    }

    #[test]
    fn rejects_path_escape_reserved_names_and_incomplete_bundles() {
        for name in [
            "../outside",
            "C:outside",
            "\\outside",
            "CON.txt",
            "LPT1.dat",
            "..",
            "document ",
        ] {
            assert!(stage(&bundle(name, b"x")).is_err(), "{name}");
        }
        let mut bytes = bundle("ok.txt", b"x");
        bytes.pop();
        assert!(stage(&bytes).is_err());
    }
}
