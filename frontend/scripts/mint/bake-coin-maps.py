"""
Blender 5.3 Cycles GPU baker for Token Circles Mint PBR coin maps (512x512 WebP)
and the Stage 1 Cycles geometric proof still of Where It Went: Still Standing.

Outputs:
  1. frontend/src/features/publicCards/mint/maps/coin-normal.webp      (tangent-space normal map)
  2. frontend/src/features/publicCards/mint/maps/coin-orm-cavity.webp  (R=cavity AO, G=roughness, B=metal micro-variation)
  3. frontend/src/features/publicCards/mint/maps/coin-patina.webp      (R=broad corrosion noise, G=fine mineral grain, B=crevice pit)
  4. Optional Cycles proof render of the exact 100-coin Still Standing sculpture (`--proof-out <path>`).

Run:
  blender --background --python frontend/scripts/mint/bake-coin-maps.py -- --proof-out /path/to/still_standing_cycles.png
"""
import math
import os
import sys
import numpy as np
from PIL import Image
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
MAPS_DIR = os.path.join(REPO_ROOT, "frontend", "src", "features", "publicCards", "mint", "maps")


def parse_arg(flag):
    if "--" not in sys.argv:
        return None
    rest = sys.argv[sys.argv.index("--") + 1 :]
    if flag in rest:
        idx = rest.index(flag)
        if idx + 1 < len(rest):
            return rest[idx + 1]
    return None


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / np.maximum(1e-6, e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def value_noise_2d(u, v, freq, seed):
    rng = np.random.default_rng(seed)
    grid = rng.random((freq + 1, freq + 1), dtype=np.float32)
    # Periodic wrap so UV seams never show
    grid[-1, :] = grid[0, :]
    grid[:, -1] = grid[:, 0]
    x = (u * freq) % freq
    y = (v * freq) % freq
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    fx = x - x0
    fy = y - y0
    fx = fx * fx * (3.0 - 2.0 * fx)
    fy = fy * fy * (3.0 - 2.0 * fy)
    a = grid[y0, x0]
    b = grid[y0, x0 + 1]
    c = grid[y0 + 1, x0]
    d = grid[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm_2d(u, v, freqs, seed):
    total = np.zeros_like(u, dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for i, f in enumerate(freqs):
        total += amp * value_noise_2d(u, v, f, seed + i * 97)
        norm += amp
        amp *= 0.5
    return total / max(1e-6, norm)


def bake_coin_pbr_maps(size=512):
    """
    Generate crisp high-precision 512x512 tangent-space coin PBR maps for a struck coin face
    mapped over UV [0..1] x [0..1] where rho = hypot(2u-1, 2v-1) in [0..1].
    """
    os.makedirs(MAPS_DIR, exist_ok=True)
    lin = (np.arange(size, dtype=np.float32) + 0.5) / size
    uu, vv = np.meshgrid(lin, lin)
    dx = uu * 2.0 - 1.0
    dy = vv * 2.0 - 1.0
    rho = np.sqrt(dx * dx + dy * dy)
    theta = np.arctan2(dy, dx)

    # 1. Precision struck coin relief heightfield (units ~ 0..1)
    #    - Raised outer rim plateau: rho in [0.84..0.98], crisp inner bevel step & outer lip
    #    - Three concentric thin Token Circles relief rings in the recessed field
    #    - Fine concentric die-turning lathe lines + subtle struck metal grain
    rim_outer = smoothstep(0.815, 0.855, rho) * (1.0 - smoothstep(0.955, 0.995, rho))
    ring1 = np.exp(-(((rho - 0.34) / 0.022) ** 2)) * 0.36
    ring2 = np.exp(-(((rho - 0.54) / 0.022) ** 2)) * 0.42
    ring3 = np.exp(-(((rho - 0.72) / 0.024) ** 2)) * 0.48
    # Fine concentric lathe turning lines & subtle radial brushing
    lathe = 0.5 + 0.5 * np.sin(rho * 190.0 + value_noise_2d(uu, vv, 12, 11) * 1.4)
    brushed = fbm_2d(
        (theta / (2.0 * math.pi)) % 1.0,
        np.clip(rho, 0.0, 0.999),
        [16, 32, 64],
        101,
    )
    micro_pit = fbm_2d(uu, vv, [14, 28, 56, 112], 202)
    fine_grain = fbm_2d(uu, vv, [24, 48, 96], 303)

    height = (
        rim_outer * 1.0
        + ring1
        + ring2
        + ring3
        + lathe * 0.014
        + (brushed - 0.5) * 0.028
        + (fine_grain - 0.5) * 0.036
    )

    # Compute sharp tangent-space normal from height gradient
    gx = np.gradient(height, axis=1) * 28.0
    gy = np.gradient(height, axis=0) * 28.0
    nx = -gx
    ny = gy  # WebGL tangent +Y flip
    nz = np.ones_like(height)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= nlen
    ny /= nlen
    nz /= nlen
    normal_rgb = np.stack(
        [
            np.clip((nx * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * 0.5 + 0.5) * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    Image.fromarray(normal_rgb, "RGB").save(
        os.path.join(MAPS_DIR, "coin-normal.webp"), "WEBP", quality=94, method=6
    )

    # 2. Cavity + Roughness + Micro-wear map (R=cavity [0 raised..1 deep recess], G=base roughness, B=die polish)
    #    Cavity peaks tightly along the inner shoulder of the rim and around each concentric ring
    rim_shoulder = np.exp(-(((rho - 0.805) / 0.036) ** 2))
    ring_grooves = (
        np.exp(-(((rho - 0.312) / 0.018) ** 2))
        + np.exp(-(((rho - 0.368) / 0.018) ** 2))
        + np.exp(-(((rho - 0.512) / 0.018) ** 2))
        + np.exp(-(((rho - 0.568) / 0.018) ** 2))
        + np.exp(-(((rho - 0.692) / 0.020) ** 2))
        + np.exp(-(((rho - 0.748) / 0.020) ** 2))
    )
    field_recess = 1.0 - smoothstep(0.79, 0.86, rho)
    cavity = np.clip(0.32 * field_recess + 0.58 * rim_shoulder + 0.42 * ring_grooves, 0.0, 1.0)
    # Raised outer rim is slightly smoother (hand-burnished), recessed field has subtle satin finish
    rough = np.clip(0.20 + 0.14 * field_recess + 0.10 * (micro_pit - 0.5) + 0.06 * (lathe - 0.5), 0.12, 0.48)
    polish = np.clip(0.5 + 0.35 * (brushed - 0.5) + 0.25 * (1.0 - cavity), 0.0, 1.0)

    orm_rgb = np.stack(
        [
            np.clip(cavity * 255.0, 0, 255),
            np.clip(rough * 255.0, 0, 255),
            np.clip(polish * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    Image.fromarray(orm_rgb, "RGB").save(
        os.path.join(MAPS_DIR, "coin-orm-cavity.webp"), "WEBP", quality=92, method=6
    )

    # 3. Three-channel organic patina mask (R=broad oxidation patches, G=fine mineral crystals, B=directional streak)
    pat_broad = fbm_2d(uu, vv, [4, 8, 16, 32], 404)
    pat_crystal = fbm_2d(uu, vv, [12, 24, 48, 96], 505)
    pat_streak = fbm_2d(uu * 0.7 + vv * 0.3, vv * 1.4, [6, 14, 28], 606)
    pat_rgb = np.stack(
        [
            np.clip(pat_broad * 255.0, 0, 255),
            np.clip(pat_crystal * 255.0, 0, 255),
            np.clip(pat_streak * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    Image.fromarray(pat_rgb, "RGB").save(
        os.path.join(MAPS_DIR, "coin-patina.webp"), "WEBP", quality=92, method=6
    )

    for fn in ("coin-normal.webp", "coin-orm-cavity.webp", "coin-patina.webp"):
        p = os.path.join(MAPS_DIR, fn)
        print(f"[mint map] {fn} -> {os.path.getsize(p) / 1024.0:.1f} kB", flush=True)


def enable_cycles_gpu(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("HIP", "CUDA", "OPTIX", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                return
        except Exception:
            continue
    scene.cycles.device = "CPU"


def make_lathe_coin_mesh(name, r=0.32, t=0.053, segs=64):
    """Struck coin in XY face plane, face normal along +Z, thickness along Z ([-t/2, t/2])."""
    bm = bmesh.new()
    hh = t * 0.5
    field = hh * 0.76
    # Profile in (radius, z) from center bottom around outer rim to center top
    profile = [
        (0.0, -field),
        (r * 0.78, -field),
        (r * 0.83, -hh),
        (r * 0.94, -hh),
        (r, -hh * 0.65),
        (r, hh * 0.65),
        (r * 0.94, hh),
        (r * 0.83, hh),
        (r * 0.78, field),
        (0.0, field),
    ]
    rings = []
    for rad, z in profile:
        if rad == 0.0:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for s in range(segs):
                a = (s / segs) * math.tau
                # Subtle reeding along outer edge
                r_mod = rad
                if rad >= r * 0.99:
                    r_mod += 0.0022 * math.sin(a * 64.0)
                ring.append(bm.verts.new((r_mod * math.cos(a), r_mod * math.sin(a), z)))
            rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1:
            c = r0[0]
            for s in range(segs):
                bm.faces.new((c, r1[(s + 1) % segs], r1[s]))
        elif len(r1) == 1:
            c = r1[0]
            for s in range(segs):
                bm.faces.new((r0[s], r0[(s + 1) % segs], c))
        else:
            for s in range(segs):
                sn = (s + 1) % segs
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


def make_alloy_mat(name, f0, rough=0.25, patina=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    if patina <= 0.01:
        bsdf.inputs["Base Color"].default_value = (f0[0], f0[1], f0[2], 1.0)
        bsdf.inputs["Metallic"].default_value = 0.96
        bsdf.inputs["Roughness"].default_value = rough
    else:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 9.0
        noise.inputs["Detail"].default_value = 8.0
        nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

        # Keep outer rim worn back to bare copper
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
        vec_len = nt.nodes.new("ShaderNodeVectorMath")
        vec_len.operation = "LENGTH"
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(sep.outputs["X"], comb.inputs["X"])
        nt.links.new(sep.outputs["Y"], comb.inputs["Y"])
        nt.links.new(comb.outputs["Vector"], vec_len.inputs[0])

        rim_mask = nt.nodes.new("ShaderNodeMapRange")
        rim_mask.inputs["From Min"].default_value = 0.27
        rim_mask.inputs["From Max"].default_value = 0.31
        rim_mask.inputs["To Min"].default_value = 1.0
        rim_mask.inputs["To Max"].default_value = 0.18
        nt.links.new(vec_len.outputs["Value"], rim_mask.inputs["Value"])

        pat_fac = nt.nodes.new("ShaderNodeMath")
        pat_fac.operation = "MULTIPLY"
        nt.links.new(noise.outputs["Fac"], pat_fac.inputs[0])
        nt.links.new(rim_mask.outputs["Result"], pat_fac.inputs[1])

        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = max(0.05, 0.55 - patina * 0.45)
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = min(0.95, 0.72 - patina * 0.40)
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        nt.links.new(pat_fac.outputs["Value"], ramp.inputs["Fac"])

        mix_c = nt.nodes.new("ShaderNodeMix")
        mix_c.data_type = "RGBA"
        mix_c.inputs["A"].default_value = (f0[0], f0[1], f0[2], 1.0)
        mix_c.inputs["B"].default_value = (0.20, 0.46, 0.38, 1.0)
        nt.links.new(ramp.outputs["Color"], mix_c.inputs["Factor"])
        nt.links.new(mix_c.outputs["Result"], bsdf.inputs["Base Color"])

        mix_m = nt.nodes.new("ShaderNodeMix")
        mix_m.data_type = "FLOAT"
        mix_m.inputs["A"].default_value = 0.96
        mix_m.inputs["B"].default_value = 0.08
        nt.links.new(ramp.outputs["Color"], mix_m.inputs["Factor"])
        nt.links.new(mix_m.outputs["Result"], bsdf.inputs["Metallic"])

        mix_r = nt.nodes.new("ShaderNodeMix")
        mix_r.data_type = "FLOAT"
        mix_r.inputs["A"].default_value = 0.24
        mix_r.inputs["B"].default_value = 0.84
        nt.links.new(ramp.outputs["Color"], mix_r.inputs["Factor"])
        nt.links.new(mix_r.outputs["Result"], bsdf.inputs["Roughness"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def render_still_standing_proof(proof_out):
    """Render Opus's exact 100-coin Still Standing sculpture in Blender Cycles for Stage 1 verification."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    enable_cycles_gpu(scene)
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 960
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    # Dark studio world (#100F0D linear ~ 0.0052, 0.0048, 0.0040)
    world = bpy.data.worlds.new("Studio")
    scene.world = world
    world.use_nodes = True
    wnt = world.node_tree
    bg = wnt.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.0052, 0.0048, 0.0040, 1.0)
    bg.inputs["Strength"].default_value = 0.35

    # Honed dark basalt floor with circular groove
    bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("Basalt")
    fmat.use_nodes = True
    fbsdf = fmat.node_tree.nodes["Principled BSDF"]
    fbsdf.inputs["Base Color"].default_value = (0.0052, 0.0048, 0.0040, 1.0)
    fbsdf.inputs["Roughness"].default_value = 0.62
    floor.data.materials.append(fmat)

    # Subtle inlaid verdigris "35" flat in the center of the ring
    bpy.ops.object.text_add(location=(0.0, 0.0, 0.004))
    txt = bpy.context.active_object
    txt.data.body = "35"
    txt.data.size = 1.65
    txt.data.align_x = "CENTER"
    txt.data.align_y = "CENTER"
    txt.data.extrude = 0.004
    tmat = make_alloy_mat("Inlay35", (0.28, 0.56, 0.45), rough=0.38, patina=0.0)
    txt.data.materials.append(tmat)

    # Exact 6 groups: 29 copper, 14 brass, 9 nickel, 7 bronze, 6 gunmetal, 35 standing verdigris
    groups = [
        (29, make_alloy_mat("Copper", (0.93, 0.52, 0.36), 0.24)),
        (14, make_alloy_mat("Brass", (0.89, 0.70, 0.38), 0.24)),
        (9, make_alloy_mat("Nickel", (0.76, 0.73, 0.68), 0.22)),
        (7, make_alloy_mat("Bronze", (0.60, 0.36, 0.19), 0.28)),
        (6, make_alloy_mat("Gunmetal", (0.30, 0.31, 0.33), 0.26)),
        (35, make_alloy_mat("Verdigris", (0.93, 0.52, 0.36), 0.24, patina=0.78)),
    ]

    R = 2.88
    r = 0.32
    t = 0.053
    G = len(groups)
    pitch_deg = (360.0 - 7.0 * G) / 100.0
    coin_mesh = make_lathe_coin_mesh("CoinMesh", r=r, t=t, segs=64)
    coin_mesh.materials.append(groups[0][1])

    # Map Three.js Y-up coords (-R sin phi, 0, R cos phi) to Blender Z-up: X = x, Y = -z, Z = y
    idx = 0
    for g_idx, (count, mat) in enumerate(groups):
        is_kept = g_idx == G - 1
        for k in range(count):
            phi_deg = 3.5 + 7.0 * g_idx + (idx + 0.5) * pitch_deg
            phi = math.radians(phi_deg)
            # In Blender Z-up with camera on -Y looking toward +Y:
            # Front center is (0, -R, 0); clockwise from above goes toward (-X, 0), (0, +R), (+X, 0)
            cx = -R * math.sin(phi)
            cy = -R * math.cos(phi)
            # Tangent clockwise direction from above: (-cos phi, +sin phi, 0)
            tx = -math.cos(phi)
            ty = math.sin(phi)
            # Radial outward direction: (-sin phi, -cos phi, 0)
            rx = -math.sin(phi)
            ry = -math.cos(phi)

            if is_kept:
                tilt_deg = 90.0  # upright on edge
            elif g_idx == G - 2 and k == count - 1:
                tilt_deg = 44.5  # leans against first standing kept coin
            elif k == count - 1:
                tilt_deg = 9.5   # run end
            else:
                tilt_deg = 21.5  # shingled domino lean

            alpha = math.radians(tilt_deg)
            # Bottom edge rests on floor at (cx, cy, 0); coin extends upward along axis U tilted toward +T
            # Local coin axes: local X = radial outward R, local Y = up along coin plane, local Z = coin face normal
            up_vec = Vector((math.cos(alpha) * tx, math.cos(alpha) * ty, math.sin(alpha))).normalized()
            rad_vec = Vector((rx, ry, 0.0)).normalized()
            norm_vec = rad_vec.cross(up_vec).normalized()
            # Center of coin offset from contact point by r * up_vec + (t/2) along vertical support
            center = Vector((cx, cy, t * 0.5 * math.cos(alpha))) + up_vec * r

            rot = Matrix((rad_vec, up_vec, norm_vec)).transposed().to_4x4()
            rot.translation = center

            obj = bpy.data.objects.new(f"Coin_{idx:03d}", coin_mesh)
            obj.matrix_world = rot
            obj.material_slots[0].link = "OBJECT"
            obj.material_slots[0].material = mat
            scene.collection.objects.link(obj)
            idx += 1

    # Polished copper satellite ball in the front gap (0, -R, 0.11)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.11, location=(0.0, -R, 0.11))
    ball = bpy.context.active_object
    ball.data.materials.append(make_alloy_mat("BallCopper", (0.93, 0.52, 0.36), 0.12))
    for p in ball.data.polygons:
        p.use_smooth = True

    # Camera: 24 deg FOV, 50 deg elevation above -Y looking at (0, 0, 0.1)
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens_unit = "FOV"
    cam_data.angle_y = math.radians(24.0)
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    dist = 15.6
    elev = math.radians(50.0)
    cam_obj.location = Vector((0.0, -dist * math.cos(elev), dist * math.sin(elev)))
    cdir = Vector((0.0, 0.0, 0.08)) - cam_obj.location
    cam_obj.rotation_euler = cdir.to_track_quat("-Z", "Y").to_euler()

    # Exact Opus studio lighting (gradient back-left scrim + back-right strip + front-left warm shadow key)
    def add_area(name, loc, size_x, size_y, energy, color):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.shape = "RECTANGLE"
        ld.size = size_x
        ld.size_y = size_y
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        d = Vector((0.0, 0.0, 0.2)) - lo.location
        lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

    # Back-left gradient softbox (Three.js -.62, .70, -.36 -> Blender -.62, +.36, +.70)
    add_area("BackLeftScrim", (-6.2, 3.6, 7.0), 7.5, 5.5, 950.0, (1.0, 0.96, 0.90))
    # Back-right narrow strip (Three.js +.62, .52, -.58 -> Blender +.62, +.58, +.52)
    add_area("BackRightStrip", (6.2, 5.8, 5.2), 1.4, 5.5, 620.0, (0.94, 0.97, 1.0))
    # Warm front-left shadow key (Three.js -.50, .62, +.60 -> Blender -.50, -.60, +.62)
    add_area("WarmFrontKey", (-5.0, -6.0, 6.2), 2.4, 2.4, 560.0, (1.0, 0.90, 0.78))

    os.makedirs(os.path.dirname(proof_out), exist_ok=True)
    scene.render.filepath = proof_out
    bpy.ops.render.render(write_still=True)
    print(f"[cycles proof] wrote {proof_out}", flush=True)


def main():
    bake_coin_pbr_maps(512)
    proof_out = parse_arg("--proof-out")
    if proof_out:
        render_still_standing_proof(proof_out)


if __name__ == "__main__":
    main()
