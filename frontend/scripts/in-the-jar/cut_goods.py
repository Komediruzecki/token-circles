"""
Process studio mid-grey seamless photographs of everyday goods into clean alpha-cutout
640 px WebP assets (<= 60 kB each) for In the Jar, plus `goods.json` holding `{ w, h, foot }`.

Every cut-out removes the photograph's own cast shadow, applies a 1.5 px feathered alpha edge
with foreground colour decontamination (zero grey fringe on dark, dusk, patina, or light grounds),
trims tightly, and measures the object's true tabletop contact row (`foot`).

Usage:
  python3 frontend/scripts/in-the-jar/cut_goods.py \
    --sources-json /path/to/sources.json \
    --preview-out /path/to/contact-sheet.png
"""
from __future__ import annotations

import argparse
from collections import deque
import json
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "frontend", "src", "features", "inTheJar", "scale", "goods")

ITEMS = ("bread", "cookies", "milk", "coffee", "groceries", "rent")

# Exact four look card grounds for visual edge-verification contact sheets
LOOK_GROUNDS = (
    ("dark", (15, 28, 64)),      # #0f1c40
    ("dusk", (34, 38, 75)),      # #22264b
    ("patina", (33, 28, 23)),    # #211c17
    ("light", (250, 246, 238)),  # #faf6ee
)


def luma(rgb: np.ndarray) -> np.ndarray:
    return 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]


def fit_backdrop_plane(rgb: np.ndarray) -> np.ndarray:
    """Fit a smooth 2D quadratic studio grey backdrop B(x, y) to the outer border ring via IRLS."""
    h, w, _ = rgb.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xn = (xx / max(1, w - 1)) * 2.0 - 1.0
    yn = (yy / max(1, h - 1)) * 2.0 - 1.0

    border = (
        (yy < h * 0.08)
        | (yy > h * 0.93)
        | (xx < w * 0.07)
        | (xx > w * 0.93)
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
            mad = float(np.median(resid)) + 0.4
            weights = 1.0 / np.maximum(1.0, resid / (2.0 * mad))
        bg[:, :, c] = (full_A @ coef).reshape(h, w)
    return np.clip(bg, 1.0, 254.0)


def grad_mag(arr: np.ndarray) -> np.ndarray:
    """Central-difference gradient magnitude on a 2D float32 image."""
    gx = np.zeros_like(arr)
    gy = np.zeros_like(arr)
    gx[:, 1:-1] = (arr[:, 2:] - arr[:, :-2]) * 0.5
    gy[1:-1, :] = (arr[2:, :] - arr[:-2, :]) * 0.5
    return np.sqrt(gx * gx + gy * gy)


def gaussian_blur_f32(arr: np.ndarray, radius: float) -> np.ndarray:
    """Fast Gaussian blur on float32 2D array via PIL (preserves dynamic range via [0..255])."""
    if radius <= 0.05:
        return arr.copy()
    lo = float(arr.min())
    hi = float(arr.max())
    span = hi - lo
    if span < 1e-6:
        return arr.copy()
    norm = np.clip((arr - lo) / span * 255.0, 0, 255).astype(np.uint8)
    blurred = Image.fromarray(norm, "L").filter(ImageFilter.GaussianBlur(radius=radius))
    return np.asarray(blurred, dtype=np.float32) / 255.0 * span + lo


def dilate_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return mask.copy()
    img = Image.fromarray(mask.astype(np.uint8) * 255, "L")
    img = img.filter(ImageFilter.MaxFilter(size=radius * 2 + 1))
    return np.asarray(img) > 127


def erode_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return mask.copy()
    img = Image.fromarray(mask.astype(np.uint8) * 255, "L")
    img = img.filter(ImageFilter.MinFilter(size=radius * 2 + 1))
    return np.asarray(img) > 127


def smooth_mask(mask: np.ndarray, radius: float = 2.0, level: float = 0.5) -> np.ndarray:
    """Isotropic Gaussian contour smoothing (eliminates square Min/MaxFilter stair-stepping)."""
    if radius <= 0.1:
        return mask.copy()
    blurred = gaussian_blur_f32(mask.astype(np.float32), radius=radius)
    return blurred >= level


def smooth_bottle_neck(mask: np.ndarray, h: int, w: int) -> np.ndarray:
    """
    Smoothly repair clear-glass neck notches on an axisymmetric glass bottle silhouette.
    Traces row-wise outer left/right edges, removes inward notches where clear glass blended
    with the mid-grey seamless backdrop, and applies Gaussian contour smoothing.
    """
    out = mask.copy()
    ys = np.where(out.any(axis=1))[0]
    if len(ys) < 40:
        return out
    y_top, y_bot = int(ys[0]), int(ys[-1])
    y_cap_end = y_top + int((y_bot - y_top) * 0.085)
    y_shoulder_end = y_top + int((y_bot - y_top) * 0.34)

    x_left = np.full(h, np.nan, dtype=np.float64)
    x_right = np.full(h, np.nan, dtype=np.float64)
    for y in range(y_top, y_bot + 1):
        xs = np.where(out[y])[0]
        if len(xs) >= 10:
            x_left[y] = float(xs[0])
            x_right[y] = float(xs[-1])

    # Between neck collar (y_cap_end) and full shoulder (y_shoulder_end):
    # A real milk bottle profile widens monotonically from the narrow neck down to the shoulder
    # (x_left decreases monotonically, x_right increases monotonically). Any row that jumps
    # inward relative to the running outer envelope is a clear-glass notch -> bridge smoothly.
    seg_y = np.arange(y_cap_end, y_shoulder_end + 1)
    lx = x_left[seg_y].copy()
    rx = x_right[seg_y].copy()

    # Find narrowest valid neck anchor near top of glass neck
    neck_band = slice(0, max(6, int(len(seg_y) * 0.25)))
    if np.isfinite(lx[neck_band]).any() and np.isfinite(rx[neck_band]).any():
        # Start from the clean collar row just below the white cap lip
        start_idx = int(np.nanargmax(lx[neck_band]))
        # Enforce smooth monotonic outward expansion from narrow neck down to shoulder
        # First take lower convex envelope for lx (decreasing) and upper for rx (increasing),
        # then blend smoothly with a Gaussian-smoothed 1D curve.
        def repair_side(vals: np.ndarray, sign: float) -> np.ndarray:
            # sign = -1 for left edge (decreasing with y), +1 for right edge (increasing with y)
            n = len(vals)
            valid = np.isfinite(vals)
            if valid.sum() < 4:
                return vals
            # Keep only outer envelope anchor points (lower hull for left, upper hull for right)
            # In coordinates (idx, sign * vals[idx]), outward bumps are higher y-values
            pts: list[tuple[int, float]] = []
            for idx in range(start_idx, n):
                if not valid[idx]:
                    continue
                v = sign * float(vals[idx])
                # Skip obvious inward dips (> 1.5 px inward from previous kept point)
                if pts and v < pts[-1][1] - 1.5:
                    continue
                pts.append((idx, v))
            # Build upper concave hull of (idx, sign * val) so clear-glass notches are cleanly spanned
            # Wait: a milk bottle neck flares OUTWARD (concave upward in radius), so the bottle wall
            # curves smoothly outward; simple isotonic (monotone) + Savitzky/Gaussian smoothing
            # preserves the concave flare while closing inward notches completely!
            out_v = vals.copy()
            if len(pts) >= 2:
                # Linearly interpolate across skipped notched rows first
                px = np.array([p[0] for p in pts], dtype=np.float64)
                py = np.array([sign * p[1] for p in pts], dtype=np.float64)
                out_v[start_idx:] = np.interp(np.arange(start_idx, n), px, py)
            # 1D Gaussian smooth along y (sigma = 5 px) for razor-smooth glass flare
            k_rad = 14
            kx = np.arange(-k_rad, k_rad + 1, dtype=np.float64)
            kern = np.exp(-0.5 * (kx / 4.5) ** 2)
            kern /= kern.sum()
            padded = np.pad(out_v, k_rad, mode="edge")
            smoothed = np.convolve(padded, kern, mode="valid")
            return smoothed

        lx_clean = repair_side(lx, -1.0)
        rx_clean = repair_side(rx, 1.0)

        for idx, y in enumerate(seg_y):
            if idx < start_idx:
                continue
            xl = int(round(lx_clean[idx]))
            xr = int(round(rx_clean[idx]))
            if 0 <= xl < xr < w:
                out[y, :] = False
                out[y, xl : xr + 1] = True

    return keep_largest_component(smooth_mask(out, radius=2.2, level=0.5))


def flood_from_edges(bg_candidate: np.ndarray) -> np.ndarray:
    """4-connected BFS flood fill starting from all 4 image edges across bg_candidate pixels."""
    h, w = bg_candidate.shape
    visited = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        if bg_candidate[0, x] and not visited[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if bg_candidate[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        if cy > 0 and bg_candidate[cy - 1, cx] and not visited[cy - 1, cx]:
            visited[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and bg_candidate[cy + 1, cx] and not visited[cy + 1, cx]:
            visited[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and bg_candidate[cy, cx - 1] and not visited[cy, cx - 1]:
            visited[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and bg_candidate[cy, cx + 1] and not visited[cy, cx + 1]:
            visited[cy, cx + 1] = True
            q.append((cy, cx + 1))
    return visited


def flood_from_seeds(candidate: np.ndarray, seeds: list[tuple[int, int]]) -> np.ndarray:
    """4-connected BFS flood fill starting from explicit (y, x) seed coordinates."""
    h, w = candidate.shape
    visited = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for sy, sx in seeds:
        if 0 <= sy < h and 0 <= sx < w and candidate[sy, sx] and not visited[sy, sx]:
            visited[sy, sx] = True
            q.append((sy, sx))
    while q:
        cy, cx = q.popleft()
        if cy > 0 and candidate[cy - 1, cx] and not visited[cy - 1, cx]:
            visited[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and candidate[cy + 1, cx] and not visited[cy + 1, cx]:
            visited[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and candidate[cy, cx - 1] and not visited[cy, cx - 1]:
            visited[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and candidate[cy, cx + 1] and not visited[cy, cx + 1]:
            visited[cy, cx + 1] = True
            q.append((cy, cx + 1))
    return visited


def keep_largest_component(mask: np.ndarray) -> np.ndarray:
    """Keep the largest 4-connected foreground component (removes isolated dust specks)."""
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int32)
    cur = 0
    best_label = 0
    best_size = 0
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


def decontaminate_edges(
    rgb: np.ndarray, alpha: np.ndarray, core_erode: int = 2
) -> np.ndarray:
    """
    Replace semi-transparent edge pixels' RGB with local pure-foreground colour estimated
    from the solid interior via multi-scale normalized Gaussian convolution. Eliminates
    mid-grey studio background spill on every ground (dark, dusk, patina, light).
    """
    core = erode_mask(alpha > 0.96, core_erode).astype(np.float32)
    if float(core.sum()) < 10.0:
        return rgb.copy()

    def extrap(radius: float) -> tuple[np.ndarray, np.ndarray]:
        w_blur = gaussian_blur_f32(core, radius)
        out = np.zeros_like(rgb)
        for c in range(3):
            num = gaussian_blur_f32(rgb[:, :, c] * core, radius)
            out[:, :, c] = np.where(w_blur > 1e-4, num / np.maximum(w_blur, 1e-4), rgb[:, :, c])
        return out, w_blur

    near_fg, near_w = extrap(4.5)
    far_fg, _ = extrap(12.0)
    fg_est = np.where((near_w > 0.02)[:, :, None], near_fg, far_fg)

    # Blend smoothly from pure foreground estimate at alpha->0 to original RGB in solid interior
    keep = np.clip((alpha - 0.72) / 0.26, 0.0, 1.0)
    keep = keep * keep * (3.0 - 2.0 * keep)
    keep = np.where(core > 0.5, 1.0, keep)
    return rgb * keep[:, :, None] + fg_est * (1.0 - keep[:, :, None])


def segment_good(item: str, rgb: np.ndarray, bg: np.ndarray) -> tuple[np.ndarray, np.ndarray | None]:
    """
    Segment one studio photograph on a neutral mid-grey sweep into a clean binary foreground mask
    plus optional translucency modulation (used for the clear glass neck of `milk`).
    """
    h, w, _ = rgb.shape
    diff = rgb - bg
    l_rgb = luma(rgb)
    l_bg = luma(bg)
    l_diff = l_rgb - l_bg
    chroma = np.max(rgb, axis=-1) - np.min(rgb, axis=-1)
    chroma_diff = np.max(diff, axis=-1) - np.min(diff, axis=-1)
    warmth = rgb[:, :, 0] - rgb[:, :, 2]  # R - B (positive for warm bread/cream/wood/brass)
    grad = grad_mag(l_rgb)
    yy, xx = np.mgrid[0:h, 0:w]

    translucency: np.ndarray | None = None

    if item == "bread":
        # Golden-brown crust & flour dust vs strictly neutral studio grey & neutral cast shadow
        bg_cand = (
            (chroma < 13.0)
            & (chroma_diff < 12.0)
            & (l_diff < 14.0)
            & (grad < 9.0)
        )
        exterior = flood_from_edges(bg_cand)
        subject = keep_largest_component(~exterior)
        # Trim any 1px neutral shadow lip clinging along the lower-left curve
        shadow_lip = (chroma < 10.5) & (l_diff < -4.0) & (yy > h * 0.58)
        subject = subject & (~shadow_lip)
        subject = keep_largest_component(erode_mask(dilate_mask(subject, 1), 1))

    elif item == "cookies":
        # Warm golden cookies & dark chocolate chips vs neutral grey sweep & cast shadow
        bg_cand = (
            (chroma < 13.5)
            & (chroma_diff < 12.5)
            & (l_diff < 14.0)
            & (grad < 10.0)
        )
        exterior = flood_from_edges(bg_cand)
        subject = keep_largest_component(~exterior)
        # Flood out dark neutral contact shadow directly under the bottom cookie rim
        cookie_floor_cand = exterior | ((yy > h * 0.68) & (warmth < 13.0) & (chroma < 16.0))
        cookie_ext = flood_from_edges(cookie_floor_cand)
        subject = subject & (~cookie_ext)
        lower_clean = dilate_mask(erode_mask(subject, 2), 2)
        subject = np.where(yy > h * 0.72, lower_clean, subject)
        subject = keep_largest_component(subject)

    elif item == "coffee":
        # Warm cream ceramic cup & saucer + espresso crema; punch the neutral grey handle hole
        # Saucer & cup are warm (R - B >= 7) or bright white ceramic (l_diff >= 20); floor is neutral
        bg_cand = (
            (warmth < 7.5)
            & (chroma < 10.5)
            & (l_diff < 18.0)
            & (grad < 8.5)
        )
        exterior = flood_from_edges(bg_cand)
        subject = keep_largest_component(~exterior)

        # Cleanly punch ONLY the interior handle loop hole (neutral studio grey inside handle right of cup)
        hole_cand = (
            subject
            & (xx > w * 0.60)
            & (xx < w * 0.78)
            & (yy > h * 0.36)
            & (yy < h * 0.62)
            & (warmth < 7.0)
            & (chroma < 9.5)
            & (np.abs(l_diff) < 22.0)
        )
        if int(hole_cand.sum()) > 80:
            hys, hxs = np.where(hole_cand)
            sy, sx = int(np.median(hys)), int(np.median(hxs))
            hole_region = flood_from_seeds(
                (warmth < 8.5) & (chroma < 11.5) & (l_diff < 12.0) & (l_diff > -28.0),
                [(sy, sx)],
            )
            subject = subject & (~hole_region)

        # Strip neutral floor cast shadow & bounce light under the saucer from the outside ONLY
        # (bright white ceramic specular lip has l_diff > 22 so flooding stops cleanly outside it!)
        lower_floor_cand = (
            exterior
            | (
                (yy > h * 0.69)
                & (warmth < 10.5)
                & (chroma < 13.0)
                & (l_diff < 20.0)
            )
        )
        lower_ext = flood_from_edges(lower_floor_cand)
        subject = subject & (~lower_ext)
        # Isotropic Gaussian smoothing avoids square Min/MaxFilter stair-stepping on ceramic curves
        subject = keep_largest_component(smooth_mask(subject, radius=2.8, level=0.52))

    elif item == "groceries":
        # Kraft paper bag, green lettuce, red tomatoes, orange carrots, feathery green carrot tops
        bg_cand = (
            (chroma < 12.5)
            & (chroma_diff < 12.0)
            & (l_diff < 22.0)
            & (grad < 9.5)
        )
        exterior = flood_from_edges(bg_cand)
        subject = ~exterior
        # Punch small neutral-grey background pockets trapped between carrot fronds & lettuce
        upper_holes = (
            subject
            & (yy < h * 0.42)
            & (chroma < 12.5)
            & (chroma_diff < 11.5)
            & (np.abs(l_diff) < 24.0)
        )
        subject = subject & (~upper_holes)
        # Strip neutral floor shadow & bright floor bounce directly under the kraft paper bag base
        # (kraft paper has warmth >= 15 & chroma >= 18 everywhere along the lower bag!)
        bag_floor_cand = exterior | ((yy > h * 0.76) & ((warmth < 15.0) | (chroma < 18.0)))
        bag_ext = flood_from_edges(bag_floor_cand)
        subject = subject & (~bag_ext)
        lower_clean = dilate_mask(erode_mask(subject, 3), 3)
        subject = np.where(yy > h * 0.72, lower_clean, subject)
        subject = keep_largest_component(subject)

    elif item == "milk":
        # White cap + warm-cream milk + clear glass neck + green-tinted glass foot
        bg_cand = (
            (chroma < 8.0)
            & (chroma_diff < 7.5)
            & (l_diff < 7.5)
            & (grad < 4.5)
        )
        exterior = flood_from_edges(bg_cand)
        subject = keep_largest_component(~exterior)
        # Strip neutral grey cast shadow tucked directly under the green-tinted glass bottle foot
        foot_floor_cand = (
            exterior
            | ((yy > h * 0.83) & (chroma < 8.5) & (l_diff < 4.0) & (grad < 8.5))
        )
        foot_ext = flood_from_edges(foot_floor_cand)
        subject = keep_largest_component(subject & (~foot_ext))
        # Repair clear-glass neck notches and smooth the entire bottle silhouette isotropically
        subject = smooth_bottle_neck(subject, h, w)

        neck_zone = (yy > h * 0.205) & (yy < h * 0.305) & (xx > w * 0.37) & (xx < w * 0.63) & subject
        neck_inner = smooth_mask(erode_mask(subject, 6), radius=2.0, level=0.5) & neck_zone
        bg_sim = np.max(np.abs(rgb - bg), axis=-1)
        clear_glass = np.clip(1.0 - (bg_sim - 6.0) / 26.0, 0.0, 1.0)
        clear_glass = np.where(neck_inner, clear_glass, 0.0)
        clear_glass = gaussian_blur_f32(clear_glass, 3.0)
        translucency = 1.0 - 0.58 * clear_glass

    elif item == "rent":
        # Oak wood fob + brass key + brushed silver steel key + chrome split ring
        bg_cand = (
            (chroma < 10.0)
            & (chroma_diff < 9.5)
            & (warmth < 8.0)
            & (l_diff < 22.0)
            & (grad < 5.8)
        )
        exterior = flood_from_edges(bg_cand)
        subject = keep_largest_component(~exterior)

        # Flood ALL studio floor cast shadows & bounce glare from the outside up to the crisp objects:
        # - Left of silver key (xx < 0.44*w): only warm brass key exists (warmth >= 16, chroma >= 18)
        # - Right of silver key (xx > 0.53*w): only warm oak fob exists (warmth >= 22, chroma >= 24)
        # - Around silver key tip (yy > 0.725*h): floor shadow under oak fob has warm oak bounce
        #   (warmth 4..18) and smooth matte tone (grad < 7.5, l_rgb < 138), whereas the silver key
        #   blade has crisp bright/dark metallic bevels (grad >= 7.5 or bright chrome) and oak wood
        #   has strong warm grain (warmth >= 22)!
        # - Left of silver key shaft (diagonal left of blade): only warm brass key or oak wood
        left_of_silver = xx < w * (0.445 + np.maximum(0.0, yy / h - 0.65) * 0.22)
        floor_cand = (
            exterior
            | ((yy > h * 0.64) & left_of_silver & ((warmth < 18.0) | (chroma < 20.0)))
            | ((yy > h * 0.68) & (xx > w * 0.53) & ((warmth < 22.0) | (chroma < 24.0)))
            | ((yy > h * 0.72) & (warmth < 18.0) & (chroma < 20.0) & (grad < 8.0) & (l_rgb > 95.0) & (l_rgb < 155.0))
            | ((yy > h * 0.772) & (xx > w * 0.505) & (warmth < 18.0) & (chroma < 20.0) & (l_rgb < 135.0))
            | (yy > h * 0.807)
        )
        floor_ext = flood_from_edges(floor_cand)
        subject = subject & (~floor_ext)

        # Clean any thin stray shadow lip under the silver key tip without chewing the solid blade
        lower_smooth = smooth_mask(subject, radius=2.2, level=0.52)
        subject = np.where(yy > h * 0.755, lower_smooth, subject)

        # Punch neutral studio background pockets inside the key ring, upper gap, and the enclosed
        # gap between the brass key and silver key (left_of_silver has only warm brass key pixels)
        flat_bg_interior = (
            subject
            & (yy < h * 0.52)
            & (chroma < 8.5)
            & (chroma_diff < 8.0)
            & (np.abs(l_diff) < 18.0)
            & (grad < 3.5)
        )
        key_gap_pocket = (
            subject
            & (yy >= h * 0.45)
            & (yy < h * 0.78)
            & left_of_silver
            & (chroma < 13.0)
            & (warmth < 11.0)
            & (np.abs(l_diff) < 28.0)
            & (grad < 7.0)
        )
        pockets = smooth_mask(flat_bg_interior | key_gap_pocket, radius=1.8, level=0.52)
        subject = subject & (~pockets)
        # Smooth entire contour isotropically so the vertical oak block & key bevels have zero steps
        subject = keep_largest_component(smooth_mask(subject, radius=2.0, level=0.52))
        # Fill any tiny enclosed pinhole inside the lower solid silver key blade (never refill the key gap!)
        lower_ext = flood_from_edges(~subject)
        subject = np.where((yy > h * 0.65) & (~left_of_silver), ~lower_ext, subject)

    else:
        raise ValueError(f"Unknown good id: {item}")

    return subject, translucency


# Studio backdrop that shows between the silver key and the wooden block: beside the block, and in the
# two corners under it. In pixels of the finished 432x527 picture. It has the key's own grey, so no
# threshold tells them apart: it is cut by its outline.
RENT_GAPS = (
    (
        (253.6, 342.0), (252.4, 350.0), (251.2, 358.0), (250.4, 366.0), (250.4, 380.0), (250.6, 396.0),
        (250.8, 414.0), (264.0, 414.0), (264.0, 337.5), (261.5, 340.2), (259.5, 341.8), (257.0, 342.6),
    ),
    (
        (160.0, 477.7), (166.0, 477.2), (170.0, 476.9), (174.0, 476.2), (178.6, 476.2), (178.4, 477.5),
        (171.5, 484.4), (171.9, 485.6), (172.7, 486.6), (172.9, 490.0), (160.0, 490.0),
    ),
    (
        (229.1, 467.1), (231.5, 467.0), (234.0, 466.6), (240.0, 466.6), (240.0, 474.0), (228.9, 474.0),
        (228.7, 471.5), (228.9, 470.0),
    ),
)  # fmt: skip


def clean_rent(img: Image.Image) -> Image.Image:
    """Cut RENT_GAPS out, and take the backdrop's light dashes off the block's left edge."""
    if img.size != (432, 527):
        raise RuntimeError(f"rent is {img.size}, RENT_GAPS are drawn for 432x527")
    px = np.asarray(img).astype(np.float32).copy()
    h, w = px.shape[:2]
    weights = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    ss = 8
    outline = Image.new("L", (w * ss, h * ss), 0)
    for gap in RENT_GAPS:
        ImageDraw.Draw(outline).polygon([(x * ss, y * ss) for x, y in gap], fill=255)
    outline = outline.filter(ImageFilter.GaussianBlur(ss * 0.55)).resize((w, h), Image.Resampling.BOX)
    px[..., 3] *= 1.0 - np.asarray(outline, dtype=np.float32) / 255.0
    for y in range(h):
        solid = np.where(px[y, :, 3] > 8)[0]
        if len(solid) == 0 or solid[0] >= 22:
            continue
        x0 = int(solid[0])
        inner = px[y, x0 + 6 : x0 + 10, :3].mean(axis=0)
        rim = px[y, x0 : x0 + 6, :3]
        rim[rim @ weights > inner @ weights + 14.0] = inner
    return Image.fromarray(np.clip(np.round(px), 0, 255).astype(np.uint8), "RGBA")


def process_good(item: str, src_path: str, max_dim: int = 640) -> dict:
    raw = np.asarray(Image.open(src_path).convert("RGB"), dtype=np.float32)
    h, w, _ = raw.shape
    bg = fit_backdrop_plane(raw)
    subject, translucency = segment_good(item, raw, bg)

    # Keys source photo is lit from the left; mirror horizontally so all 6 goods match the right-side lamp
    if item == "rent":
        raw = raw[:, ::-1, :].copy()
        subject = subject[:, ::-1].copy()
        if translucency is not None:
            translucency = translucency[:, ::-1].copy()

    ys, xs = np.where(subject)
    if len(ys) == 0:
        raise RuntimeError(f"Empty segmentation mask for {item}")

    sub_top, sub_bot = int(ys.min()), int(ys.max())
    sub_left, sub_right = int(xs.min()), int(xs.max())
    sub_w = sub_right - sub_left + 1
    sub_h = sub_bot - sub_top + 1

    # Tight crop with 6 px safety margin for 1.5 px feathered alpha edge
    pad = 8
    c_left = max(0, sub_left - pad)
    c_right = min(w, sub_right + pad + 1)
    c_top = max(0, sub_top - pad)
    c_bot = min(h, sub_bot + pad + 1)

    crop_rgb = raw[c_top:c_bot, c_left:c_right, :]
    crop_mask = subject[c_top:c_bot, c_left:c_right]
    crop_trans = translucency[c_top:c_bot, c_left:c_right] if translucency is not None else None

    ch, cw = crop_mask.shape
    scale = min(max_dim / cw, max_dim / ch, 1.0)
    out_w = max(32, int(round(cw * scale)))
    out_h = max(32, int(round(ch * scale)))

    # Smooth the mask outline isotropically and inset slightly before feathering
    # (eliminates square 3x3 MinFilter stair-stepping on curves and straight edges)
    smooth_outline = gaussian_blur_f32(crop_mask.astype(np.float32), radius=max(1.4, 1.0 / max(scale, 0.25)))
    inset = smooth_outline >= 0.58
    feather_native = max(0.9, 1.5 / max(scale, 0.2))
    alpha_blur = gaussian_blur_f32(inset.astype(np.float32), radius=feather_native * 0.65)
    alpha = np.clip((alpha_blur - 0.08) / 0.84, 0.0, 1.0)
    # Lock solid interior to exact 1.0 so inner detail is never softened
    solid_core = gaussian_blur_f32(inset.astype(np.float32), radius=max(1.8, feather_native)) >= 0.96
    alpha = np.where(solid_core, 1.0, alpha)

    # Decontaminate edge colours BEFORE applying optional clear-glass translucency
    decontam_rgb = decontaminate_edges(crop_rgb, alpha, core_erode=2)

    if crop_trans is not None:
        alpha = alpha * crop_trans
        # Brighten clear-glass translucent pixels slightly toward neutral white reflection
        # so clear glass gleams gently on dark grounds instead of adding grey mud
        glass_lift = (1.0 - crop_trans) * 0.45
        decontam_rgb = np.clip(decontam_rgb * (1.0 - glass_lift[:, :, None]) + 245.0 * glass_lift[:, :, None], 0.0, 255.0)

    # Zero RGB where alpha == 0 for cleaner WebP compression
    zero_bg = alpha < 0.004
    decontam_rgb = np.where(zero_bg[:, :, None], 0.0, decontam_rgb)
    alpha = np.where(zero_bg, 0.0, alpha)

    rgba = np.concatenate(
        [
            np.clip(np.round(decontam_rgb), 0, 255).astype(np.uint8),
            np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)[:, :, None],
        ],
        axis=-1,
    )
    pil_img = Image.fromarray(rgba, "RGBA").resize((out_w, out_h), Image.Resampling.LANCZOS)
    if item == "rent":
        pil_img = clean_rent(pil_img)

    # Measure true tabletop contact row (`foot`): bottom-most row holding >= 12% of object width
    # (for round boules, saucers, bottles and cookies this lands cleanly on the contact line rather
    # than a single lowest curved lip pixel; for keys, the lowest tips touch the table so 2%).
    min_frac = 0.02 if item == "rent" else 0.14
    min_row_px = max(6, int(sub_w * min_frac))
    foot_full = sub_bot
    for r in range(sub_bot, sub_top, -1):
        if int(subject[r, sub_left : sub_right + 1].sum()) >= min_row_px:
            foot_full = r
            break
    foot_out = min(out_h, max(1, int(round((foot_full - c_top) * scale))))

    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{item}.webp")

    # Compress to <= 60 kB while preserving crisp alpha edges
    quality = 90
    while quality >= 68:
        pil_img.save(out_path, "WEBP", quality=quality, alpha_quality=96, method=6)
        if os.path.getsize(out_path) <= 60 * 1024:
            break
        quality -= 4

    size_kb = os.path.getsize(out_path) / 1024.0
    print(
        f"[good] {item}.webp -> {out_w}x{out_h} foot={foot_out} ({size_kb:.1f} kB, q={quality})",
        flush=True,
    )
    return {"w": out_w, "h": out_h, "foot": foot_out}


def render_contact_sheet(meta: dict[str, dict], out_path: str) -> None:
    """Render all 6 cut-outs over all 4 exact look grounds with a tabletop foot line for inspection."""
    cell_w, cell_h = 380, 340
    sheet = Image.new("RGB", (cell_w * len(ITEMS), cell_h * len(LOOK_GROUNDS)), (15, 28, 64))
    draw = ImageDraw.Draw(sheet)

    for r_idx, (look_id, g_rgb) in enumerate(LOOK_GROUNDS):
        y0 = r_idx * cell_h
        draw.rectangle([0, y0, cell_w * len(ITEMS), y0 + cell_h], fill=g_rgb)
        # Subtle tabletop guide line to verify every good sits cleanly on its `foot`
        foot_line_y = y0 + cell_h - 46
        line_col = (180, 170, 155) if look_id == "light" else (80, 95, 130)
        draw.line([(0, foot_line_y), (cell_w * len(ITEMS), foot_line_y)], fill=line_col, width=1)

        for c_idx, item in enumerate(ITEMS):
            im = Image.open(os.path.join(OUT_DIR, f"{item}.webp")).convert("RGBA")
            scale = min((cell_w - 40) / im.width, (cell_h - 84) / im.height)
            nw = max(1, int(round(im.width * scale)))
            nh = max(1, int(round(im.height * scale)))
            im_r = im.resize((nw, nh), Image.Resampling.LANCZOS)
            px = c_idx * cell_w + (cell_w - nw) // 2
            foot_s = int(round(meta[item]["foot"] * scale))
            py = foot_line_y - foot_s
            sheet.paste(im_r, (px, py), im_r)
            txt_col = (35, 26, 19) if look_id == "light" else (237, 243, 255)
            draw.text((c_idx * cell_w + 12, y0 + 10), f"{item} / {look_id}", fill=txt_col)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    sheet.save(out_path, "PNG")
    print(f"[preview] wrote {out_path}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sources-json", required=True, help="JSON map of goodId -> source photo path")
    parser.add_argument("--preview-out", default=None, help="Optional 4-ground verification contact sheet PNG")
    parser.add_argument("--only", default=None, help="Comma-separated subset of goods to re-cut")
    parser.add_argument("--max-dim", type=int, default=640)
    args = parser.parse_args()

    with open(args.sources_json, "r", encoding="utf-8") as f:
        sources: dict[str, str] = json.load(f)

    json_path = os.path.join(OUT_DIR, "goods.json")
    meta: dict[str, dict] = {}
    if args.only and os.path.exists(json_path):
        with open(json_path, "r", encoding="utf-8") as f:
            meta = json.load(f)

    selected = [x.strip() for x in args.only.split(",")] if args.only else list(ITEMS)
    for item in selected:
        if item not in sources:
            raise KeyError(f"Missing source path for good '{item}' in {args.sources_json}")
        meta[item] = process_good(item, sources[item], max_dim=args.max_dim)

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
        f.write("\n")
    print(f"[goods.json] wrote {json_path}", flush=True)

    if args.preview_out:
        render_contact_sheet(meta, args.preview_out)


if __name__ == "__main__":
    main()
