"""
Process Nano Banana studio product photographs into seamless 640 px WebP scale plates
for In the Jar (dark #100F0D and light #F0EFEB grounds) plus `plates.json` with exact
foot-row metadata and contact-shadow gate verification.

Usage:
  python3 frontend/scripts/in-the-jar/scale_photos.py --src-dir /path/to/raw/photos
"""
import argparse
import json
import os
import sys
import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "frontend", "src", "features", "inTheJar", "scale", "plates")

GROUNDS = {
    "dark": np.array([16.0, 15.0, 13.0], dtype=np.float32),   # #100F0D
    "light": np.array([240.0, 239.0, 235.0], dtype=np.float32),  # #F0EFEB
}

# Target relative widths beside the glass column (matches Core Sample proportions)
WIDTH_FACTORS = {
    "bread": 1.06,
    "cookies": 0.94,
    "milk": 0.78,
    "coffee": 0.92,
    "groceries": 0.88,
    "rent": 0.96,
}

ITEMS = ("bread", "cookies", "milk", "coffee", "groceries", "rent")


def fit_sweep_plane(rgb: np.ndarray) -> np.ndarray:
    """
    Fit a smooth 2D quadratic studio sweep background B(x, y) to the outer border ring
    (robust IRLS so occasional shadow tails near bottom-right do not bias the sweep).
    """
    h, w, _ = rgb.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xn = (xx / max(1, w - 1)) * 2.0 - 1.0
    yn = (yy / max(1, h - 1)) * 2.0 - 1.0

    # Sample top 8%, left 8%, right 8%, and bottom 4% border strip (excluding bottom-right shadow tail)
    border = (
        (yy < h * 0.08)
        | (xx < w * 0.07)
        | ((xx > w * 0.93) & (yy < h * 0.72))
        | ((yy > h * 0.95) & (xx < w * 0.45))
    )
    bx = xn[border]
    by = yn[border]
    A = np.stack([np.ones_like(bx), bx, by, bx * bx, bx * by, by * by], axis=1)
    full_A = np.stack(
        [np.ones_like(xn), xn, yn, xn * xn, xn * yn, yn * yn], axis=-1
    ).reshape(-1, 6)

    bg = np.zeros_like(rgb, dtype=np.float32)
    for c in range(3):
        vals = rgb[:, :, c][border]
        weights = np.ones_like(vals)
        coef = np.zeros(6, dtype=np.float32)
        for _ in range(4):
            W = weights[:, None]
            coef, _, _, _ = np.linalg.lstsq(A * W, vals * weights, rcond=None)
            resid = np.abs(vals - A @ coef)
            mad = float(np.median(resid)) + 0.5
            weights = 1.0 / np.maximum(1.0, resid / (2.0 * mad))
        bg[:, :, c] = (full_A @ coef).reshape(h, w)
    return np.clip(bg, 1.0, 254.0)


def flood_exterior(mask_bg_candidate: np.ndarray) -> np.ndarray:
    """4-connected BFS flood fill from all 4 image edges across background-candidate pixels."""
    h, w = mask_bg_candidate.shape
    visited = np.zeros((h, w), dtype=bool)
    from collections import deque

    q = deque()
    for x in range(w):
        if mask_bg_candidate[0, x] and not visited[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if mask_bg_candidate[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if mask_bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if mask_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        if cy > 0 and mask_bg_candidate[cy - 1, cx] and not visited[cy - 1, cx]:
            visited[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and mask_bg_candidate[cy + 1, cx] and not visited[cy + 1, cx]:
            visited[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and mask_bg_candidate[cy, cx - 1] and not visited[cy, cx - 1]:
            visited[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and mask_bg_candidate[cy, cx + 1] and not visited[cy, cx + 1]:
            visited[cy, cx + 1] = True
            q.append((cy, cx + 1))
    return visited


def gaussian_blur_arr(arr: np.ndarray, radius: float) -> np.ndarray:
    img = Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), "L")
    img = img.filter(ImageFilter.GaussianBlur(radius=radius))
    return np.asarray(img, dtype=np.float32) / 255.0


def dilate_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    img = Image.fromarray((mask.astype(np.uint8) * 255), "L")
    img = img.filter(ImageFilter.MaxFilter(size=radius * 2 + 1))
    return np.asarray(img) > 127


def erode_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    img = Image.fromarray((mask.astype(np.uint8) * 255), "L")
    img = img.filter(ImageFilter.MinFilter(size=radius * 2 + 1))
    return np.asarray(img) > 127


def keep_largest_component(mask: np.ndarray) -> np.ndarray:
    """Keep only the single largest 4-connected foreground component (drops stray sweep blotches)."""
    from collections import deque

    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int32)
    cur = 0
    best_label = 0
    best_size = 0
    # Seed search near the center region first, then full image
    for y in range(h):
        for x in range(w):
            if mask[y, x] and labels[y, x] == 0:
                cur += 1
                q = deque([(y, x)])
                labels[y, x] = cur
                cnt = 0
                while q:
                    cy, cx = q.popleft()
                    cnt += 1
                    if cy > 0 and mask[cy - 1, cx] and labels[cy - 1, cx] == 0:
                        labels[cy - 1, cx] = cur
                        q.append((cy - 1, cx))
                    if cy + 1 < h and mask[cy + 1, cx] and labels[cy + 1, cx] == 0:
                        labels[cy + 1, cx] = cur
                        q.append((cy + 1, cx))
                    if cx > 0 and mask[cy, cx - 1] and labels[cy, cx - 1] == 0:
                        labels[cy, cx - 1] = cur
                        q.append((cy, cx - 1))
                    if cx + 1 < w and mask[cy, cx + 1] and labels[cy, cx + 1] == 0:
                        labels[cy, cx + 1] = cur
                        q.append((cy, cx + 1))
                if cnt > best_size:
                    best_size = cnt
                    best_label = cur
    return labels == best_label if best_label > 0 else mask


def luma(rgb: np.ndarray) -> np.ndarray:
    return 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]


def process_pair(item: str, dark_path: str, light_path: str, target_w: int = 640):
    """
    Process dark and light photos of one subject together so their crop rectangle, dimensions,
    and footRow match cleanly across themes.
    """
    raw_dark = np.asarray(Image.open(dark_path).convert("RGB"), dtype=np.float32)
    raw_light = np.asarray(Image.open(light_path).convert("RGB"), dtype=np.float32)
    if raw_dark.shape != raw_light.shape:
        raw_light = np.asarray(
            Image.open(light_path)
            .convert("RGB")
            .resize((raw_dark.shape[1], raw_dark.shape[0]), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )

    h, w, _ = raw_dark.shape
    bg_dark = fit_sweep_plane(raw_dark)
    bg_light = fit_sweep_plane(raw_light)

    # Identify subject body cleanly using BOTH themes (subject differs strongly from light sweep
    # OR is brighter/more colorful than dark sweep, while neutral-grey shadow stays strictly
    # darker than sweep with near-zero chroma difference!)
    diff_dark = raw_dark - bg_dark
    diff_light = raw_light - bg_light
    luma_bg_dark = luma(bg_dark)
    luma_bg_light = luma(bg_light)
    luma_dark = luma(raw_dark)
    luma_light = luma(raw_light)

    # Chroma relative to sweep
    chroma_dark = np.max(diff_dark, axis=-1) - np.min(diff_dark, axis=-1)
    chroma_light = np.max(diff_light, axis=-1) - np.min(diff_light, axis=-1)

    # Pure background candidate on each theme (includes soft neutral cast shadows & gentle
    # sweep light gradients, excludes subject):
    bg_cand_dark = (
        ((luma_dark - luma_bg_dark) < 16.0) & (chroma_dark < 9.5)
    ) | (
        ((luma_dark - luma_bg_dark) < 22.0) & (chroma_dark < 4.5)
    )
    # Shadows & sweep on light mode are neutral close to sweep or darker shadow
    shadow_or_bg_light = (
        ((luma_light - luma_bg_light) < 16.0)
        & (chroma_light < 11.5)
        & ((luma_bg_light - luma_light) < 120.0)
    )

    # A pixel is exterior non-subject if it is background-or-shadow in BOTH dark AND light!
    exterior_cand = bg_cand_dark & shadow_or_bg_light
    # Flood from edges so interior dark regions (like dark espresso inside the glass!) stay 100% subject!
    exterior = flood_exterior(exterior_cand)
    subject = ~exterior
    # Clean tiny isolated noise specks and keep ONLY the centered subject component!
    subject = dilate_mask(erode_mask(subject, 2), 2)
    subject = keep_largest_component(subject)
    exterior = ~subject

    # Also detect the pure-sweep (no shadow) region on each theme for tight cropping + outer feather
    pure_bg_dark = (np.max(np.abs(diff_dark), axis=-1) < 6.0) & exterior
    pure_bg_light = (np.max(np.abs(diff_light), axis=-1) < 6.0) & exterior
    shadow_dark = exterior & (~pure_bg_dark) & ((luma_bg_dark - luma_dark) > 2.4)
    shadow_light = exterior & (~pure_bg_light) & ((luma_bg_light - luma_light) > 3.8)

    # Find subject bounding box and foot row (bottom-most solid row of the subject body)
    ys, xs = np.where(subject)
    if len(ys) == 0:
        raise RuntimeError(f"Failed to detect subject mask for {item}")
    sub_top, sub_bot = int(ys.min()), int(ys.max())
    sub_left, sub_right = int(xs.min()), int(xs.max())
    sub_w = sub_right - sub_left + 1
    sub_h = sub_bot - sub_top + 1

    # Include cast shadow envelope in crop box (with generous padding so shadow fades naturally to 0)
    env = subject | shadow_dark | shadow_light
    # Restrict shadow envelope to sensible zone around subject (within 40% width right, 18% below)
    yy, xx = np.mgrid[0:h, 0:w]
    near_zone = (
        (xx >= max(0, sub_left - int(sub_w * 0.16)))
        & (xx <= min(w - 1, sub_right + int(sub_w * 0.34)))
        & (yy >= max(0, sub_top - int(sub_h * 0.10)))
        & (yy <= min(h - 1, sub_bot + int(sub_h * 0.24)))
    )
    env = subject | ((shadow_dark | shadow_light) & near_zone)
    eys, exs = np.where(env)
    pad_x = max(24, int(sub_w * 0.08))
    pad_top = max(20, int(sub_h * 0.06))
    pad_bot = max(32, int(sub_h * 0.10))

    c_left = max(0, min(sub_left, int(exs.min())) - pad_x)
    c_right = min(w, max(sub_right, int(exs.max())) + pad_x)
    c_top = max(0, min(sub_top, int(eys.min())) - pad_top)
    c_bot = min(h, max(sub_bot, int(eys.max())) + pad_bot)

    # Keep the subject horizontally centered in the crop when possible (small bias right for shadow)
    crop_w = c_right - c_left
    crop_h = c_bot - c_top
    out_w = target_w
    out_h = max(64, int(round(target_w * (crop_h / crop_w))))
    scale = out_w / crop_w

    # Foot row in full-image coords: bottom-most row containing at least 3% of subject width
    # (avoids a single stray pixel or tip skewing the tabletop contact plane; for keys, the key tips
    # touch the table so 1.5% is exact).
    min_row_px = max(6, int(sub_w * 0.015))
    foot_y_full = sub_bot
    for r in range(sub_bot, sub_top, -1):
        if int(subject[r, sub_left : sub_right + 1].sum()) >= min_row_px:
            foot_y_full = r
            break
    foot_row = int(round((foot_y_full - c_top) * scale))

    # Build smooth subject protection weight (1 inside subject, softly transitions to 0 over 3 px)
    sub_soft = gaussian_blur_arr(subject.astype(np.float32), radius=1.8)
    sub_soft = np.clip((sub_soft - 0.15) / 0.70, 0.0, 1.0)
    # Keep solid interior at exact 1.0
    sub_core = erode_mask(subject, 2)
    sub_w_map = np.where(sub_core, 1.0, sub_soft)

    results = {}
    for theme, raw, bg, ground in (
        ("dark", raw_dark, bg_dark, GROUNDS["dark"]),
        ("light", raw_light, bg_light, GROUNDS["light"]),
    ):
        # Compute shadow-preserving background-normalized image for exterior pixels
        # Ratio maps local sweep B(x,y) -> exact ground T, keeping contact shadow ratio intact!
        ratio = raw / np.maximum(bg, 1.0)
        if theme == "dark":
            # On dark sweep (bg ~ 24-32 -> ground ~ 16), restrict shadow darkening strictly to a tight
            # elliptical zone under & right of the subject so outer dark sweep never leaves a box seam!
            shadow_gain = np.clip(ratio, 0.08, 1.0)
            # Elliptical shadow envelope centered just below-right of the subject foot
            cx_s = (sub_left + sub_right) * 0.5 + sub_w * 0.08
            cy_s = sub_bot + sub_h * 0.02
            rx_s = max(20.0, sub_w * 0.72)
            ry_s = max(16.0, sub_h * 0.34)
            ell_d = np.sqrt(((xx - cx_s) / rx_s) ** 2 + ((yy - cy_s) / ry_s) ** 2)
            shadow_zone = np.clip(1.0 - (ell_d - 0.58) / 0.42, 0.0, 1.0)
            shadow_zone = shadow_zone * shadow_zone * (3.0 - 2.0 * shadow_zone)
            # Snap tiny noise within 7% of sweep to exact 1.0 and fade shadow smoothly to 0 outside zone
            near_sweep = np.clip((1.0 - shadow_gain - 0.07) / 0.14, 0.0, 1.0) * shadow_zone[:, :, None]
            eff_gain = 1.0 - near_sweep * (1.0 - shadow_gain)
            bg_norm = ground[None, None, :] * (eff_gain ** 1.15)
        else:
            # On light sweep (bg ~ 236-244 -> ground ~ 240), exact ratio preserves neutral grey shadow
            shadow_gain = np.clip(ratio, 0.05, 1.02)
            # Snap tiny sweep fluctuations (< 1.4%) to exact 1.0
            near_sweep = np.clip((np.abs(1.0 - shadow_gain) - 0.014) / 0.025, 0.0, 1.0)
            eff_gain = 1.0 + near_sweep * (shadow_gain - 1.0)
            bg_norm = np.clip(ground[None, None, :] * eff_gain, 0.0, 255.0)

        # Blend: 100% untouched photograph on subject, normalized ground+shadow outside
        out_rgb = raw * sub_w_map[:, :, None] + bg_norm * (1.0 - sub_w_map[:, :, None])

        # Softly fade any residual background variation to exact ground near the crop edges
        # AND compute clean alpha so pure-ground outer border is transparent (zero overlap seams!)
        crop_rgb = out_rgb[c_top:c_bot, c_left:c_right, :]
        crop_sub = sub_w_map[c_top:c_bot, c_left:c_right]
        ch, cw, _ = crop_rgb.shape

        # Edge feather distance from all 4 crop borders (px)
        fy, fx = np.mgrid[0:ch, 0:cw].astype(np.float32)
        dist_edge = np.minimum(np.minimum(fx, cw - 1 - fx), np.minimum(fy, ch - 1 - fy))
        feather_px = max(14.0, min(cw, ch) * 0.055)
        edge_keep = np.clip(dist_edge / feather_px, 0.0, 1.0)
        edge_keep = edge_keep * edge_keep * (3.0 - 2.0 * edge_keep)
        # Never touch the subject itself
        edge_mix = np.maximum(crop_sub, edge_keep)
        crop_rgb = crop_rgb * edge_mix[:, :, None] + ground[None, None, :] * (1.0 - edge_mix[:, :, None])

        # Alpha channel: 1 on subject + anywhere pixel visibly differs from exact ground,
        # smoothly falling to 0 in pure-ground outer region so it blends seamlessly anywhere
        delta_ground = np.max(np.abs(crop_rgb - ground[None, None, :]), axis=-1)
        vis = np.clip((delta_ground - 0.6) / 3.0, 0.0, 1.0)
        alpha_raw = np.maximum(crop_sub, vis)
        alpha_smooth = gaussian_blur_arr(alpha_raw, radius=2.5)
        alpha = np.maximum(crop_sub, np.clip(alpha_smooth * 1.35, 0.0, 1.0)) * edge_mix
        alpha = np.where(crop_sub > 0.95, 1.0, np.clip(alpha, 0.0, 1.0))

        rgba = np.concatenate(
            [
                np.clip(np.round(crop_rgb), 0, 255).astype(np.uint8),
                np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)[:, :, None],
            ],
            axis=-1,
        )
        pil_img = Image.fromarray(rgba, "RGBA").resize((out_w, out_h), Image.Resampling.LANCZOS)

        os.makedirs(OUT_DIR, exist_ok=True)
        out_path = os.path.join(OUT_DIR, f"{item}-{theme}.webp")
        pil_img.save(out_path, "WEBP", quality=92, method=6)

        # Verify Opus contact gate: darkest shadow row at/below foot is within 4 px of footRow
        # Compose over exact ground and inspect luminance across subject horizontal span
        comp = np.asarray(pil_img, dtype=np.float32)
        a_f = comp[:, :, 3:4] / 255.0
        flat = comp[:, :, :3] * a_f + ground[None, None, :] * (1.0 - a_f)
        flat_l = luma(flat)
        x0 = max(0, int(round((sub_left - c_left) * scale)))
        x1 = min(out_w, int(round((sub_right - c_left) * scale)))
        band_top = max(0, foot_row - 3)
        band_bot = min(out_h, foot_row + 18)
        row_mins = np.min(flat_l[band_top:band_bot, x0:x1], axis=1)
        darkest_row = band_top + int(np.argmin(row_mins))
        gap_px = darkest_row - foot_row

        size_kb = os.path.getsize(out_path) / 1024.0
        print(
            f"[plate] {item}-{theme}.webp -> {out_w}x{out_h} ({size_kb:.1f} kB) "
            f"footRow={foot_row} darkestContactRow={darkest_row} (delta={gap_px:+d} px)",
            flush=True,
        )
        results[theme] = {
            "darkestContactRow": darkest_row,
            "contactDeltaPx": gap_px,
        }

    return {
        "width": out_w,
        "height": out_h,
        "footRow": foot_row,
        "footTrim": round((out_h - foot_row) / out_h, 4),
        "widthFactor": WIDTH_FACTORS[item],
        "contact": results,
    }


def find_latest(src_dir: str, prefix: str) -> str:
    matches = sorted(
        f
        for f in os.listdir(src_dir)
        if f.startswith(prefix) and f.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))
    )
    if not matches:
        raise FileNotFoundError(f"No image matching {prefix}* in {src_dir}")
    return os.path.join(src_dir, matches[-1])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--src-dir", required=True)
    parser.add_argument("--preview-out", default=None)
    args = parser.parse_args()

    meta = {}
    for item in ITEMS:
        dark_path = find_latest(args.src_dir, f"jar_plate_{item}_dark")
        light_path = find_latest(args.src_dir, f"jar_plate_{item}_light")
        meta[item] = process_pair(item, dark_path, light_path, target_w=640)

    json_path = os.path.join(OUT_DIR, "plates.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
        f.write("\n")
    print(f"[plates.json] wrote {json_path}", flush=True)

    if args.preview_out:
        # Render a 6x2 verification contact sheet composited onto exact #100F0D and #F0EFEB
        cell_w, cell_h = 340, 340
        sheet = Image.new("RGB", (cell_w * 6, cell_h * 2), (16, 15, 13))
        for r_idx, (theme, g_rgb) in enumerate((("dark", (16, 15, 13)), ("light", (240, 239, 235)))):
            band = Image.new("RGB", (cell_w * 6, cell_h), g_rgb)
            sheet.paste(band, (0, r_idx * cell_h))
            for c_idx, item in enumerate(ITEMS):
                im = Image.open(os.path.join(OUT_DIR, f"{item}-{theme}.webp")).convert("RGBA")
                scale = min((cell_w - 28) / im.width, (cell_h - 28) / im.height)
                nw, nh = max(1, int(round(im.width * scale))), max(1, int(round(im.height * scale)))
                im_r = im.resize((nw, nh), Image.Resampling.LANCZOS)
                px = c_idx * cell_w + (cell_w - nw) // 2
                # Align all items by their footRow onto one common baseline (cell_h - 46)
                foot_s = int(round(meta[item]["footRow"] * scale))
                py = r_idx * cell_h + (cell_h - 46) - foot_s
                sheet.paste(im_r, (px, py), im_r)
        os.makedirs(os.path.dirname(args.preview_out), exist_ok=True)
        sheet.save(args.preview_out, "PNG")
        print(f"[preview] wrote {args.preview_out}", flush=True)


if __name__ == "__main__":
    main()
