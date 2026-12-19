//! Library groups (ADR 0013): which group a Library image is in lives in the image's own file, in a small private
//! chunk, `snGR`, near the start (right after IHDR and the `snCT` change time), so the Library list reads it from the
//! file's first bytes. Its data is the group record as JSON (UTF-8) that the webview writes and reads; Rust never
//! parses it, it only finds, replaces and keeps it. Pure std, so the tests run anywhere.

/// The private chunk holding the image's group record (`GROUP_CHUNK` in annotatedImage.ts).
pub const GROUP_CHUNK: &[u8; 4] = b"snGR";
/// The largest group record accepted: a name is short, so a record is far smaller (the webview caps the name).
pub const GROUP_MAX: usize = 1024;

const SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
/// Signature (8) + IHDR chunk (12 + 13).
const AFTER_IHDR: usize = 33;
/// The `snCT` chunk (12 + 8), which the Library list reads at a fixed place right after IHDR.
const CHANGED_LEN: usize = 20;
/// How many bytes from the start of a file hold everything the Library list reads.
pub const HEAD_LEN: usize = AFTER_IHDR + CHANGED_LEN + 12 + GROUP_MAX;

/// The PNG CRC-32 (ISO 3309) of `parts` in a row.
pub fn crc32(parts: &[&[u8]]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for part in parts {
        for byte in *part {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = if crc & 1 != 0 { 0xedb8_8320 ^ (crc >> 1) } else { crc >> 1 };
            }
        }
    }
    !crc
}

/// One chunk at `offset`: (type, data start, end of chunk). None when it runs past `bytes`.
fn chunk_at(bytes: &[u8], offset: usize) -> Option<([u8; 4], usize, usize)> {
    let length = u32::from_be_bytes(bytes.get(offset..offset + 4)?.try_into().ok()?) as usize;
    let kind: [u8; 4] = bytes.get(offset + 4..offset + 8)?.try_into().ok()?;
    let end = offset.checked_add(12)?.checked_add(length)?;
    (end <= bytes.len()).then_some((kind, offset + 8, end))
}

fn is_png_with_ihdr(bytes: &[u8]) -> bool {
    bytes.len() >= AFTER_IHDR && bytes[..8] == SIGNATURE && &bytes[12..16] == b"IHDR"
}

/// The group record in a file's first bytes, or None (no group, or any other PNG). Looked for only where it is
/// written: right after IHDR, or after the `snCT` chunk that follows IHDR.
pub fn read_group(head: &[u8]) -> Option<String> {
    if !is_png_with_ihdr(head) {
        return None;
    }
    let mut offset = AFTER_IHDR;
    for _ in 0..2 {
        let (kind, start, end) = chunk_at(head, offset)?;
        if &kind == GROUP_CHUNK {
            let data = &head[start..end - 4];
            return (data.len() <= GROUP_MAX).then(|| String::from_utf8(data.to_vec()).ok()).flatten();
        }
        if &kind != b"snCT" {
            return None;
        }
        offset = end;
    }
    None
}

/// The group record anywhere in a whole PNG (used before a file is rewritten, to carry it over).
pub fn group_in(png: &[u8]) -> Option<Vec<u8>> {
    if !is_png_with_ihdr(png) {
        return None;
    }
    let mut offset = 8;
    while let Some((kind, start, end)) = chunk_at(png, offset) {
        if &kind == GROUP_CHUNK {
            return Some(png[start..end - 4].to_vec());
        }
        if &kind == b"IDAT" || &kind == b"IEND" {
            return None;
        }
        offset = end;
    }
    None
}

/// `png` with its group record set to `group` (or removed, for None): any `snGR` chunk is dropped and the new one is
/// placed right after IHDR, after the `snCT` chunk when that follows IHDR. Everything else is kept byte for byte,
/// so the pixels and the editable data are untouched.
pub fn with_group(png: &[u8], group: Option<&[u8]>) -> Result<Vec<u8>, String> {
    if !is_png_with_ihdr(png) {
        return Err("not a PNG".into());
    }
    if group.is_some_and(|g| g.len() > GROUP_MAX) {
        return Err("the group record is too large".into());
    }
    let mut chunks = Vec::new();
    let mut offset = 8;
    while offset < png.len() {
        let (kind, _, end) = chunk_at(png, offset).ok_or("the PNG has a truncated chunk")?;
        if &kind != GROUP_CHUNK {
            chunks.push((kind, offset, end));
        }
        offset = end;
    }
    let mut out = Vec::with_capacity(png.len() + group.map_or(0, |g| g.len() + 12));
    out.extend_from_slice(&png[..8]);
    let insert_after = if chunks.get(1).is_some_and(|c| &c.0 == b"snCT") { 1 } else { 0 };
    for (i, (_, start, end)) in chunks.iter().enumerate() {
        out.extend_from_slice(&png[*start..*end]);
        if i == insert_after {
            if let Some(data) = group {
                out.extend_from_slice(&(data.len() as u32).to_be_bytes());
                out.extend_from_slice(GROUP_CHUNK);
                out.extend_from_slice(data);
                out.extend_from_slice(&crc32(&[GROUP_CHUNK, data]).to_be_bytes());
            }
        }
    }
    Ok(out)
}

/// Auto-save of an open image: the editor writes the image without its group (the group is the Library's, not the
/// image's), so the record already in the file is carried over to the new bytes.
pub fn keep_group(old: Option<&[u8]>, new: &[u8]) -> Result<Vec<u8>, String> {
    match old.and_then(group_in) {
        Some(group) => with_group(new, Some(&group)),
        None => Ok(new.to_vec()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = (data.len() as u32).to_be_bytes().to_vec();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        out.extend_from_slice(&crc32(&[kind, data]).to_be_bytes());
        out
    }

    /// A small (not decodable) PNG: signature, IHDR, then the given chunks, IDAT and IEND.
    fn png(middle: &[Vec<u8>]) -> Vec<u8> {
        let mut out = SIGNATURE.to_vec();
        let mut ihdr = 4u32.to_be_bytes().to_vec();
        ihdr.extend_from_slice(&3u32.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
        out.extend(chunk(b"IHDR", &ihdr));
        for c in middle {
            out.extend_from_slice(c);
        }
        out.extend(chunk(b"IDAT", b"pixels"));
        out.extend(chunk(b"IEND", b""));
        out
    }

    #[test]
    fn crc32_matches_the_png_reference_value() {
        // The CRC of the IEND chunk every PNG ends with.
        assert_eq!(crc32(&[b"IEND"]), 0xae42_6082);
    }

    #[test]
    fn the_chunk_name_matches_the_frontend() {
        let ts = include_str!("../../src/core/annotatedImage.ts");
        assert!(ts.contains(r#"GROUP_CHUNK = "snGR""#));
    }

    #[test]
    fn a_group_is_written_after_the_change_time_and_read_from_the_head() {
        let changed = chunk(b"snCT", &[0, 0, 1, 2, 3, 4, 5, 6]);
        let file = png(&[changed.clone(), chunk(b"snAP", b"model")]);
        let grouped = with_group(&file, Some(br#"{"id":"g1"}"#)).unwrap();
        assert_eq!(&grouped[AFTER_IHDR..AFTER_IHDR + 20], &changed[..], "snCT stays where the list reads it");
        assert_eq!(&grouped[AFTER_IHDR + 24..AFTER_IHDR + 28], GROUP_CHUNK);
        assert_eq!(read_group(&grouped[..HEAD_LEN.min(grouped.len())]).as_deref(), Some(r#"{"id":"g1"}"#));
        assert_eq!(group_in(&grouped).as_deref(), Some(&br#"{"id":"g1"}"#[..]));
        assert!(grouped.windows(5).any(|w| w == b"model"), "the editable data is kept");
    }

    #[test]
    fn without_a_change_time_the_group_follows_ihdr() {
        let grouped = with_group(&png(&[]), Some(b"{}")).unwrap();
        assert_eq!(&grouped[AFTER_IHDR + 4..AFTER_IHDR + 8], GROUP_CHUNK);
        assert_eq!(read_group(&grouped).as_deref(), Some("{}"));
    }

    #[test]
    fn setting_a_group_replaces_the_old_one_and_none_removes_it() {
        let once = with_group(&png(&[]), Some(b"one")).unwrap();
        let twice = with_group(&once, Some(b"two")).unwrap();
        assert_eq!(twice.windows(4).filter(|w| w == GROUP_CHUNK).count(), 1);
        assert_eq!(read_group(&twice).as_deref(), Some("two"));
        let none = with_group(&twice, None).unwrap();
        assert_eq!(none, png(&[]));
        assert_eq!(read_group(&none), None);
    }

    #[test]
    fn an_auto_save_keeps_the_group_already_in_the_file() {
        let old = with_group(&png(&[]), Some(b"g")).unwrap();
        let new = png(&[chunk(b"snCT", &[0; 8])]);
        let saved = keep_group(Some(&old), &new).unwrap();
        assert_eq!(read_group(&saved).as_deref(), Some("g"));
        assert_eq!(keep_group(None, &new).unwrap(), new, "nothing to keep: the bytes as sent");
        assert_eq!(keep_group(Some(&png(&[])), &new).unwrap(), new);
    }

    #[test]
    fn records_that_are_too_large_or_files_that_are_not_pngs_are_refused() {
        assert!(with_group(&png(&[]), Some(&vec![b'x'; GROUP_MAX + 1])).is_err());
        assert!(with_group(b"not a png at all, not even close", Some(b"{}")).is_err());
        assert_eq!(read_group(b"nope"), None);
    }

    #[test]
    fn a_group_deeper_in_the_file_is_not_read_from_the_head() {
        let file = png(&[chunk(b"tEXt", b"hello"), chunk(GROUP_CHUNK, b"late")]);
        assert_eq!(read_group(&file), None);
        assert_eq!(group_in(&file).as_deref(), Some(&b"late"[..]), "but a rewrite still finds and keeps it");
    }
}
