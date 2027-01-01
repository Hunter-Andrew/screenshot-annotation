//! The mouse pointer as a layer of its own beside a Capture (ADR 0014). The frozen frames never hold the pointer;
//! capture.rs draws it apart, once on black and once on white, and here those two drawings become a small
//! see-through picture placed inside the Capture. Platform-independent so the tests run anywhere.

use crate::geometry::{MonitorBounds, Region};

/// The mouse pointer as Windows drew it at the moment of a capture.
pub struct PointerShot {
    /// Where its picture lies on the virtual screen, in physical pixels (the hotspot already taken off).
    pub bounds: MonitorBounds,
    /// The pointer drawn on black and on white: tightly packed RGBA rows of `bounds`, alpha meaningless.
    pub on_black: Vec<u8>,
    pub on_white: Vec<u8>,
}

/// The part of the pointer inside a Capture: where it goes, in Capture pixels, and its picture with transparency.
#[derive(Debug, PartialEq)]
pub struct PointerLayer {
    pub region: Region,
    pub rgba: Vec<u8>,
}

/// One pixel of the pointer from its two drawings; `under` is what the screen shows there. A part of the pointer
/// that inverts the screen (the text I-beam) is white on black and black on white: it is the opposite of `under`.
fn pixel(on_black: &[u8], on_white: &[u8], under: &[u8]) -> [u8; 4] {
    if (0..3).any(|c| on_white[c] < on_black[c]) {
        return [255 - under[0], 255 - under[1], 255 - under[2], 255];
    }
    let alpha = (0..3).map(|c| 255 - (on_white[c] - on_black[c])).max().unwrap_or(0);
    if alpha == 0 {
        return [0; 4];
    }
    let color = |c: usize| ((on_black[c] as u32 * 255 + alpha as u32 / 2) / alpha as u32).min(255) as u8;
    [color(0), color(1), color(2), alpha]
}

/// The pointer as a layer of the Capture that is `region` of `frame` (a monitor's frozen pixels, `monitor` its place on
/// the virtual screen). Cut off at the Capture's edges; `None` when nothing of the pointer shows inside it.
pub fn layer_in(shot: &PointerShot, frame: &[u8], monitor: MonitorBounds, region: Region) -> Option<PointerLayer> {
    let size = shot.bounds.width as usize * shot.bounds.height as usize * 4;
    let frame_size = monitor.width as usize * monitor.height as usize * 4;
    if shot.on_black.len() != size || shot.on_white.len() != size || frame.len() != frame_size {
        return None;
    }
    // The pointer's corner, in pixels of the monitor's frame.
    let (px, py) = (shot.bounds.x as i64 - monitor.x as i64, shot.bounds.y as i64 - monitor.y as i64);
    let left = px.max(region.x as i64);
    let top = py.max(region.y as i64);
    let right = (px + shot.bounds.width as i64).min((region.x as i64 + region.width as i64).min(monitor.width as i64));
    let bottom = (py + shot.bounds.height as i64).min((region.y as i64 + region.height as i64).min(monitor.height as i64));
    if left >= right || top >= bottom {
        return None;
    }
    let mut rgba = Vec::with_capacity(((right - left) * (bottom - top) * 4) as usize);
    for y in top..bottom {
        for x in left..right {
            let s = (((y - py) * shot.bounds.width as i64 + (x - px)) * 4) as usize;
            let f = ((y * monitor.width as i64 + x) * 4) as usize;
            rgba.extend_from_slice(&pixel(&shot.on_black[s..s + 3], &shot.on_white[s..s + 3], &frame[f..f + 3]));
        }
    }
    if rgba.chunks_exact(4).all(|p| p[3] == 0) {
        return None;
    }
    let region = Region {
        x: (left - region.x as i64) as u32,
        y: (top - region.y as i64) as u32,
        width: (right - left) as u32,
        height: (bottom - top) as u32,
    };
    Some(PointerLayer { region, rgba })
}

/// Draw the pointer onto a Capture's opaque pixels, `width` wide (the automatic clipboard copy, when it is shown).
pub fn draw_onto(capture: &mut [u8], width: u32, layer: &PointerLayer) {
    let r = layer.region;
    for (row, pixels) in layer.rgba.chunks_exact(r.width as usize * 4).enumerate() {
        let start = ((r.y as usize + row) * width as usize + r.x as usize) * 4;
        let Some(target) = capture.get_mut(start..start + pixels.len()) else { return };
        for (to, from) in target.chunks_exact_mut(4).zip(pixels.chunks_exact(4)) {
            let a = from[3] as u32;
            for c in 0..3 {
                to[c] = ((from[c] as u32 * a + to[c] as u32 * (255 - a) + 127) / 255) as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MONITOR: MonitorBounds = MonitorBounds { x: -10, y: 0, width: 4, height: 3 };

    fn frame() -> Vec<u8> {
        [40, 50, 60, 255].repeat(12)
    }

    /// A 2 x 1 pointer at `x`, `y` of the virtual screen: an opaque red pixel, then a half-transparent black one.
    fn shot(x: i32, y: i32) -> PointerShot {
        PointerShot {
            bounds: MonitorBounds { x, y, width: 2, height: 1 },
            on_black: vec![200, 0, 0, 0, 0, 0, 0, 0],
            on_white: vec![200, 0, 0, 0, 127, 127, 127, 0],
        }
    }

    #[test]
    fn a_pixel_is_opaque_see_through_partly_covered_or_inverting() {
        let under = [10, 20, 30];
        assert_eq!(pixel(&[200, 0, 0], &[200, 0, 0], &under), [200, 0, 0, 255]);
        assert_eq!(pixel(&[0; 3], &[255; 3], &under), [0; 4]);
        assert_eq!(pixel(&[0; 3], &[127; 3], &under), [0, 0, 0, 128]);
        assert_eq!(pixel(&[128; 3], &[255; 3], &under), [255, 255, 255, 128]);
        assert_eq!(pixel(&[255; 3], &[0; 3], &under), [245, 235, 225, 255]);
    }

    #[test]
    fn the_layer_is_placed_in_capture_pixels_also_on_a_monitor_left_of_the_primary() {
        let region = Region { x: 1, y: 1, width: 3, height: 2 };
        let layer = layer_in(&shot(-8, 2), &frame(), MONITOR, region).unwrap();
        assert_eq!(layer.region, Region { x: 1, y: 1, width: 2, height: 1 });
        assert_eq!(layer.rgba, vec![200, 0, 0, 255, 0, 0, 0, 128]);
    }

    #[test]
    fn a_pointer_over_the_edge_of_the_capture_is_cut_off_there() {
        let region = Region { x: 1, y: 0, width: 3, height: 3 };
        // Its first pixel lies left of the region.
        let layer = layer_in(&shot(-10, 0), &frame(), MONITOR, region).unwrap();
        assert_eq!((layer.region, layer.rgba), (Region { x: 0, y: 0, width: 1, height: 1 }, vec![0, 0, 0, 128]));
        // Its second pixel lies right of the monitor.
        let layer = layer_in(&shot(-7, 0), &frame(), MONITOR, region).unwrap();
        assert_eq!((layer.region, layer.rgba), (Region { x: 2, y: 0, width: 1, height: 1 }, vec![200, 0, 0, 255]));
    }

    #[test]
    fn there_is_no_layer_outside_the_capture_or_for_an_invisible_pointer() {
        let region = Region { x: 0, y: 0, width: 2, height: 2 };
        assert_eq!(layer_in(&shot(-8, 0), &frame(), MONITOR, region), None);
        assert_eq!(layer_in(&shot(500, 0), &frame(), MONITOR, region), None);
        // What the laser pointer leaves of the arrow while it hides it: nothing on black, nothing on white.
        let hidden = PointerShot { on_black: vec![0; 8], on_white: vec![255; 8], ..shot(-10, 0) };
        assert_eq!(layer_in(&hidden, &frame(), MONITOR, region), None);
    }

    #[test]
    fn a_buffer_of_the_wrong_size_gives_no_layer() {
        let region = Region { x: 0, y: 0, width: 2, height: 2 };
        assert_eq!(layer_in(&shot(-10, 0), &[0; 4], MONITOR, region), None);
        let short = PointerShot { on_white: vec![0; 4], ..shot(-10, 0) };
        assert_eq!(layer_in(&short, &frame(), MONITOR, region), None);
    }

    #[test]
    fn drawing_it_onto_the_capture_blends_and_touches_nothing_else() {
        let mut capture = [100, 100, 100, 255].repeat(4); // 2 x 2
        let layer = PointerLayer { region: Region { x: 0, y: 1, width: 2, height: 1 }, rgba: vec![200, 0, 0, 255, 0, 0, 0, 128] };
        draw_onto(&mut capture, 2, &layer);
        assert_eq!(capture, [100, 100, 100, 255, 100, 100, 100, 255, 200, 0, 0, 255, 50, 50, 50, 255]);
    }
}
