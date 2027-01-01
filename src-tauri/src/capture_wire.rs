//! The `take_capture` wire format, kept free of Tauri so it is testable on any host.
//! `src/platform/tauriBridge.ts` (`unpackCapture`) decodes it.

use crate::geometry::Region;

/// What the automatic clipboard copy of a new Capture did; the editor only reports it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClipboardOutcome {
    // Byte 0 means "not tried"; every delivered Capture is tried, so Rust never sends it.
    Copied = 1,
    Failed = 2,
}

/// The mouse pointer recorded beside a Capture (ADR 0014): where it goes, in Capture pixels, its PNG, and whether the
/// new image starts with it shown.
pub struct PointerOut<'a> {
    pub region: Region,
    pub png: &'a [u8],
    pub shown: bool,
}

/// u32 LE width, u32 LE height, f64 LE capture time (ms since the Unix epoch), one byte `ClipboardOutcome`, one byte for
/// the mouse pointer (0 none, 1 hidden, 2 shown), for a pointer its x, y, width, height and PNG length (u32 LE each) and
/// its PNG, then the Capture's PNG. An empty body means nothing is pending.
pub fn pack_capture(
    width: u32,
    height: u32,
    captured_at_ms: f64,
    clipboard: ClipboardOutcome,
    pointer: Option<&PointerOut>,
    png: &[u8],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(38 + pointer.map_or(0, |p| p.png.len()) + png.len());
    out.extend_from_slice(&width.to_le_bytes());
    out.extend_from_slice(&height.to_le_bytes());
    out.extend_from_slice(&captured_at_ms.to_le_bytes());
    out.push(clipboard as u8);
    match pointer {
        None => out.push(0),
        Some(p) => {
            out.push(if p.shown { 2 } else { 1 });
            for n in [p.region.x, p.region.y, p.region.width, p.region.height, p.png.len() as u32] {
                out.extend_from_slice(&n.to_le_bytes());
            }
            out.extend_from_slice(p.png);
        }
    }
    out.extend_from_slice(png);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_size_time_clipboard_outcome_then_the_png() {
        let packed = pack_capture(3, 2, 1.5, ClipboardOutcome::Copied, None, b"PNG");
        assert_eq!(&packed[0..4], 3u32.to_le_bytes());
        assert_eq!(&packed[4..8], 2u32.to_le_bytes());
        assert_eq!(&packed[8..16], 1.5f64.to_le_bytes());
        assert_eq!(packed[16], 1);
        assert_eq!(packed[17], 0);
        assert_eq!(&packed[18..], b"PNG");
    }

    #[test]
    fn a_mouse_pointer_goes_before_the_png_with_its_place_and_whether_it_shows() {
        let region = Region { x: 4, y: 5, width: 6, height: 7 };
        let pack = |shown| pack_capture(3, 2, 1.5, ClipboardOutcome::Copied, Some(&PointerOut { region, png: b"PTR!", shown }), b"PNG");
        assert_eq!((pack(false)[17], pack(true)[17]), (1, 2));
        let packed = pack(true);
        let numbers: Vec<u32> = packed[18..38].chunks_exact(4).map(|n| u32::from_le_bytes(n.try_into().unwrap())).collect();
        assert_eq!(numbers, [4, 5, 6, 7, 4]);
        assert_eq!(&packed[38..], b"PTR!PNG");
    }

    #[test]
    fn outcome_bytes_match_the_frontend() {
        // tauriBridge.ts: [undefined, "copied", "failed"][byte]
        let byte = |o| pack_capture(1, 1, 0.0, o, None, b"")[16];
        assert_eq!([byte(ClipboardOutcome::Copied), byte(ClipboardOutcome::Failed)], [1, 2]);
        let ts = include_str!("../../src/platform/tauriBridge.ts");
        assert!(ts.contains(r#"[undefined, "copied", "failed"]"#));
    }
}
