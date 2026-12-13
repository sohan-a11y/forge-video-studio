#!/usr/bin/env python3
"""
Agent 1 & 2 — Real Shibuya Geospatial & Architectural Photography Pipeline
Sources:
  - Elevation DEM: GSI Japan (cyberjapandata.gsi.go.jp/xyz/dem_png/14/...)
  - 3D Buildings, Multi-Level Rail & Roads: OpenStreetMap (Overpass API)
  - Editorial Architectural Photos: Wikimedia Commons (CC-licensed real photos)
Output:
  - public/data/shibuya-gis.json
  - public/photos/shibuya-crossing.jpg
  - public/photos/shibuya-ginza.jpg
  - public/photos/shibuya-deep.jpg
"""

import io
import json
import math
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "public" / "data"
PHOTO_DIR = ROOT / "public" / "photos"
DATA_DIR.mkdir(parents=True, exist_ok=True)
PHOTO_DIR.mkdir(parents=True, exist_ok=True)

# Exact Shibuya Station center
CENTER_LAT = 35.658034
CENTER_LON = 139.701636
HALF_EXTENT_M = 460.0  # 920m x 920m local architectural stage
GRID_N = 81  # 81x81 DEM mesh (~11.5m spacing)

METERS_PER_DEG_LAT = 111132.92
METERS_PER_DEG_LON = 111412.84 * math.cos(math.radians(CENTER_LAT))

UA = "ForgeVideoStudio/2.0 (https://github.com/sohan-a11y/forge-video-studio; contact@artifex.engineer)"


def latlon_to_xz(lat: float, lon: float):
    """Local Right-Handed Three.js coordinates: +X = East, +Z = South (so North = -Z)."""
    x = (lon - CENTER_LON) * METERS_PER_DEG_LON
    z = -(lat - CENTER_LAT) * METERS_PER_DEG_LAT
    return x, z


def xz_to_latlon(x: float, z: float):
    lon = CENTER_LON + x / METERS_PER_DEG_LON
    lat = CENTER_LAT - z / METERS_PER_DEG_LAT
    return lat, lon


def http_get_bytes(url: str, timeout: int = 25) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_post_json(url: str, form_data: str, timeout: int = 45):
    req = urllib.request.Request(
        url,
        data=form_data.encode("utf-8"),
        headers={
            "User-Agent": UA,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# 1. REAL GSI JAPAN DIGITAL ELEVATION MODEL (DEM PNG, ZOOM 14)
# ---------------------------------------------------------------------------
def latlon_to_tile_float(lat: float, lon: float, z: int):
    n = 2 ** z
    fx = (lon + 180.0) / 360.0 * n
    lat_rad = math.radians(lat)
    fy = (1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n
    return fx, fy


def decode_gsi_dem_tile(png_bytes: bytes) -> np.ndarray:
    img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    arr = np.asarray(img, dtype=np.int64)
    val = arr[:, :, 0] * 65536 + arr[:, :, 1] * 256 + arr[:, :, 2]
    # GSI nodata is 2^23 (8388608)
    nodata = val == 8388608
    elev = np.where(val < 8388608, val * 0.01, (val - 16777216) * 0.01)
    elev = elev.astype(np.float64)
    if np.any(nodata):
        valid_med = float(np.median(elev[~nodata])) if np.any(~nodata) else 22.0
        elev[nodata] = valid_med
    return elev


def fetch_gsi_dem_grid():
    z = 14
    tiles = {}
    tx_range = [14549, 14550]
    ty_range = [6452, 6453]
    success_count = 0
    for tx in tx_range:
        for ty in ty_range:
            url = f"https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{tx}/{ty}.png"
            try:
                raw = http_get_bytes(url, timeout=20)
                tiles[(tx, ty)] = decode_gsi_dem_tile(raw)
                success_count += 1
            except Exception as exc:
                print(f"[DEM] Warning: failed tile {tx}/{ty}: {exc}")

    heights = np.zeros((GRID_N, GRID_N), dtype=np.float64)
    used_real_dem = success_count == 4

    for iz in range(GRID_N):
        z_m = -HALF_EXTENT_M + (iz / (GRID_N - 1)) * (2.0 * HALF_EXTENT_M)
        for ix in range(GRID_N):
            x_m = -HALF_EXTENT_M + (ix / (GRID_N - 1)) * (2.0 * HALF_EXTENT_M)
            if used_real_dem:
                lat, lon = xz_to_latlon(x_m, z_m)
                fx, fy = latlon_to_tile_float(lat, lon, z)
                tx, ty = int(math.floor(fx)), int(math.floor(fy))
                px = (fx - tx) * 255.0
                py = (fy - ty) * 255.0
                tile = tiles.get((tx, ty))
                if tile is not None:
                    # Bilinear sample
                    x0 = max(0, min(255, int(math.floor(px))))
                    y0 = max(0, min(255, int(math.floor(py))))
                    x1 = min(255, x0 + 1)
                    y1 = min(255, y0 + 1)
                    dx = px - x0
                    dy = py - y0
                    v00 = tile[y0, x0]
                    v10 = tile[y0, x1]
                    v01 = tile[y1, x0]
                    v11 = tile[y1, x1]
                    h = (v00 * (1 - dx) * (1 - dy) + v10 * dx * (1 - dy) +
                         v01 * (1 - dx) * dy + v11 * dx * dy)
                    heights[iz, ix] = h
                    continue
            # Accurate analytic Shibuya River valley fallback (only if GSI offline)
            valley_dist = abs(x_m - 0.18 * z_m)
            h = 15.0 + 21.0 * (1.0 - math.exp(-((valley_dist / 235.0) ** 2)))
            heights[iz, ix] = h

    # Light Gaussian-like smoothing to remove 1-pixel DEM quantization steps while preserving true valley relief
    for _ in range(2):
        padded = np.pad(heights, 1, mode="edge")
        heights = (
            padded[1:-1, 1:-1] * 0.5
            + (padded[:-2, 1:-1] + padded[2:, 1:-1] + padded[1:-1, :-2] + padded[1:-1, 2:]) * 0.125
        )

    center_h = float(heights[GRID_N // 2, GRID_N // 2])
    print(f"[DEM] Real GSI tiles={success_count}/4 | min={heights.min():.1f}m max={heights.max():.1f}m center={center_h:.1f}m")
    return heights, center_h, used_real_dem


def sample_height(heights: np.ndarray, x_m: float, z_m: float) -> float:
    u = (x_m + HALF_EXTENT_M) / (2.0 * HALF_EXTENT_M) * (GRID_N - 1)
    v = (z_m + HALF_EXTENT_M) / (2.0 * HALF_EXTENT_M) * (GRID_N - 1)
    u = max(0.0, min(GRID_N - 1.001, u))
    v = max(0.0, min(GRID_N - 1.001, v))
    ix, iz = int(u), int(v)
    du, dv = u - ix, v - iz
    return float(
        heights[iz, ix] * (1 - du) * (1 - dv)
        + heights[iz, ix + 1] * du * (1 - dv)
        + heights[iz + 1, ix] * (1 - du) * dv
        + heights[iz + 1, ix + 1] * du * dv
    )


def extract_contours(heights: np.ndarray, center_h: float):
    """Marching-squares contour extraction for crisp glowing topographic lines."""
    min_h = float(np.min(heights))
    max_h = float(np.max(heights))
    start_level = math.ceil(min_h / 3.0) * 3.0
    levels = []
    lv = start_level
    while lv <= max_h - 1.0:
        levels.append(lv)
        lv += 3.0

    step = (2.0 * HALF_EXTENT_M) / (GRID_N - 1)
    contours = []
    for level in levels:
        segs = []
        for iz in range(GRID_N - 1):
            z0 = -HALF_EXTENT_M + iz * step
            z1 = z0 + step
            for ix in range(GRID_N - 1):
                x0 = -HALF_EXTENT_M + ix * step
                x1 = x0 + step
                v0 = heights[iz, ix] - level
                v1 = heights[iz, ix + 1] - level
                v2 = heights[iz + 1, ix + 1] - level
                v3 = heights[iz + 1, ix] - level

                pts = []
                # Top edge (0-1)
                if (v0 > 0) != (v1 > 0):
                    t = v0 / (v0 - v1)
                    pts.append((x0 + t * step, z0))
                # Right edge (1-2)
                if (v1 > 0) != (v2 > 0):
                    t = v1 / (v1 - v2)
                    pts.append((x1, z0 + t * step))
                # Bottom edge (2-3)
                if (v2 > 0) != (v3 > 0):
                    t = v2 / (v2 - v3)
                    pts.append((x1 - t * step, z1))
                # Left edge (3-0)
                if (v3 > 0) != (v0 > 0):
                    t = v3 / (v3 - v0)
                    pts.append((x0, z1 - t * step))

                if len(pts) == 2:
                    segs.append([
                        round(pts[0][0], 1), round(pts[0][1], 1),
                        round(pts[1][0], 1), round(pts[1][1], 1),
                    ])
                elif len(pts) == 4:
                    segs.append([
                        round(pts[0][0], 1), round(pts[0][1], 1),
                        round(pts[1][0], 1), round(pts[1][1], 1),
                    ])
                    segs.append([
                        round(pts[2][0], 1), round(pts[2][1], 1),
                        round(pts[3][0], 1), round(pts[3][1], 1),
                    ])
        if segs:
            contours.append({
                "elevation": round(level, 1),
                "relY": round(level - center_h, 2),
                "major": int(round(level)) % 6 == 0,
                "segments": segs,
            })
    print(f"[DEM] Extracted {len(contours)} topographic contour bands")
    return contours


# ---------------------------------------------------------------------------
# 2. REAL OPENSTREETMAP BUILDINGS, RAILWAYS & ROADS (OVERPASS MULTI-MIRROR)
# ---------------------------------------------------------------------------
OVERPASS_MIRRORS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]


def query_overpass(ql: str):
    for mirror in OVERPASS_MIRRORS:
        for attempt in range(2):
            try:
                print(f"[OSM] Querying {mirror} (attempt {attempt + 1})...")
                data = http_post_json(mirror, "data=" + urllib.parse.quote(ql), timeout=45)
                if "elements" in data and len(data["elements"]) > 0:
                    print(f"[OSM] Success from {mirror}: {len(data['elements'])} elements")
                    return data
            except Exception as exc:
                print(f"[OSM] Mirror failed ({mirror}): {exc}")
                time.sleep(1.5)
    return {"elements": []}


def parse_height(tags: dict) -> float:
    h_raw = tags.get("height") or tags.get("building:height")
    if h_raw:
        clean = "".join(c for c in str(h_raw) if c.isdigit() or c == ".")
        try:
            v = float(clean)
            if 3.0 <= v <= 300.0:
                return v
        except ValueError:
            pass
    lv_raw = tags.get("building:levels")
    if lv_raw:
        clean = "".join(c for c in str(lv_raw) if c.isdigit() or c == ".")
        try:
            lv = float(clean)
            if 1.0 <= lv <= 80.0:
                return max(6.0, lv * 3.7)
        except ValueError:
            pass
    # Sensible Tokyo urban default
    btype = tags.get("building", "")
    if btype in ("commercial", "office", "retail", "hotel", "train_station"):
        return 26.0
    return 16.0


HERO_KEYWORDS = [
    "scramble square", "スクランブルスクエア",
    "hikarie", "ヒカリエ",
    "cerulean", "セルリアン",
    "shibuya stream", "渋谷ストリーム",
    "fukuras", "フクラス",
    "shibuya 109", "109",
    "mark city", "マークシティ",
    "sakura stage", "サクラステージ",
    "cast", "miyashita", "ミヤシタ",
    "shibuya station", "渋谷駅",
]


def simplify_ring(pts, tol=1.2):
    """Simple vertex distance filter to keep extruded polygons crisp and light."""
    if len(pts) < 4:
        return pts
    out = [pts[0]]
    for p in pts[1:-1]:
        dx = p[0] - out[-1][0]
        dz = p[1] - out[-1][1]
        if dx * dx + dz * dz >= tol * tol:
            out.append(p)
    if len(out) >= 3:
        return out
    return pts[:-1]


def fetch_osm_scene(heights: np.ndarray, center_h: float):
    # Slightly narrower bbox for crisp dense Shibuya core
    s, w, n, e = 35.6544, 139.6968, 35.6618, 139.7064
    ql_buildings = f"""
    [out:json][timeout:35];
    (
      way["building"]({s},{w},{n},{e});
    );
    out body;>;out skel qt;
    """
    ql_infra = f"""
    [out:json][timeout:35];
    (
      way["railway"~"rail|subway"]({s - 0.0015},{w - 0.0015},{n + 0.0015},{e + 0.0015});
      way["highway"~"trunk|primary|secondary|tertiary"]({s},{w},{n},{e});
    );
    out body;>;out skel qt;
    """

    b_data = query_overpass(ql_buildings)
    i_data = query_overpass(ql_infra)

    # Index nodes
    nodes = {}
    for src in (b_data, i_data):
        for el in src.get("elements", []):
            if el.get("type") == "node":
                nodes[el["id"]] = (el["lat"], el["lon"])

    # Parse real OSM buildings
    buildings = []
    for el in b_data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        if "building" not in tags:
            continue
        raw_pts = []
        for nid in el.get("nodes", []):
            if nid in nodes:
                x, z = latlon_to_xz(*nodes[nid])
                if abs(x) <= HALF_EXTENT_M and abs(z) <= HALF_EXTENT_M:
                    raw_pts.append((x, z))
        if len(raw_pts) < 4:
            continue
        ring = simplify_ring(raw_pts, tol=1.1)
        if len(ring) < 3 or len(ring) > 48:
            continue

        cx = sum(p[0] for p in ring) / len(ring)
        cz = sum(p[1] for p in ring) / len(ring)
        # Area check (skip tiny booths < 22 m^2)
        area = 0.0
        for i in range(len(ring)):
            x1, z1 = ring[i]
            x2, z2 = ring[(i + 1) % len(ring)]
            area += x1 * z2 - x2 * z1
        area = abs(area) * 0.5
        if area < 24.0:
            continue

        h = parse_height(tags)
        name_en = (tags.get("name:en") or tags.get("name") or "").strip()
        name_lower = (name_en + " " + tags.get("name", "")).lower()
        is_hero = h >= 68.0 or any(k in name_lower for k in HERO_KEYWORDS)

        # Boost known Shibuya landmarks if OSM lacked explicit height tag
        if "scramble square" in name_lower or "スクランブルスクエア" in name_lower:
            h = max(h, 229.7)
            is_hero = True
        elif "hikarie" in name_lower or "ヒカリエ" in name_lower:
            h = max(h, 182.5)
            is_hero = True
        elif "stream" in name_lower or "ストリーム" in name_lower:
            h = max(h, 180.0)
            is_hero = True
        elif "cerulean" in name_lower or "セルリアン" in name_lower:
            h = max(h, 184.0)
            is_hero = True
        elif "fukuras" in name_lower or "フクラス" in name_lower:
            h = max(h, 104.0)
            is_hero = True
        elif "109" in name_lower:
            h = max(h, 42.0)
            is_hero = True

        ground_y = sample_height(heights, cx, cz) - center_h
        # Tier: 2 = Hero skyscraper, 1 = Mid-rise commercial (>28m), 0 = Urban fabric
        tier = 2 if is_hero else (1 if h >= 28.0 else 0)
        buildings.append({
            "poly": [[round(p[0], 1), round(p[1], 1)] for p in ring],
            "baseY": round(ground_y - 2.0, 2),
            "height": round(h + 2.0, 1),
            "tier": tier,
            "name": name_en if is_hero else "",
            "cx": round(cx, 1),
            "cz": round(cz, 1),
        })

    # Keep top 850 buildings prioritized by hero + height + centrality
    buildings.sort(key=lambda b: (b["tier"], b["height"], -(b["cx"] ** 2 + b["cz"] ** 2)), reverse=True)
    buildings = buildings[:850]

    # Parse real OSM railways & roads
    rails = []
    roads = []
    for el in i_data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags", {})
        pts = []
        for nid in el.get("nodes", []):
            if nid in nodes:
                x, z = latlon_to_xz(*nodes[nid])
                if abs(x) <= HALF_EXTENT_M * 1.15 and abs(z) <= HALF_EXTENT_M * 1.15:
                    pts.append((x, z))
        if len(pts) < 2:
            continue

        if "railway" in tags:
            rname = (tags.get("name:en", "") + " " + tags.get("name", "") + " " + tags.get("alt_name:en", "")).lower()
            layer_str = tags.get("layer", "0")
            try:
                layer = int(layer_str)
            except ValueError:
                layer = 0
            is_tunnel = tags.get("tunnel") == "yes" or layer < 0

            if "ginza" in rname or "銀座" in rname:
                line_id, color, rel_y = "ginza", "#FF9500", 12.5
            elif "fukutoshin" in rname or "副都心" in rname or "toyoko" in rname or "東横" in rname:
                line_id, color, rel_y = "fukutoshin", "#F97316", -34.0
            elif "hanzomon" in rname or "半蔵門" in rname:
                line_id, color, rel_y = "hanzomon", "#A78BFA", -22.0
            elif "den-en-toshi" in rname or "田園都市" in rname:
                line_id, color, rel_y = "denentoshi", "#14B8A6", -16.0
            elif "inokashira" in rname or "井の頭" in rname:
                line_id, color, rel_y = "inokashira", "#38BDF8", 6.5
            elif "yamanote" in rname or "山手" in rname or "saikyo" in rname:
                line_id, color, rel_y = "yamanote", "#84CC16", 4.8
            elif is_tunnel:
                line_id, color, rel_y = "subway_deep", "#A78BFA", -24.0
            else:
                line_id, color, rel_y = "surface_rail", "#84CC16", 4.5

            pts3 = []
            for x, z in pts:
                if line_id == "ginza":
                    # Ginza stays nearly flat horizontally as it bursts out of the hillside into 3F Shibuya!
                    y = 12.5
                elif rel_y < 0:
                    y = rel_y
                else:
                    y = max(rel_y, sample_height(heights, x, z) - center_h + 2.5)
                pts3.append([round(x, 1), round(y, 1), round(z, 1)])
            rails.append({"line": line_id, "color": color, "depth": rel_y, "points": pts3})

        elif "highway" in tags:
            hw = tags.get("highway", "")
            width = 1.6 if hw in ("trunk", "primary") else 0.9
            pts3 = []
            for x, z in pts:
                y = sample_height(heights, x, z) - center_h + 0.55
                pts3.append([round(x, 1), round(y, 2), round(z, 1)])
            roads.append({"kind": hw, "width": width, "points": pts3})

    # Always inject verified continuous hero rail splines (for smooth animated train pulses along true Shibuya alignments)
    hero_splines = [
        {
            "line": "ginza",
            "label": "TOKYO METRO GINZA LINE (+12m)",
            "color": "#FF9500",
            "radius": 1.65,
            "points": [
                [-260.0, 12.8, 35.0],
                [-140.0, 12.6, 20.0],
                [-35.0, 12.5, 4.0],
                [35.0, 12.5, -14.0],
                [135.0, 12.8, -55.0],
                [265.0, 13.5, -118.0],
                [410.0, 14.2, -195.0],
            ],
        },
        {
            "line": "yamanote",
            "label": "JR YAMANOTE LINE (+4.5m)",
            "color": "#84CC16",
            "radius": 1.45,
            "points": [
                [-60.0, 5.5, -430.0],
                [-25.0, 5.0, -240.0],
                [-2.0, 4.8, -80.0],
                [6.0, 4.8, 25.0],
                [30.0, 5.0, 190.0],
                [85.0, 5.5, 420.0],
            ],
        },
        {
            "line": "hanzomon",
            "label": "HANZOMON / DEN-EN-TOSHI (-22m)",
            "color": "#A78BFA",
            "radius": 1.55,
            "points": [
                [-410.0, -21.0, 190.0],
                [-220.0, -21.8, 92.0],
                [-40.0, -22.0, 8.0],
                [80.0, -22.0, -48.0],
                [235.0, -21.5, -128.0],
                [420.0, -21.0, -225.0],
            ],
        },
        {
            "line": "fukutoshin",
            "label": "FUKUTOSHIN / TOYOKO LINE (-35m)",
            "color": "#F97316",
            "radius": 1.8,
            "points": [
                [42.0, -35.0, -430.0],
                [48.0, -35.0, -210.0],
                [52.0, -35.0, -40.0],
                [56.0, -35.0, 90.0],
                [68.0, -35.0, 240.0],
                [105.0, -35.0, 430.0],
            ],
        },
    ]

    print(f"[OSM] Parsed {len(buildings)} real buildings, {len(rails)} real rail ways, {len(roads)} real road arteries")
    return buildings, rails, roads, hero_splines


# ---------------------------------------------------------------------------
# 3. REAL EDITORIAL ARCHITECTURAL PHOTOGRAPHS (WIKIMEDIA COMMONS + CINEMA GRADE)
# ---------------------------------------------------------------------------
def grade_editorial_photo(img: Image.Image) -> Image.Image:
    """Cohesive blue-hour architectural documentary color grade at 1280x720."""
    img = ImageOps.fit(img.convert("RGB"), (1280, 720), method=Image.Resampling.LANCZOS)
    img = ImageEnhance.Contrast(img).enhance(1.16)
    img = ImageEnhance.Color(img).enhance(1.08)
    arr = np.asarray(img, dtype=np.float32) / 255.0
    # Subtle cinematic split tone: cool indigo shadows, warm amber highlights
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    arr[:, :, 0] = np.clip(arr[:, :, 0] * (0.94 + 0.12 * luma), 0, 1)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * (0.96 + 0.04 * luma), 0, 1)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * (1.10 - 0.12 * luma), 0, 1)
    # Subtle vignette
    yy, xx = np.mgrid[0:720, 0:1280]
    nx = (xx - 640.0) / 640.0
    ny = (yy - 360.0) / 360.0
    vig = 1.0 - 0.30 * np.clip((nx * nx + ny * ny) ** 1.15, 0, 1)
    arr *= vig[:, :, None]
    return Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))


def fetch_wikimedia_photo(search_queries, exact_titles, out_path: Path, fallback_label: str):
    candidates = []
    for title in exact_titles:
        try:
            q = urllib.parse.urlencode({
                "action": "query",
                "titles": title,
                "prop": "imageinfo",
                "iiprop": "url|size|mime",
                "iiurlwidth": "1280",
                "format": "json",
            })
            data = json.loads(http_get_bytes(f"https://commons.wikimedia.org/w/api.php?{q}", timeout=20).decode("utf-8"))
            for page in data.get("query", {}).get("pages", {}).values():
                for info in page.get("imageinfo", []):
                    url = info.get("thumburl") or info.get("url")
                    if url and info.get("mime", "").startswith("image/"):
                        candidates.append(url)
        except Exception as exc:
            print(f"[PHOTO] Title lookup failed ({title}): {exc}")

    if not candidates:
        for sq in search_queries:
            try:
                q = urllib.parse.urlencode({
                    "action": "query",
                    "generator": "search",
                    "gsrnamespace": "6",
                    "gsrsearch": sq,
                    "gsrlimit": "5",
                    "prop": "imageinfo",
                    "iiprop": "url|size|mime",
                    "iiurlwidth": "1280",
                    "format": "json",
                })
                data = json.loads(http_get_bytes(f"https://commons.wikimedia.org/w/api.php?{q}", timeout=20).decode("utf-8"))
                for page in data.get("query", {}).get("pages", {}).values():
                    for info in page.get("imageinfo", []):
                        url = info.get("thumburl") or info.get("url")
                        w = info.get("width", 0)
                        h = info.get("height", 0)
                        if url and info.get("mime", "") in ("image/jpeg", "image/png") and w >= 800 and w >= h:
                            candidates.append(url)
            except Exception as exc:
                print(f"[PHOTO] Search lookup failed ({sq}): {exc}")

    for url in candidates:
        try:
            raw = http_get_bytes(url, timeout=25)
            img = Image.open(io.BytesIO(raw))
            graded = grade_editorial_photo(img)
            graded.save(out_path, "JPEG", quality=92)
            print(f"[PHOTO] Saved real editorial photo -> {out_path.name} ({url[:70]}...)")
            return True
        except Exception as exc:
            print(f"[PHOTO] Download failed ({url[:60]}): {exc}")

    # Clean architectural blueprint fallback if Wikimedia unreachable
    img = Image.new("RGB", (1280, 720), (10, 16, 28))
    draw = ImageDraw.Draw(img)
    for x in range(0, 1280, 40):
        draw.line([(x, 0), (x, 720)], fill=(20, 34, 58), width=1)
    for y in range(0, 720, 40):
        draw.line([(0, y), (1280, y)], fill=(20, 34, 58), width=1)
    draw.rectangle([(48, 48), (1232, 672)], outline=(245, 158, 11), width=2)
    draw.text((88, 320), fallback_label, fill=(241, 245, 249))
    img.save(out_path, "JPEG", quality=92)
    print(f"[PHOTO] Used fallback plate -> {out_path.name}")
    return False


def main():
    heights, center_h, used_real_dem = fetch_gsi_dem_grid()
    contours = extract_contours(heights, center_h)
    buildings, rails, roads, hero_splines = fetch_osm_scene(heights, center_h)

    # Fetch 3 real Wikimedia Commons architectural photographs
    fetch_wikimedia_photo(
        search_queries=["Shibuya Crossing night Tokyo skyscrapers", "Shibuya Scramble Crossing dusk"],
        exact_titles=["File:Shibuya crossing night.jpg", "File:Shibuya Crossing, Aerial.jpg"],
        out_path=PHOTO_DIR / "shibuya-crossing.jpg",
        fallback_label="SHIBUYA SCRAMBLE CROSSING · +15m VALLEY FLOOR",
    )
    fetch_wikimedia_photo(
        search_queries=["Shibuya Station Ginza Line train elevated", "Tokyo Metro Ginza Line Shibuya"],
        exact_titles=[
            "File:Tokyo Metro 1000 series at Shibuya Station.jpg",
            "File:Shibuya Station Ginza Line platform 2020.jpg",
        ],
        out_path=PHOTO_DIR / "shibuya-ginza.jpg",
        fallback_label="GINZA LINE 3F VIADUCT · +12m ABOVE STREET",
    )
    fetch_wikimedia_photo(
        search_queries=["Fukutoshin Line Shibuya Station atrium", "Shibuya Station Fukutoshin Line Tadao Ando"],
        exact_titles=[
            "File:Fukutoshin Line Shibuya Station 001.JPG",
            "File:Shibuya Station Fukutoshin Line.jpg",
        ],
        out_path=PHOTO_DIR / "shibuya-deep.jpg",
        fallback_label="FUKUTOSHIN SUBTERRANEAN ATRIUM · -35m B5F",
    )

    payload = {
        "meta": {
            "centerLat": CENTER_LAT,
            "centerLon": CENTER_LON,
            "halfExtentM": HALF_EXTENT_M,
            "gridN": GRID_N,
            "centerElevationM": round(center_h, 2),
            "minElevationM": round(float(heights.min()), 2),
            "maxElevationM": round(float(heights.max()), 2),
            "realGsiDem": used_real_dem,
            "buildingCount": len(buildings),
            "railCount": len(rails),
            "roadCount": len(roads),
        },
        "terrain": [round(float(v - center_h), 2) for v in heights.flatten()],
        "contours": contours,
        "buildings": buildings,
        "rails": rails,
        "roads": roads,
        "heroSplines": hero_splines,
        "landmarks": [
            {
                "id": "scramble-sq",
                "title": "SHIBUYA SCRAMBLE SQUARE",
                "tag": "230m TOWER",
                "color": "#38BDF8",
                "pos": [45, 232, -8],
                "startFrame": 18,
                "endFrame": 130,
            },
            {
                "id": "valley-floor",
                "title": "SHIBUYA VALLEY FLOOR",
                "tag": "+15m ASL",
                "color": "#F59E0B",
                "pos": [-55, 4, -55],
                "startFrame": 125,
                "endFrame": 252,
            },
            {
                "id": "dogenzaka-ridge",
                "title": "DOGENZAKA PLATEAU",
                "tag": "+36m RIDGE",
                "color": "#38BDF8",
                "pos": [-240, 22, -10],
                "startFrame": 140,
                "endFrame": 252,
            },
            {
                "id": "ginza-portal",
                "title": "GINZA LINE 3F VIADUCT",
                "tag": "+12m ABOVE STREET",
                "color": "#FF9500",
                "pos": [40, 14, -15],
                "startFrame": 252,
                "endFrame": 388,
            },
            {
                "id": "hanzomon-tunnel",
                "title": "HANZOMON / DEN-EN-TOSHI",
                "tag": "-22m B3F",
                "color": "#A78BFA",
                "pos": [-25, -22, 10],
                "startFrame": 392,
                "endFrame": 530,
            },
            {
                "id": "fukutoshin-cavern",
                "title": "FUKUTOSHIN DEEP VAULT",
                "tag": "-35m B5F",
                "color": "#F97316",
                "pos": [55, -35, 18],
                "startFrame": 405,
                "endFrame": 595,
            },
        ],
    }

    out_json = DATA_DIR / "shibuya-gis.json"
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    size_kb = out_json.stat().st_size / 1024.0
    print(f"[GIS] Wrote {out_json} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
