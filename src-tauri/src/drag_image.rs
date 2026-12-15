//! The picture under the pointer while books are dragged out of the window.
//!
//! The operating system takes one image for a whole drag: tauri-plugin-drag
//! hands macOS the same image for every file's `NSDraggingItem`, at the same
//! frame, and Windows and Linux a single bitmap. So the selection is drawn
//! into that one image here: up to three covers fanned as the app's
//! `CoverFan` draws them (the book the drag started on in front, the next
//! two tilted 10° behind it), and the number of books on a red badge when
//! there are several.

use std::sync::OnceLock;

use image::{imageops::FilterType, RgbaImage};

/// The widest a drag image's front cover is drawn, in pixels.
const MAX_COVER_PIXELS: f64 = 1024.0;
/// Covers drawn at most; the badge counts the rest.
pub const MAX_FANNED_COVERS: usize = 3;

const BACK_SHARE: f64 = 0.94;
const BACK_SHIFT: f64 = 0.5;
const BACK_TILT_DEGREES: f64 = 10.0;
const FRONT_LIFT: f64 = 0.06;

const CORNER_POINTS: f64 = 3.0;
const SHADOW_OFFSET_POINTS: f64 = 4.0;
const SHADOW_BLUR_POINTS: f64 = 6.0;
const SHADOW_ALPHA: f32 = 0.28;
const RIM_ALPHA: f32 = 0.2;

const BADGE_HEIGHT_POINTS: f64 = 20.0;
const BADGE_PADDING_POINTS: f64 = 6.0;
const BADGE_RED: [f32; 3] = [1.0, 59.0 / 255.0, 48.0 / 255.0];

const PLACEHOLDER_ASPECT: f64 = 1.5;

/// The bundled placeholder paintings, in the order the grid picks them.
pub const PLACEHOLDER_ARTWORK_COUNT: usize = 5;
const PLACEHOLDER_ARTWORK_BYTES: [&[u8]; PLACEHOLDER_ARTWORK_COUNT] = [
    include_bytes!("../../src/assets/1.jpg"),
    include_bytes!("../../src/assets/2.jpg"),
    include_bytes!("../../src/assets/3.jpg"),
    include_bytes!("../../src/assets/4.jpg"),
    include_bytes!("../../src/assets/5.jpg"),
];
static PLACEHOLDER_ARTWORK: [OnceLock<RgbaImage>; PLACEHOLDER_ARTWORK_COUNT] =
    [const { OnceLock::new() }; PLACEHOLDER_ARTWORK_COUNT];

/// The scale clamped to 1..=4, or 1 when it is not finite.
pub(crate) fn clamped_scale(scale: f64) -> f64 {
    if scale.is_finite() {
        scale.clamp(1.0, 4.0)
    } else {
        1.0
    }
}

/// A finite width in points and the front cover's pixel width at that scale.
pub(crate) fn cover_pixel_width(width: f64, scale: f64) -> (f64, u32) {
    let width = if width.is_finite() { width } else { 0.0 };
    let pixels = (width * clamped_scale(scale))
        .round()
        .clamp(1.0, MAX_COVER_PIXELS) as u32;
    (width, pixels)
}

fn placeholder_artwork_source(index: usize) -> &'static RgbaImage {
    let slot = index % PLACEHOLDER_ARTWORK_COUNT;
    PLACEHOLDER_ARTWORK[slot].get_or_init(|| {
        image::load_from_memory(PLACEHOLDER_ARTWORK_BYTES[slot])
            .expect("bundled placeholder artwork decodes")
            .to_rgba8()
    })
}

fn aspect_fill_crop(source: &RgbaImage, width: u32, height: u32) -> RgbaImage {
    let (source_width, source_height) = source.dimensions();
    let source_aspect = source_width as f64 / source_height as f64;
    let target_aspect = width as f64 / height as f64;
    let (crop_width, crop_height) = if source_aspect > target_aspect {
        let cropped = ((source_height as f64) * target_aspect)
            .round()
            .clamp(1.0, source_width as f64) as u32;
        (cropped, source_height)
    } else {
        let cropped = ((source_width as f64) / target_aspect)
            .round()
            .clamp(1.0, source_height as f64) as u32;
        (source_width, cropped)
    };
    let x = (source_width - crop_width) / 2;
    let y = (source_height - crop_height) / 2;
    let cropped = image::imageops::crop_imm(source, x, y, crop_width, crop_height).to_image();
    image::imageops::resize(&cropped, width, height, FilterType::Triangle)
}

/// One of the bundled placeholder paintings, decoded once and resized with a
/// centred aspect-fill crop to the front cover's pixel size.
pub fn placeholder_artwork(index: usize, width: f64, scale: f64) -> RgbaImage {
    let (_, target_width) = cover_pixel_width(width, scale);
    let target_height = ((target_width as f64 * PLACEHOLDER_ASPECT).round() as u32).max(1);
    aspect_fill_crop(
        placeholder_artwork_source(index),
        target_width,
        target_height,
    )
}

/// What to draw: covers already decoded, front first, and how many books.
pub struct Fan<'a> {
    pub covers: &'a [RgbaImage],
    pub count: usize,
    /// The front cover's width, in points.
    pub width: f64,
    /// Pixels per point.
    pub scale: f64,
}

/// A premultiplied RGBA canvas in linear 0–1 values.
struct Canvas {
    width: usize,
    height: usize,
    pixels: Vec<[f32; 4]>,
}

impl Canvas {
    fn new(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            pixels: vec![[0.0; 4]; width * height],
        }
    }

    /// Source-over, `colour` premultiplied.
    fn blend(&mut self, x: usize, y: usize, colour: [f32; 4]) {
        let pixel = &mut self.pixels[y * self.width + x];
        let keep = 1.0 - colour[3];
        for channel in 0..4 {
            pixel[channel] = colour[channel] + pixel[channel] * keep;
        }
    }

    fn into_image(self) -> RgbaImage {
        let mut out = RgbaImage::new(self.width as u32, self.height as u32);
        for (pixel, value) in out.pixels_mut().zip(self.pixels) {
            let alpha = value[3].clamp(0.0, 1.0);
            let unpremultiply = |channel: f32| {
                if alpha > 0.0 {
                    (channel / alpha).clamp(0.0, 1.0)
                } else {
                    0.0
                }
            };
            *pixel = image::Rgba([
                (unpremultiply(value[0]) * 255.0).round() as u8,
                (unpremultiply(value[1]) * 255.0).round() as u8,
                (unpremultiply(value[2]) * 255.0).round() as u8,
                (alpha * 255.0).round() as u8,
            ]);
        }
        out
    }
}

/// A cover placed on the canvas: its size and where its bottom centre sits,
/// tilted about that point.
#[derive(Clone, Copy)]
struct Placement {
    width: f64,
    height: f64,
    /// Bottom centre, in pixels.
    anchor: (f64, f64),
    /// Radians, clockwise on screen.
    tilt: f64,
}

impl Placement {
    /// Canvas point to the cover's own coordinates (0,0 its top left),
    /// `rotation` being the tilt's sine and cosine.
    fn local(&self, rotation: (f64, f64), x: f64, y: f64) -> (f64, f64) {
        let (dx, dy) = (x - self.anchor.0, y - self.anchor.1);
        let (sin, cos) = rotation;
        let u = dx * cos + dy * sin;
        let v = -dx * sin + dy * cos;
        (u + self.width / 2.0, v + self.height)
    }

    /// The canvas pixels the cover covers, `pad` pixels further each way.
    fn pixels(
        &self,
        pad: f64,
        shift: (f64, f64),
        canvas: &Canvas,
    ) -> (std::ops::Range<usize>, std::ops::Range<usize>) {
        let corners = self.corners();
        let fold = |pick: fn(&(f64, f64)) -> f64, start: f64, keep: fn(f64, f64) -> f64| {
            corners.iter().map(pick).fold(start, keep)
        };
        let span = |low: f64, high: f64, limit: usize| {
            let low = (low - pad).floor().max(0.0) as usize;
            let high = ((high + pad).ceil().max(0.0) as usize).min(limit);
            low.min(high)..high
        };
        (
            span(
                fold(|c| c.0, f64::INFINITY, f64::min) + shift.0,
                fold(|c| c.0, f64::NEG_INFINITY, f64::max) + shift.0,
                canvas.width,
            ),
            span(
                fold(|c| c.1, f64::INFINITY, f64::min) + shift.1,
                fold(|c| c.1, f64::NEG_INFINITY, f64::max) + shift.1,
                canvas.height,
            ),
        )
    }

    fn corners(&self) -> [(f64, f64); 4] {
        let (sin, cos) = self.tilt.sin_cos();
        [
            (-self.width / 2.0, -self.height),
            (self.width / 2.0, -self.height),
            (-self.width / 2.0, 0.0),
            (self.width / 2.0, 0.0),
        ]
        .map(|(u, v)| {
            (
                self.anchor.0 + u * cos - v * sin,
                self.anchor.1 + u * sin + v * cos,
            )
        })
    }

    /// How far inside the rounded rectangle a point is, in pixels
    /// (negative outside).
    fn inside(&self, u: f64, v: f64, radius: f64) -> f64 {
        let qx = (u - self.width / 2.0).abs() - (self.width / 2.0 - radius);
        let qy = (v - self.height / 2.0).abs() - (self.height / 2.0 - radius);
        let outside = (qx.max(0.0).hypot(qy.max(0.0))) + qx.max(qy).min(0.0);
        radius - outside
    }
}

fn bilinear(cover: &RgbaImage, u: f64, v: f64, width: f64, height: f64) -> [f32; 4] {
    let x = (u / width * cover.width() as f64 - 0.5).clamp(0.0, cover.width() as f64 - 1.0);
    let y = (v / height * cover.height() as f64 - 0.5).clamp(0.0, cover.height() as f64 - 1.0);
    let (x0, y0) = (x.floor() as u32, y.floor() as u32);
    let (x1, y1) = (
        (x0 + 1).min(cover.width() - 1),
        (y0 + 1).min(cover.height() - 1),
    );
    let (fx, fy) = ((x - x0 as f64) as f32, (y - y0 as f64) as f32);
    let at = |px: u32, py: u32| cover.get_pixel(px, py).0.map(|c| c as f32 / 255.0);
    let (a, b, c, d) = (at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1));
    let mut out = [0.0; 4];
    for channel in 0..4 {
        let top = a[channel] + (b[channel] - a[channel]) * fx;
        let bottom = c[channel] + (d[channel] - c[channel]) * fx;
        out[channel] = top + (bottom - top) * fy;
    }
    out
}

fn draw_cover(canvas: &mut Canvas, cover: &RgbaImage, place: &Placement, scale: f64) {
    let radius = (CORNER_POINTS * scale).min(place.width / 4.0);
    let rim = 0.5 * scale;
    let rotation = place.tilt.sin_cos();
    let (xs, ys) = place.pixels(1.0, (0.0, 0.0), canvas);
    for y in ys {
        for x in xs.clone() {
            let (u, v) = place.local(rotation, x as f64 + 0.5, y as f64 + 0.5);
            let depth = place.inside(u, v, radius);
            let coverage = (depth + 0.5).clamp(0.0, 1.0) as f32;
            if coverage <= 0.0 {
                continue;
            }
            let [r, g, b, a] = bilinear(cover, u, v, place.width, place.height);
            // A cover with see-through parts still reads as a book.
            let grey = 0x8a as f32 / 255.0;
            let (r, g, b) = (
                r * a + grey * (1.0 - a),
                g * a + grey * (1.0 - a),
                b * a + grey * (1.0 - a),
            );
            let edge = RIM_ALPHA * (1.0 - (depth / rim).clamp(0.0, 1.0) as f32);
            let shade = 1.0 - edge;
            canvas.blend(
                x,
                y,
                [
                    r * shade * coverage,
                    g * shade * coverage,
                    b * shade * coverage,
                    coverage,
                ],
            );
        }
    }
}

/// The error function, to within 1.5e-7 (Abramowitz and Stegun 7.1.26).
fn erf(x: f64) -> f64 {
    let t = 1.0 / (1.0 + 0.327_591_1 * x.abs());
    let poly = t
        * (0.254_829_592
            + t * (-0.284_496_736
                + t * (1.421_413_741 + t * (-1.453_152_027 + t * 1.061_405_429))));
    (1.0 - poly * (-x * x).exp()).copysign(x)
}

/// A soft shadow under the cover, drawn in one pass: the rounded
/// rectangle's edge smoothed as a Gaussian blur of `SHADOW_BLUR_POINTS`
/// would smooth it, without blurring a mask.
fn draw_shadow(canvas: &mut Canvas, place: &Placement, scale: f64) {
    let radius = (CORNER_POINTS * scale).min(place.width / 4.0);
    let offset = SHADOW_OFFSET_POINTS * scale;
    // Three box blurs a third of the blur wide, as CSS draws a shadow.
    let sigma = (SHADOW_BLUR_POINTS * scale * 0.37).max(0.5);
    let spread = 1.0 / (sigma * std::f64::consts::SQRT_2);
    let rotation = place.tilt.sin_cos();
    let (xs, ys) = place.pixels(3.0 * sigma, (0.0, offset), canvas);
    for y in ys {
        for x in xs.clone() {
            let (u, v) = place.local(rotation, x as f64 + 0.5, y as f64 + 0.5 - offset);
            let depth = place.inside(u, v, radius);
            let alpha = (0.5 * (1.0 + erf(depth * spread))) as f32 * SHADOW_ALPHA;
            if alpha > 0.002 {
                canvas.blend(x, y, [0.0, 0.0, 0.0, alpha]);
            }
        }
    }
}

/// Each digit as strokes on a box 0.56 wide and 1 tall (y down), drawn
/// with round ends, in the shape of a plain sans serif's figures.
fn digit_strokes(digit: u32) -> Vec<Vec<(f64, f64)>> {
    let arc = |cx: f64, cy: f64, rx: f64, ry: f64, from: f64, to: f64| -> Vec<(f64, f64)> {
        let steps = 24;
        (0..=steps)
            .map(|i| {
                let t = from + (to - from) * i as f64 / steps as f64;
                (cx + rx * t.cos(), cy + ry * t.sin())
            })
            .collect()
    };
    use std::f64::consts::{FRAC_PI_2, PI, TAU};
    match digit {
        0 => vec![arc(0.28, 0.5, 0.25, 0.46, 0.0, TAU)],
        1 => vec![vec![(0.08, 0.2), (0.33, 0.04), (0.33, 0.96)]],
        2 => {
            let mut top = arc(0.28, 0.29, 0.24, 0.25, -PI + 0.25, 0.55);
            top.extend([(0.04, 0.96), (0.54, 0.96)]);
            vec![top]
        }
        3 => vec![
            arc(0.27, 0.27, 0.23, 0.23, -PI + 0.5, FRAC_PI_2),
            arc(0.27, 0.72, 0.26, 0.24, -FRAC_PI_2, PI - 0.5),
        ],
        4 => vec![vec![(0.42, 0.96), (0.42, 0.04), (0.03, 0.7), (0.55, 0.7)]],
        5 => {
            let mut stroke = vec![(0.5, 0.04), (0.12, 0.04), (0.08, 0.46)];
            stroke.extend(arc(0.28, 0.68, 0.26, 0.28, -2.3, PI - 0.45));
            vec![stroke]
        }
        6 => vec![
            vec![(0.46, 0.04), (0.06, 0.66)],
            arc(0.28, 0.7, 0.25, 0.26, 0.0, TAU),
        ],
        7 => vec![vec![(0.03, 0.04), (0.54, 0.04), (0.2, 0.96)]],
        8 => vec![
            arc(0.28, 0.26, 0.21, 0.22, 0.0, TAU),
            arc(0.28, 0.72, 0.25, 0.24, 0.0, TAU),
        ],
        _ => vec![
            arc(0.28, 0.3, 0.25, 0.26, 0.0, TAU),
            vec![(0.5, 0.34), (0.1, 0.96)],
        ],
    }
}

const DIGIT_ADVANCE: f64 = 0.66;

fn distance_to_segment(p: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (abx, aby) = (b.0 - a.0, b.1 - a.1);
    let length = abx * abx + aby * aby;
    let t = if length > 0.0 {
        (((p.0 - a.0) * abx + (p.1 - a.1) * aby) / length).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (p.0 - a.0 - abx * t).hypot(p.1 - a.1 - aby * t)
}

/// A red capsule with the count in white, its top right at `corner`.
fn draw_badge(canvas: &mut Canvas, count: usize, corner: (f64, f64), scale: f64) {
    let digits: Vec<u32> = count
        .to_string()
        .chars()
        .filter_map(|c| c.to_digit(10))
        .collect();
    let height = BADGE_HEIGHT_POINTS * scale;
    let figure = height * 0.45;
    let text_width = figure * (DIGIT_ADVANCE * digits.len() as f64 - (DIGIT_ADVANCE - 0.56));
    let width = (text_width + 2.0 * BADGE_PADDING_POINTS * scale).max(height);
    let left = corner.0 - width;
    let top = corner.1;
    let radius = height / 2.0;
    let text_left = left + (width - text_width) / 2.0;
    let text_top = top + (height - figure) / 2.0;
    let strokes: Vec<Vec<(f64, f64)>> = digits
        .iter()
        .enumerate()
        .flat_map(|(index, &digit)| {
            digit_strokes(digit).into_iter().map(move |stroke| {
                stroke
                    .into_iter()
                    .map(|(x, y)| {
                        (
                            text_left + (x + DIGIT_ADVANCE * index as f64) * figure,
                            text_top + y * figure,
                        )
                    })
                    .collect()
            })
        })
        .collect();
    let half_stroke = figure * 0.085;
    let shadow = 1.0 * scale;
    let x_range = (left - shadow).floor().max(0.0) as usize
        ..((left + width + shadow).ceil() as usize).min(canvas.width);
    let y_range = (top - shadow).floor().max(0.0) as usize
        ..((top + height + 2.0 * shadow).ceil() as usize).min(canvas.height);
    let capsule = |px: f64, py: f64| {
        let cx = px.clamp(left + radius, left + width - radius);
        let cy = top + radius;
        radius - (px - cx).hypot(py - cy)
    };
    for y in y_range {
        for x in x_range.clone() {
            let p = (x as f64 + 0.5, y as f64 + 0.5);
            let below = (capsule(p.0, p.1 - shadow) / shadow + 0.5).clamp(0.0, 1.0) as f32;
            if below > 0.0 {
                canvas.blend(x, y, [0.0, 0.0, 0.0, below * 0.3]);
            }
            let fill = (capsule(p.0, p.1) + 0.5).clamp(0.0, 1.0) as f32;
            if fill <= 0.0 {
                continue;
            }
            canvas.blend(
                x,
                y,
                [
                    BADGE_RED[0] * fill,
                    BADGE_RED[1] * fill,
                    BADGE_RED[2] * fill,
                    fill,
                ],
            );
            let near = strokes
                .iter()
                .flat_map(|stroke| {
                    stroke
                        .windows(2)
                        .map(|pair| distance_to_segment(p, pair[0], pair[1]))
                })
                .fold(f64::INFINITY, f64::min);
            let ink = ((half_stroke - near + 0.5).clamp(0.0, 1.0) as f32) * fill;
            if ink > 0.0 {
                canvas.blend(x, y, [ink, ink, ink, ink]);
            }
        }
    }
}

/// The drag image for `fan`, with the count badge.
#[cfg_attr(not(test), allow(dead_code))]
pub fn compose(fan: &Fan) -> Option<RgbaImage> {
    compose_with_badge(fan, true)
}

/// The drag image for `fan`, or None when there is no slot to draw. The
/// count badge is drawn only when `with_badge` is true: macOS adds its own
/// native badge.
pub fn compose_with_badge(fan: &Fan, with_badge: bool) -> Option<RgbaImage> {
    let scale = clamped_scale(fan.scale);
    let (_, front_pixels) = cover_pixel_width(fan.width, fan.scale);
    let front_width = front_pixels as f64;
    let covers: Vec<&RgbaImage> = fan.covers.iter().take(MAX_FANNED_COVERS).collect();
    let (front, behind) = covers.split_first()?;
    let aspect = |cover: &RgbaImage| cover.height() as f64 / cover.width() as f64;
    let tilt = BACK_TILT_DEGREES.to_radians();
    // Back covers in the order they are drawn: left, then right.
    let mut places: Vec<(&RgbaImage, Placement)> = behind
        .iter()
        .zip([-1.0, 1.0])
        .map(|(cover, side)| {
            let width = front_width * BACK_SHARE;
            (
                *cover,
                Placement {
                    width,
                    height: width * aspect(cover),
                    anchor: (side * front_width * BACK_SHIFT, 0.0),
                    tilt: side * tilt,
                },
            )
        })
        .collect();
    places.push((
        front,
        Placement {
            width: front_width,
            height: front_width * aspect(front),
            anchor: (0.0, -front_width * FRONT_LIFT),
            tilt: 0.0,
        },
    ));
    let several = fan.count > 1;
    let show_badge = several && with_badge;
    let badge_room = if show_badge {
        BADGE_HEIGHT_POINTS * scale / 2.0
    } else {
        0.0
    };
    let margin = (SHADOW_BLUR_POINTS + SHADOW_OFFSET_POINTS) * scale;
    let corners: Vec<(f64, f64)> = places
        .iter()
        .flat_map(|(_, place)| place.corners())
        .collect();
    let min_x = corners.iter().map(|c| c.0).fold(f64::INFINITY, f64::min) - margin;
    let max_x = corners
        .iter()
        .map(|c| c.0)
        .fold(f64::NEG_INFINITY, f64::max)
        + margin;
    let min_y = corners.iter().map(|c| c.1).fold(f64::INFINITY, f64::min) - margin.max(badge_room);
    let max_y = corners
        .iter()
        .map(|c| c.1)
        .fold(f64::NEG_INFINITY, f64::max)
        + margin;
    let front_place = places.last().map(|(_, place)| *place)?;
    // The badge sits over the front cover's top right corner.
    let badge_corner = (
        front_place.anchor.0 + front_place.width / 2.0 + badge_room,
        front_place.anchor.1 - front_place.height - badge_room,
    );
    let max_x = if show_badge {
        max_x.max(badge_corner.0 + scale)
    } else {
        max_x
    };
    let width = (max_x - min_x).ceil() as usize;
    let height = (max_y - min_y).ceil() as usize;
    let mut canvas = Canvas::new(width, height);
    for (cover, place) in &mut places {
        place.anchor = (place.anchor.0 - min_x, place.anchor.1 - min_y);
        draw_shadow(&mut canvas, place, scale);
        draw_cover(&mut canvas, cover, place, scale);
    }
    if show_badge {
        draw_badge(
            &mut canvas,
            fan.count,
            (badge_corner.0 - min_x, badge_corner.1 - min_y),
            scale,
        );
    }
    Some(canvas.into_image())
}

/// A cover decoded and brought near the size it is drawn at, so the fan
/// samples a small image.
pub fn decode_cover(bytes: &[u8], width: f64, scale: f64) -> Option<RgbaImage> {
    let (_, pixels) = cover_pixel_width(width, scale);
    let cover = image::load_from_memory(bytes).ok()?;
    // A full-size cover is many times the size drawn: averaging its pixels
    // in boxes is several times faster than filtering, and as smooth.
    let smaller = if cover.width() >= pixels * 2 {
        cover.thumbnail(pixels, u32::MAX)
    } else {
        cover.resize(pixels, u32::MAX, FilterType::Triangle)
    };
    Some(smaller.to_rgba8())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(width: u32, height: u32, colour: [u8; 3]) -> RgbaImage {
        RgbaImage::from_pixel(
            width,
            height,
            image::Rgba([colour[0], colour[1], colour[2], 255]),
        )
    }

    fn fan(covers: &[RgbaImage], count: usize) -> RgbaImage {
        compose(&Fan {
            covers,
            count,
            width: 60.0,
            scale: 2.0,
        })
        .unwrap()
    }

    fn is_red(pixel: &image::Rgba<u8>) -> bool {
        pixel[0] > 230 && pixel[1] < 90 && pixel[2] < 90 && pixel[3] > 240
    }

    #[test]
    fn one_book_is_its_cover_at_the_asked_size_with_no_badge() {
        let out = fan(&[plain(120, 180, [0, 0, 200])], 1);
        let blue = out.pixels().filter(|p| p[2] > 150 && p[0] < 40).count();
        // The front cover is 120 × 180 pixels: 60 points at 2×.
        assert!((20_000..=21_600).contains(&blue), "{blue}");
        assert!(!out.pixels().any(is_red));
        // Room for the shadow on every side, nothing more.
        assert!(out.width() < 120 + 50 && out.height() < 180 + 50);
    }

    #[test]
    fn several_books_fan_their_covers_and_show_the_count() {
        let covers = [
            plain(120, 180, [0, 0, 200]),
            plain(120, 180, [0, 200, 0]),
            plain(120, 180, [200, 200, 0]),
        ];
        let out = fan(&covers, 3);
        let green = out.pixels().filter(|p| p[1] > 120 && p[0] < 60).count();
        let yellow = out
            .pixels()
            .filter(|p| p[0] > 120 && p[1] > 120 && p[2] < 60)
            .count();
        assert!(green > 500 && yellow > 500, "{green} {yellow}");
        // Back left on the left, back right on the right.
        let mean_x = |keep: &dyn Fn(&image::Rgba<u8>) -> bool| {
            let xs: Vec<u32> = out
                .enumerate_pixels()
                .filter(|(_, _, p)| keep(p))
                .map(|(x, _, _)| x)
                .collect();
            xs.iter().sum::<u32>() as f64 / xs.len() as f64
        };
        assert!(
            mean_x(&|p| p[1] > 120 && p[0] < 60)
                < mean_x(&|p| p[0] > 120 && p[1] > 120 && p[2] < 60)
        );
        assert!(out.pixels().any(is_red));
        assert!(out.width() > 120 * 2);
    }

    #[test]
    fn missing_covers_draw_placeholder_cards() {
        let covers = [
            placeholder_artwork(0, 60.0, 2.0),
            plain(120, 180, [0, 0, 200]),
            placeholder_artwork(2, 60.0, 2.0),
        ];
        let out = fan(&covers, 3);
        let warm = out
            .pixels()
            .filter(|p| {
                p[3] > 200
                    && (110..=190).contains(&p[0])
                    && (85..=170).contains(&p[1])
                    && (65..=150).contains(&p[2])
            })
            .count();
        assert!(warm > 1000, "{warm}");
        assert!(out.width() > 120 * 2);
    }

    #[test]
    fn a_single_placeholder_book_is_a_card() {
        let out = fan(&[placeholder_artwork(0, 60.0, 2.0)], 1);
        let opaque = out.pixels().filter(|p| p[3] > 200).count();
        assert!(opaque > 10_000, "{opaque}");
    }

    #[test]
    fn bundled_placeholder_artwork_fills_the_cover_size() {
        let mut images = Vec::new();
        for index in 0..PLACEHOLDER_ARTWORK_COUNT {
            let artwork = placeholder_artwork(index, 60.0, 2.0);
            assert_eq!(artwork.dimensions(), (120, 180));
            let first = artwork.get_pixel(0, 0).0;
            assert!(artwork.pixels().any(|pixel| pixel.0 != first));
            images.push(artwork);
        }
        assert!(images.windows(2).all(|pair| pair[0] != pair[1]));
    }

    #[test]
    fn badge_drawing_can_be_left_to_the_platform() {
        let covers = [plain(120, 180, [0, 0, 200]), plain(120, 180, [0, 200, 0])];
        let out = compose_with_badge(
            &Fan {
                covers: &covers,
                count: 3,
                width: 60.0,
                scale: 2.0,
            },
            false,
        )
        .unwrap();
        assert!(!out.pixels().any(is_red));
    }

    #[test]
    fn more_books_than_covers_still_count_them_all() {
        let covers = [plain(120, 180, [0, 0, 200]), plain(120, 180, [0, 200, 0])];
        let two = fan(&covers, 2);
        let seven = fan(&covers, 7);
        let wide = fan(&covers, 1234);
        let red = |image: &RgbaImage| image.pixels().filter(|p| is_red(p)).count();
        assert!(red(&two) > 0 && red(&seven) > 0);
        // A longer number gets a longer badge.
        assert!(red(&wide) > red(&seven) * 4 / 3);
    }

    #[test]
    fn white_figures_sit_on_the_badge() {
        let out = fan(&[plain(120, 180, [0, 0, 200])], 7);
        let white = out
            .pixels()
            .filter(|p| p[0] > 240 && p[1] > 240 && p[2] > 240 && p[3] > 240)
            .count();
        assert!(white > 20, "{white}");
    }

    #[test]
    fn no_cover_draws_nothing() {
        assert!(compose(&Fan {
            covers: &[],
            count: 3,
            width: 60.0,
            scale: 2.0
        })
        .is_none());
    }

    #[test]
    fn sizes_stay_sane() {
        let out = compose(&Fan {
            covers: &[plain(40, 60, [10, 10, 10])],
            count: 1,
            width: 50_000.0,
            scale: f64::NAN,
        })
        .unwrap();
        assert!(out.width() <= 1024 + 40);
    }

    /// Writes the drag images for 1, 2, 3, 7 and more books to DRAG_IMAGE_OUT, for
    /// looking at: `DRAG_IMAGE_OUT=dir cargo test -p citadel-desktop
    /// write_drag_image_samples -- --ignored`.
    #[test]
    #[ignore]
    fn write_drag_image_samples() {
        let dir = std::env::var("DRAG_IMAGE_OUT").expect("DRAG_IMAGE_OUT");
        let covers: Vec<RgbaImage> = std::env::var("DRAG_IMAGE_COVERS")
            .map(|list| {
                list.split(',')
                    .filter_map(|path| decode_cover(&std::fs::read(path).ok()?, 70.0, 2.0))
                    .collect()
            })
            .unwrap_or_else(|_| {
                vec![
                    plain(140, 210, [122, 44, 96]),
                    plain(140, 210, [46, 104, 124]),
                    plain(140, 210, [96, 64, 160]),
                ]
            });
        for count in [1, 2, 3, 7, 1234, 567_890] {
            let shown = &covers[..count.min(covers.len())];
            let out = compose(&Fan {
                covers: shown,
                count,
                width: 70.0,
                scale: 2.0,
            })
            .unwrap();
            out.save(format!("{dir}/drag-image-{count}.png")).unwrap();
        }
    }
}
