//! Config-dir and owner-private file helpers, vendored from punktfunk's `pf-paths`.
//!
//! [`config_dir`] is XDG / `%ProgramData%`, overridable with `PUNKTFUNK_CONFIG_DIR`,
//! so the seat root sits beside the host's own config. [`create_secret_dir`] and
//! [`write_secret_file`] apply 0700 / 0600 on Unix and a SYSTEM + Administrators
//! DACL on Windows through `icacls` by absolute path. Windows refuses reparse
//! points on every path it hardens: hardening a junction would harden the
//! attacker-chosen target while the link stays theirs.
#![forbid(unsafe_code)]

use std::path::{Path, PathBuf};

/// `%ProgramData%\punktfunk` on Windows so the SYSTEM service and an elevated
/// operator share one directory; `$XDG_CONFIG_HOME/punktfunk` elsewhere.
pub fn config_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("PUNKTFUNK_CONFIG_DIR").filter(|s| !s.is_empty()) {
        return PathBuf::from(dir);
    }
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("ProgramData")
        .or_else(|| std::env::var_os("APPDATA"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("punktfunk")
}

/// Creates `dir` readable by SYSTEM and Administrators only. Unix is 0700.
pub fn create_secret_dir(dir: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        reject_reparse_point(dir)?;
        std::fs::create_dir_all(dir)?;
        let _hold = hold_plain_directory(dir)?;
        restrict_dir_to_system_admins(dir, first_hardening_of(dir));
        Ok(())
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
        let r = std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir);
        // `recursive` does not re-chmod an existing dir.
        if dir.exists() {
            let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
        }
        r
    }
}

#[cfg(windows)]
fn reject_reparse_point(path: &Path) -> std::io::Result<()> {
    // FILE_ATTRIBUTE_REPARSE_POINT. Hard-coded: this module stays pure-std.
    const REPARSE: u32 = 0x400;
    match std::fs::symlink_metadata(path) {
        Ok(md) => {
            use std::os::windows::fs::MetadataExt;
            if md.file_attributes() & REPARSE != 0 {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    format!(
                        "{} is a reparse point (junction/symlink) — refusing to use it as a \
                         security-sensitive path",
                        path.display()
                    ),
                ));
            }
            Ok(())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

#[cfg(windows)]
fn handle_is_reparse(file: &std::fs::File) -> std::io::Result<bool> {
    use std::os::windows::fs::MetadataExt;
    const REPARSE: u32 = 0x400;
    Ok(file.metadata()?.file_attributes() & REPARSE != 0)
}

/// Holds the directory open with no delete-share across the path-based ACL update.
#[cfg(windows)]
fn hold_plain_directory(path: &Path) -> std::io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    const BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const SHARE_READ_WRITE: u32 = 0x1 | 0x2;
    let file = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(SHARE_READ_WRITE)
        .custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT)
        .open(path)?;
    if handle_is_reparse(&file)? {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("{} is a reparse point", path.display()),
        ));
    }
    Ok(file)
}

/// First hardening of `dir` in this process is the pass that re-owns recursively.
/// A planted tree exists before the service starts, so one deep pass is enough.
#[cfg(windows)]
fn first_hardening_of(dir: &Path) -> bool {
    use std::collections::HashSet;
    use std::sync::{Mutex, OnceLock};
    static SEEN: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();
    SEEN.get_or_init(|| Mutex::new(HashSet::new()))
        .lock()
        .map(|mut s| s.insert(dir.to_path_buf()))
        .unwrap_or(false)
}

/// `icacls` by absolute path: a privileged service must never resolve it through `PATH`.
#[cfg(windows)]
fn icacls_path() -> String {
    std::env::var("SystemRoot")
        .map(|r| format!("{r}\\System32\\icacls.exe"))
        .unwrap_or_else(|_| "icacls".to_string())
}

/// Re-owns to Administrators (an owner keeps `WRITE_DAC`), strips inheritance,
/// grants SYSTEM and Administrators `(OI)(CI)(F)` and nobody else. Never fatal.
#[cfg(windows)]
fn restrict_dir_to_system_admins(dir: &Path, deep: bool) {
    let icacls = icacls_path();
    let mut own = std::process::Command::new(&icacls);
    own.arg(dir.as_os_str())
        .args(["/setowner", "*S-1-5-32-544"]); // BUILTIN\Administrators
    if deep {
        own.args(["/T", "/C", "/Q"]); // recurse, continue on error, quiet
    }
    let _ = own
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
    let status = std::process::Command::new(&icacls)
        .arg(dir.as_os_str())
        .args([
            "/inheritance:r",
            "/grant:r",
            "*S-1-5-18:(OI)(CI)(F)", // NT AUTHORITY\SYSTEM
            "/grant:r",
            "*S-1-5-32-544:(OI)(CI)(F)", // BUILTIN\Administrators
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
    match status {
        Ok(s) if s.success() => {}
        _ => tracing::warn!(
            dir = %dir.display(),
            "secret-dir DACL hardening did not fully succeed — a local user may be able to plant files"
        ),
    }
}

/// Unix: create and re-chmod 0600. Windows: `OpenOptions` cannot pass
/// `SECURITY_ATTRIBUTES` and this module forbids `unsafe`, so the file is
/// created empty, `icacls`'d, then written. A DACL failure unlinks the
/// still-empty file rather than leaving a readable stub. The bytes are
/// synced on this write handle: Windows refuses a flush through a
/// read-only handle, so callers must not reopen the file to sync it.
pub fn write_secret_file(path: &Path, contents: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    #[cfg(windows)]
    reject_reparse_point(path)?;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        const SHARE_READ_WRITE: u32 = 0x1 | 0x2;
        opts.share_mode(SHARE_READ_WRITE)
            .custom_flags(OPEN_REPARSE_POINT);
    }
    let mut f = opts.open(path)?;
    #[cfg(windows)]
    if handle_is_reparse(&f)? {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("{} is a reparse point", path.display()),
        ));
    }
    #[cfg(windows)]
    if let Err(e) = restrict_to_system_admins(path) {
        drop(f);
        let _ = std::fs::remove_file(path);
        return Err(e);
    }
    f.write_all(contents)?;
    f.flush()?;
    f.sync_all()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// Fatal on failure: the caller only controls the bytes it is about to write.
#[cfg(windows)]
fn restrict_to_system_admins(path: &Path) -> std::io::Result<()> {
    let status = std::process::Command::new(icacls_path())
        .arg(path.as_os_str())
        .args([
            "/inheritance:r",
            "/grant:r",
            "*S-1-5-18:(F)", // NT AUTHORITY\SYSTEM
            "/grant:r",
            "*S-1-5-32-544:(F)", // BUILTIN\Administrators
            "/grant:r",
            "*S-1-3-4:(F)", // OWNER RIGHTS
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()?;
    if status.success() {
        return Ok(());
    }
    Err(std::io::Error::other(format!(
        "icacls could not restrict {} to SYSTEM/Administrators ({status}) — it would be readable \
         by other local users",
        path.display()
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn precreated_directory_junction_is_refused() {
        let root =
            std::env::temp_dir().join(format!("seats-paths-junction-{}", std::process::id()));
        let target = root.join("target");
        let link = root.join("config");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&target).unwrap();
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&target)
            .status()
            .unwrap();
        assert!(status.success(), "mklink /J must work for a standard user");
        assert!(create_secret_dir(&link).is_err());
        std::fs::remove_dir(&link).unwrap();
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn secrets_are_owner_only_on_create_and_on_rewrite() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("seats-paths-secret-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        create_secret_dir(&dir).unwrap();
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&dir), 0o700, "a secrets dir is owner-only");

        let key = dir.join("key.pem");
        write_secret_file(&key, b"-----BEGIN PRIVATE KEY-----\n").unwrap();
        assert_eq!(mode(&key), 0o600);
        write_secret_file(&key, b"rotated").unwrap();
        assert_eq!(mode(&key), 0o600, "the rewrite path keeps 0600");
        assert_eq!(std::fs::read(&key).unwrap(), b"rotated", "and truncates");

        let planted = dir.join("control-token");
        std::fs::write(&planted, b"old").unwrap();
        std::fs::set_permissions(&planted, std::fs::Permissions::from_mode(0o644)).unwrap();
        write_secret_file(&planted, b"new").unwrap();
        assert_eq!(mode(&planted), 0o600);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
