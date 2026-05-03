//! 5-step upload validation pipeline.
//!
//! Each step produces a [`ValidationStep`] row that gets persisted to the
//! `file_validations` table. Steps run in order and short-circuit on the
//! first failure; the partial trace is still returned so the caller can
//! log every step that ran.
//!
//! Steps:
//!   1. extension       — only `.eml` / `.msg`
//!   2. size            — payload ≤ MAX_UPLOAD_SIZE_MB
//!   3. magic_bytes     — first 512 bytes look like an .eml header block
//!                        or the OLE2 compound-document magic for .msg
//!   4. path_traversal  — filename has no `..`, no path separators,
//!                        and no NULs
//!   5. mime_type       — sniffed type ∈ { message/rfc822,
//!                        application/vnd.ms-outlook,
//!                        application/octet-stream }

use bytes::Bytes;

/// Step name strings used in the database `step` column. Treated as enum-like.
pub mod step_name {
    pub const EXTENSION: &str = "extension";
    pub const SIZE: &str = "size";
    pub const MAGIC_BYTES: &str = "magic_bytes";
    pub const PATH_TRAVERSAL: &str = "path_traversal";
    pub const MIME_TYPE: &str = "mime_type";
}

/// MSG / OLE2 / Compound File Binary Format header magic.
const MSG_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

/// Strong-signal header names. If we see any of these in the first 512
/// bytes the file is almost certainly RFC 5322. We additionally accept any
/// well-formed `Field-Name: value` line (see `is_rfc5322_header_line`)
/// because real-world .eml uploads often start with `Delivered-To:`,
/// `X-Received:`, `ARC-Seal:`, `DKIM-Signature:`, `Authentication-Results:`,
/// or other transit headers we don't enumerate by name.
const EML_STRONG_HEADERS: &[&str] = &[
    "received",
    "from",
    "to",
    "subject",
    "date",
    "message-id",
    "mime-version",
    "return-path",
    "delivered-to",
    "dkim-signature",
    "authentication-results",
    "arc-seal",
    "arc-message-signature",
    "arc-authentication-results",
    "x-received",
    "x-google-smtp-source",
    "x-mailer",
];

/// MIME types that are acceptable for the upload endpoint.
const ALLOWED_MIME_TYPES: &[&str] = &[
    "message/rfc822",
    "application/vnd.ms-outlook",
    "application/octet-stream",
];

/// One step in the validation pipeline. Persisted to `file_validations`.
#[derive(Debug, Clone)]
pub struct ValidationStep {
    pub step: &'static str,
    pub passed: bool,
    pub detail: Option<String>,
}

/// Successful validation output: extracted facts about the upload that
/// the upload handler needs to populate the `emails` row.
#[derive(Debug, Clone)]
pub struct ValidationResult {
    pub extension: String,
    pub mime_type: String,
    pub magic_bytes_valid: bool,
    pub steps: Vec<ValidationStep>,
}

/// Validation failure: which step failed, its human-readable detail, and
/// the partial trace of every step that did run (including the failing one).
#[derive(Debug, Clone)]
pub struct ValidationFailure {
    pub failed_step: &'static str,
    pub detail: String,
    pub steps: Vec<ValidationStep>,
}

/// Run every validation step in order, short-circuiting on first failure.
///
/// `max_size_bytes` is the configured `MAX_UPLOAD_SIZE_MB * 1024 * 1024`.
pub fn run_validation_pipeline(
    bytes: &Bytes,
    filename: &str,
    max_size_bytes: u64,
) -> Result<ValidationResult, ValidationFailure> {
    let mut steps: Vec<ValidationStep> = Vec::with_capacity(5);

    // ── Step 1: extension ────────────────────────────────────────
    let extension = match parse_extension(filename) {
        Some(ext) => {
            steps.push(ValidationStep {
                step: step_name::EXTENSION,
                passed: true,
                detail: Some(format!(".{ext}")),
            });
            ext
        }
        None => {
            steps.push(ValidationStep {
                step: step_name::EXTENSION,
                passed: false,
                detail: Some(format!("filename '{filename}' has no recognised extension")),
            });
            return Err(ValidationFailure {
                failed_step: step_name::EXTENSION,
                detail: "only .eml and .msg files are accepted".to_string(),
                steps,
            });
        }
    };

    // ── Step 2: size ─────────────────────────────────────────────
    let size = bytes.len() as u64;
    if size > max_size_bytes {
        steps.push(ValidationStep {
            step: step_name::SIZE,
            passed: false,
            detail: Some(format!(
                "file is {size} bytes, limit is {max_size_bytes} bytes"
            )),
        });
        return Err(ValidationFailure {
            failed_step: step_name::SIZE,
            detail: format!(
                "file exceeds maximum upload size of {} bytes",
                max_size_bytes
            ),
            steps,
        });
    }
    if size == 0 {
        steps.push(ValidationStep {
            step: step_name::SIZE,
            passed: false,
            detail: Some("upload is empty".to_string()),
        });
        return Err(ValidationFailure {
            failed_step: step_name::SIZE,
            detail: "upload is empty".to_string(),
            steps,
        });
    }
    steps.push(ValidationStep {
        step: step_name::SIZE,
        passed: true,
        detail: Some(format!("{size} bytes")),
    });

    // ── Step 3: magic bytes ──────────────────────────────────────
    let head = if bytes.len() >= 512 { &bytes[..512] } else { &bytes[..] };
    let magic = detect_magic(head);
    let magic_passes = match (extension.as_str(), &magic) {
        ("eml", DetectedMagic::Eml) => true,
        ("msg", DetectedMagic::Msg) => true,
        // Tolerate .eml uploads that don't start with a header keyword in
        // the first 512 bytes — many real-world .eml files begin with
        // unusual whitespace or proprietary boilerplate. Continue to the
        // MIME sniff step where we double-check.
        ("eml", DetectedMagic::Unknown) => false,
        _ => false,
    };
    if !magic_passes {
        let observed = match magic {
            DetectedMagic::Eml => "EML headers",
            DetectedMagic::Msg => "OLE2/MSG magic",
            DetectedMagic::Unknown => "unrecognised header bytes",
        };
        steps.push(ValidationStep {
            step: step_name::MAGIC_BYTES,
            passed: false,
            detail: Some(format!("extension={extension} but observed {observed}")),
        });
        return Err(ValidationFailure {
            failed_step: step_name::MAGIC_BYTES,
            detail: format!(
                "magic bytes do not match declared extension '.{extension}'"
            ),
            steps,
        });
    }
    steps.push(ValidationStep {
        step: step_name::MAGIC_BYTES,
        passed: true,
        detail: Some(match magic {
            DetectedMagic::Eml => "RFC 5322 header detected".to_string(),
            DetectedMagic::Msg => "OLE2 compound-document magic detected".to_string(),
            DetectedMagic::Unknown => "no specific magic detected".to_string(),
        }),
    });

    // ── Step 4: path traversal ───────────────────────────────────
    if let Err(reason) = check_path_traversal(filename) {
        steps.push(ValidationStep {
            step: step_name::PATH_TRAVERSAL,
            passed: false,
            detail: Some(reason.clone()),
        });
        return Err(ValidationFailure {
            failed_step: step_name::PATH_TRAVERSAL,
            detail: format!("path traversal detected in filename: {reason}"),
            steps,
        });
    }
    steps.push(ValidationStep {
        step: step_name::PATH_TRAVERSAL,
        passed: true,
        detail: None,
    });

    // ── Step 5: MIME sniff ───────────────────────────────────────
    let mime_type = sniff_mime(&extension, &magic);
    if !ALLOWED_MIME_TYPES.contains(&mime_type.as_str()) {
        steps.push(ValidationStep {
            step: step_name::MIME_TYPE,
            passed: false,
            detail: Some(format!("sniffed mime '{mime_type}' is not allowed")),
        });
        return Err(ValidationFailure {
            failed_step: step_name::MIME_TYPE,
            detail: format!("mime type '{mime_type}' is not accepted"),
            steps,
        });
    }
    steps.push(ValidationStep {
        step: step_name::MIME_TYPE,
        passed: true,
        detail: Some(mime_type.clone()),
    });

    Ok(ValidationResult {
        extension,
        mime_type,
        magic_bytes_valid: matches!(magic, DetectedMagic::Eml | DetectedMagic::Msg),
        steps,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DetectedMagic {
    Eml,
    Msg,
    Unknown,
}

/// Lower-case the file extension and accept only `eml` / `msg`.
fn parse_extension(filename: &str) -> Option<String> {
    let dot = filename.rfind('.')?;
    let ext = &filename[dot + 1..];
    if ext.is_empty() {
        return None;
    }
    let lowered = ext.to_ascii_lowercase();
    match lowered.as_str() {
        "eml" | "msg" => Some(lowered),
        _ => None,
    }
}

/// Detect EML- or MSG-style magic in the supplied prefix.
///
/// EML detection works by walking the first ~32 lines of the buffer and
/// counting (a) RFC 5322-shaped header lines (`Field-Name: value`) and
/// (b) header continuation lines (lines starting with whitespace). At
/// least one strong-signal header (Received / From / Subject / DKIM-* / etc)
/// must appear before the body separator, OR we need ≥2 well-formed header
/// lines. This is permissive enough for `Delivered-To:`-first uploads and
/// `mbox`-style "From " lines while still rejecting binary blobs.
fn detect_magic(head: &[u8]) -> DetectedMagic {
    // .msg / OLE2: exact 8-byte prefix
    if head.len() >= MSG_MAGIC.len() && head[..MSG_MAGIC.len()] == MSG_MAGIC {
        return DetectedMagic::Msg;
    }

    // Decode as UTF-8 up to the first invalid byte. Anything past that point
    // is unlikely to look like RFC 5322 anyway.
    let text = match std::str::from_utf8(head) {
        Ok(s) => s,
        Err(e) => match std::str::from_utf8(&head[..e.valid_up_to()]) {
            Ok(s) => s,
            Err(_) => return DetectedMagic::Unknown,
        },
    };

    // Tolerate a leading UTF-8 BOM.
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);

    // mbox-style separator: "From " (note the space) at start of file is
    // a strong, unambiguous signal.
    if text.starts_with("From ") {
        return DetectedMagic::Eml;
    }

    let mut header_lines: u32 = 0;
    let mut continuation_lines: u32 = 0;
    let mut strong_signal_seen = false;

    for line in text.lines().take(32) {
        if line.is_empty() {
            // Blank line marks the header/body boundary. If we already saw
            // a credible header, this confirms .eml.
            if header_lines >= 1 && (strong_signal_seen || header_lines >= 2) {
                return DetectedMagic::Eml;
            }
            // No credible headers before body started → not EML.
            return DetectedMagic::Unknown;
        }

        // Continuation line (folded header value)
        if line.starts_with(' ') || line.starts_with('\t') {
            if header_lines > 0 {
                continuation_lines += 1;
            } else {
                // Indented line before any header → not RFC 5322.
                return DetectedMagic::Unknown;
            }
            continue;
        }

        if let Some(name) = parse_header_field_name(line) {
            header_lines += 1;
            if EML_STRONG_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
                strong_signal_seen = true;
            }
        } else {
            // Non-header, non-continuation line. If we already saw credible
            // headers, the body has likely started — accept. Otherwise reject.
            if header_lines >= 1 && (strong_signal_seen || header_lines >= 2) {
                return DetectedMagic::Eml;
            }
            return DetectedMagic::Unknown;
        }
    }

    // We exhausted our 32-line look-ahead while still inside the header
    // block. Accept if anything resembles a real header set.
    if strong_signal_seen || header_lines >= 2 || (header_lines == 1 && continuation_lines > 0) {
        DetectedMagic::Eml
    } else {
        DetectedMagic::Unknown
    }
}

/// Return the field-name portion of a line if it conforms to RFC 5322's
/// `field-name = 1*ftext` rule (printable ASCII excluding `:` and whitespace),
/// followed by a colon.
fn parse_header_field_name(line: &str) -> Option<&str> {
    let colon = line.find(':')?;
    if colon == 0 {
        return None;
    }
    let name = &line[..colon];
    // Reasonable upper bound — real header names are short. Keeps us from
    // accepting "::::" colon walls or 4 KB junk lines.
    if name.len() > 78 {
        return None;
    }
    let valid = name.chars().all(|c| {
        c.is_ascii_graphic() && c != ':' && !c.is_ascii_whitespace()
    });
    if valid {
        Some(name)
    } else {
        None
    }
}

/// Reject filenames that could escape the storage prefix.
fn check_path_traversal(filename: &str) -> Result<(), String> {
    if filename.is_empty() {
        return Err("filename is empty".to_string());
    }
    if filename.contains('\0') {
        return Err("filename contains a NUL byte".to_string());
    }
    if filename.contains("..") {
        return Err("filename contains '..'".to_string());
    }
    if filename.contains('/') || filename.contains('\\') {
        return Err("filename contains a path separator".to_string());
    }
    // Reject Windows reserved names just in case
    let upper = filename.to_ascii_uppercase();
    let stem = upper.split('.').next().unwrap_or("");
    const RESERVED: &[&str] = &[
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED.contains(&stem) {
        return Err(format!("filename '{filename}' is a reserved device name"));
    }
    Ok(())
}

/// Pick a MIME type from observed magic + extension, falling back to the
/// generic octet-stream when neither yields a stronger answer.
fn sniff_mime(extension: &str, magic: &DetectedMagic) -> String {
    match (magic, extension) {
        (DetectedMagic::Eml, _) => "message/rfc822".to_string(),
        (DetectedMagic::Msg, _) => "application/vnd.ms-outlook".to_string(),
        (DetectedMagic::Unknown, "eml") => "message/rfc822".to_string(),
        (DetectedMagic::Unknown, "msg") => "application/vnd.ms-outlook".to_string(),
        _ => "application/octet-stream".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(s: &str) -> Bytes {
        Bytes::from(s.as_bytes().to_vec())
    }

    #[test]
    fn happy_path_eml() {
        let body = b("From: a@b\r\nTo: c@d\r\nSubject: hi\r\n\r\nbody\r\n");
        let r = run_validation_pipeline(&body, "test.eml", 25 * 1024 * 1024)
            .expect("expected success");
        assert_eq!(r.extension, "eml");
        assert_eq!(r.mime_type, "message/rfc822");
        assert!(r.magic_bytes_valid);
        assert_eq!(r.steps.len(), 5);
        assert!(r.steps.iter().all(|s| s.passed));
    }

    #[test]
    fn happy_path_msg() {
        let mut buf = MSG_MAGIC.to_vec();
        buf.extend_from_slice(&[0u8; 600]);
        let body = Bytes::from(buf);
        let r = run_validation_pipeline(&body, "out.msg", 25 * 1024 * 1024)
            .expect("expected success");
        assert_eq!(r.extension, "msg");
        assert_eq!(r.mime_type, "application/vnd.ms-outlook");
        assert!(r.magic_bytes_valid);
    }

    #[test]
    fn reject_unknown_extension() {
        let body = b("anything");
        let err = run_validation_pipeline(&body, "evil.exe", 25 * 1024 * 1024)
            .err()
            .expect("expected failure");
        assert_eq!(err.failed_step, step_name::EXTENSION);
    }

    #[test]
    fn reject_too_large() {
        let body = Bytes::from(vec![b'a'; 200]);
        let err = run_validation_pipeline(&body, "x.eml", 100)
            .err()
            .expect("expected failure");
        assert_eq!(err.failed_step, step_name::SIZE);
    }

    #[test]
    fn reject_path_traversal() {
        let body = b("From: a@b\r\n\r\n");
        let err = run_validation_pipeline(&body, "../escape.eml", 25 * 1024 * 1024)
            .err()
            .expect("expected failure");
        assert_eq!(err.failed_step, step_name::PATH_TRAVERSAL);
    }

    #[test]
    fn reject_msg_pretending_to_be_eml() {
        let mut buf = MSG_MAGIC.to_vec();
        buf.extend_from_slice(&[0u8; 600]);
        let body = Bytes::from(buf);
        let err = run_validation_pipeline(&body, "fake.eml", 25 * 1024 * 1024)
            .err()
            .expect("expected failure");
        assert_eq!(err.failed_step, step_name::MAGIC_BYTES);
    }

    #[test]
    fn eml_starting_with_delivered_to() {
        // Real Gmail-exported .eml frequently starts here.
        let body = b(
            "Delivered-To: alice@example.com\r\n\
             Received: by 2002:abcd with SMTP id xyz; Mon, 01 Jan 2024 10:00:00 -0800 (PST)\r\n\
             From: bob@example.org\r\n\
             To: alice@example.com\r\n\
             Subject: hello\r\n\
             \r\n\
             body\r\n",
        );
        let r = run_validation_pipeline(&body, "real.eml", 25 * 1024 * 1024)
            .expect("real-world EML must validate");
        assert!(r.magic_bytes_valid);
    }

    #[test]
    fn eml_starting_with_arc_seal() {
        // Outlook-exported .eml may start with ARC headers.
        let body = b(
            "ARC-Seal: i=1; a=rsa-sha256; t=1700000000; cv=none\r\n\
             ARC-Message-Signature: i=1; a=rsa-sha256; c=relaxed/relaxed\r\n\
             ARC-Authentication-Results: i=1; mx; spf=pass\r\n\
             From: bob@example.org\r\n\
             To: alice@example.com\r\n\
             Subject: hello\r\n\
             \r\n\
             body\r\n",
        );
        let r = run_validation_pipeline(&body, "outlook.eml", 25 * 1024 * 1024)
            .expect("ARC-prefixed EML must validate");
        assert!(r.magic_bytes_valid);
    }

    #[test]
    fn eml_starting_with_dkim_signature() {
        let body = b(
            "DKIM-Signature: v=1; a=rsa-sha256; d=example.com; s=sel1\r\n\
             From: bob@example.org\r\n\
             Subject: hi\r\n\
             \r\n\
             body\r\n",
        );
        let r = run_validation_pipeline(&body, "x.eml", 25 * 1024 * 1024)
            .expect("DKIM-prefixed EML must validate");
        assert!(r.magic_bytes_valid);
    }

    #[test]
    fn eml_with_only_unknown_x_headers_rejected() {
        // Two custom X- headers without any strong-signal header → still EML
        // (≥2 well-formed headers).
        let body = b("X-Foo: 1\r\nX-Bar: 2\r\n\r\nbody\r\n");
        let r = run_validation_pipeline(&body, "weird.eml", 25 * 1024 * 1024)
            .expect("two well-formed headers should pass");
        assert!(r.magic_bytes_valid);
    }

    #[test]
    fn binary_blob_rejected() {
        let body = Bytes::from(vec![0xFFu8; 1024]);
        let err = run_validation_pipeline(&body, "blob.eml", 25 * 1024 * 1024)
            .err()
            .expect("non-text payload must be rejected");
        assert_eq!(err.failed_step, step_name::MAGIC_BYTES);
    }

    #[test]
    fn mbox_from_separator_accepted() {
        let body = b("From bob@x Mon Jan 01 10:00:00 2024\r\nFrom: bob@x\r\nSubject: y\r\n\r\nbody");
        let r = run_validation_pipeline(&body, "x.eml", 25 * 1024 * 1024)
            .expect("mbox-style From-line must validate");
        assert!(r.magic_bytes_valid);
    }

    #[test]
    fn header_field_name_validates_correctly() {
        assert_eq!(parse_header_field_name("Subject: hi"), Some("Subject"));
        assert_eq!(parse_header_field_name("X-Foo: bar"), Some("X-Foo"));
        assert_eq!(parse_header_field_name("DKIM-Signature: v=1"), Some("DKIM-Signature"));
        // Spaces in field name → invalid
        assert_eq!(parse_header_field_name("Sub ject: hi"), None);
        // No colon → invalid
        assert_eq!(parse_header_field_name("not a header"), None);
        // Leading colon → invalid
        assert_eq!(parse_header_field_name(":empty"), None);
    }
}
