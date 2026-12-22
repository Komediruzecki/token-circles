"""
Dev-time Cycles procedural 3D scale-object baker for In the Jar: Core Sample.

Models all seven physical scale anchors in Blender 5.3.1 Python and path-traces dark and light
transparent RGBA WebP plates matching the exact orthographic 5.5-degree pitch camera and Patina
softbox key lighting used by webglColumn.ts.

Run all 14 plates:
  blender --background --python frontend/scripts/in-the-jar/scale_plates.py

Run a single object (e.g., bread only):
  blender --background --python frontend/scripts/in-the-jar/scale_plates.py -- --only bread
"""
import math
import os
import sys
import bmesh
import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "frontend", "src", "features", "inTheJar", "scale", "plates")

# Match webglColumn.ts lighting and 5.5-degree orthographic pitch
PITCH_DEG = 5.5
THEMES = {
    "dark": {
        "key_dir": Vector((-0.55, -0.58, 0.60)).normalized(),
        "key_energy": 520.0,
        "key_color": (1.0, 0.96, 0.90),
        "rim_energy": 145.0,
        "rim_color": (0.86, 0.91, 0.96),
        "world_strength": 0.16,
        "world_color": (0.12, 0.115, 0.105, 1.0),
        "exposure": 0.15,
    },
    "light": {
        "key_dir": Vector((-0.48, -0.68, 0.56)).normalized(),
        "key_energy": 580.0,
        "key_color": (1.0, 0.98, 0.94),
        "rim_energy": 210.0,
        "rim_color": (0.95, 0.97, 1.0),
        "world_strength": 0.42,
        "world_color": (0.78, 0.77, 0.74, 1.0),
        "exposure": 0.05,
    },
}


def parse_only():
    if "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1 :]
        if "--only" in args:
            i = args.index("--only")
            if i + 1 < len(args):
                return set(args[i + 1].split(","))
    return None


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def configure_cycles(samples=96, width=640, height=440):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.refresh_devices()
    used_gpu = False
    for dev in prefs.devices:
        if dev.type in ("HIP", "CUDA", "OPTIX"):
            prefs.compute_device_type = dev.type
            dev.use = True
            used_gpu = True
        else:
            dev.use = False
    scene.cycles.device = "GPU" if used_gpu else "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transparent_max_bounces = 6

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 86

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass


def setup_camera_and_lights(theme_name, ortho_scale=3.2, target_z=0.58):
    cfg = THEMES[theme_name]
    scene = bpy.context.scene
    scene.view_settings.exposure = cfg["exposure"]

    # World ambient
    world = bpy.data.worlds.new("PatinaWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = cfg["world_color"]
        bg.inputs["Strength"].default_value = cfg["world_strength"]

    # Orthographic camera pitched 5.5 degrees looking at +Y
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    scene.collection.objects.link(cam_obj)
    dist = 10.0
    pitch_rad = math.radians(PITCH_DEG)
    cam_obj.location = Vector((0.0, -dist * math.cos(pitch_rad), target_z + dist * math.sin(pitch_rad)))
    cam_obj.rotation_euler = Euler((math.radians(90.0 - PITCH_DEG), 0.0, 0.0), "XYZ")
    scene.camera = cam_obj

    # Key softbox light
    key_data = bpy.data.lights.new("KeySoftbox", type="AREA")
    key_data.shape = "RECTANGLE"
    key_data.size = 3.2
    key_data.size_y = 4.6
    key_data.energy = cfg["key_energy"]
    key_data.color = cfg["key_color"]
    key_obj = bpy.data.objects.new("KeySoftbox", key_data)
    scene.collection.objects.link(key_obj)
    kd = cfg["key_dir"]
    key_obj.location = Vector((kd.x * 6.5, kd.y * 6.5, max(2.2, kd.z * 6.5 + 1.0)))
    direction = Vector((0.0, 0.0, target_z)) - key_obj.location
    key_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    # Dim right strip fill at +52 degrees
    rim_data = bpy.data.lights.new("RimStrip", type="AREA")
    rim_data.shape = "RECTANGLE"
    rim_data.size = 1.4
    rim_data.size_y = 4.2
    rim_data.energy = cfg["rim_energy"]
    rim_data.color = cfg["rim_color"]
    rim_obj = bpy.data.objects.new("RimStrip", rim_data)
    scene.collection.objects.link(rim_obj)
    ang = math.radians(52.0)
    rim_obj.location = Vector((math.sin(ang) * 6.0, -math.cos(ang) * 4.5, 2.4))
    rdir = Vector((0.0, 0.0, target_z)) - rim_obj.location
    rim_obj.rotation_euler = rdir.to_track_quat("-Z", "Y").to_euler()

    # No ground shadow-catcher plane here: transparent silhouette only so the card painter draws
    # one unified, clipped Patina contact shadow under both the glass column and scale object,
    # keeping ground pixels outside the foot 100% pure ground colour on dark and light themes.


def add_smooth(obj):
    if obj.type == "MESH":
        for p in obj.data.polygons:
            p.use_smooth = True


# ------------------ 1. SOURDOUGH BREAD BATARD ------------------
def build_bread(theme_name):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=6, radius=1.0)
    # Track open oven-spring score valley, lifted ear rim, and fine flour dusting mask per vertex
    score_layer = bm.loops.layers.color.new("ScoreMask")
    ear_layer = bm.loops.layers.color.new("EarMask")

    vert_score = {}
    vert_ear = {}
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Rustic oval artisan batard (~1.55:1) with a grounded flat hearth foot and natural rounded shoulders
        x *= 1.32
        y *= 0.84
        if z < 0:
            z = max(-0.22, z * 0.26)
        else:
            z = math.pow(z, 0.84) * 0.82
        # Gentle organic hand-shaped loaf taper toward ends
        taper = 1.0 - 0.12 * (x / 1.32) ** 2
        y *= taper
        z *= 0.92 + 0.08 * math.cos(x * 1.6)
        x += 0.025 * math.sin(y * 2.5 + z * 1.8)
        y += 0.02 * math.sin(x * 2.1)
        z = max(0.0, z + 0.21)

        s_val = 0.0
        e_val = 0.0
        if z > 0.22:
            # Long sweeping diagonal oven-spring slash running end-to-end across the front-upper crown
            # Coordinates aligned along the long batard axis with a gentle natural S-curve
            along_axis = x * 0.94 + y * 0.34
            across_axis = -x * 0.34 + y * 0.94 + 0.10 * math.sin(along_axis * 1.5) - 0.06
            along = math.exp(-((along_axis / 0.92) ** 2))

            # Wide open golden belly split + organic jagged rustic ear lip (not CAD-smooth!)
            ear_jagged = (
                0.024 * math.sin(along_axis * 11.5 + 0.7)
                + 0.014 * math.cos(along_axis * 23.0 - 1.2)
                + 0.008 * math.sin(along_axis * 37.0)
            )
            cut = math.exp(-(((across_axis + 0.06 + ear_jagged * 0.5) / 0.14) ** 2)) * along
            ear = math.exp(-(((across_axis - 0.095 + ear_jagged) / 0.062) ** 2)) * along

            # Subtle crusty surface irregularity across dome shoulders
            blister = (
                0.012 * math.sin(x * 13.0 + y * 11.0) * math.cos(z * 15.0)
                + 0.007 * math.sin(x * 27.0 - y * 19.0)
            ) * max(0.0, z - 0.15)

            z += -0.072 * cut + 0.068 * ear + blister
            y -= 0.036 * ear
            s_val = min(1.0, cut * 1.25)
            e_val = min(1.0, ear * 1.35)

        v.co = Vector((x, y, max(0.0, z)))
        vert_score[v.index] = s_val
        vert_ear[v.index] = e_val

    for f in bm.faces:
        for loop in f.loops:
            sv = vert_score[loop.vert.index]
            ev = vert_ear[loop.vert.index]
            loop[score_layer] = (sv, sv, sv, 1.0)
            loop[ear_layer] = (ev, ev, ev, 1.0)

    mesh = bpy.data.meshes.new("BreadMesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Bread", mesh)
    bpy.context.scene.collection.objects.link(obj)
    # Show the long sweeping ear and golden split angled gently toward the viewer (Mockup 4 pose)
    obj.rotation_euler = Euler((math.radians(14.0), math.radians(-2.0), math.radians(-14.0)), "XYZ")
    add_smooth(obj)

    mat = bpy.data.materials.new("SourdoughCrust")
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0
        bsdf.inputs["Coat Roughness"].default_value = 0.80
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.18

    texcoord = nt.nodes.new("ShaderNodeTexCoord")
    sep_pos = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(texcoord.outputs["Object"], sep_pos.inputs["Vector"])

    attr_score = nt.nodes.new("ShaderNodeAttribute")
    attr_score.attribute_name = "ScoreMask"
    attr_ear = nt.nodes.new("ShaderNodeAttribute")
    attr_ear.attribute_name = "EarMask"

    # Broad warm oven hearth bake mottling
    noise_big = nt.nodes.new("ShaderNodeTexNoise")
    noise_big.inputs["Scale"].default_value = 2.8
    noise_big.inputs["Detail"].default_value = 7.0
    noise_big.inputs["Roughness"].default_value = 0.62
    nt.links.new(texcoord.outputs["Object"], noise_big.inputs["Vector"])

    # Fine baked sourdough crust grain and delicate micro-blisters (never coarse orange-peel skin)
    noise_med = nt.nodes.new("ShaderNodeTexNoise")
    noise_med.inputs["Scale"].default_value = 18.0
    noise_med.inputs["Detail"].default_value = 10.0
    noise_med.inputs["Roughness"].default_value = 0.65
    nt.links.new(texcoord.outputs["Object"], noise_med.inputs["Vector"])

    noise_fine = nt.nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = 95.0
    noise_fine.inputs["Detail"].default_value = 8.0
    noise_fine.inputs["Roughness"].default_value = 0.72
    nt.links.new(texcoord.outputs["Object"], noise_fine.inputs["Vector"])

    # Rich artisan bake gradient: toasted honey-amber flank -> warm mahogany dome -> crisp dark ear edge
    bake_fac = nt.nodes.new("ShaderNodeMath")
    bake_fac.operation = "ADD"
    h_scale = nt.nodes.new("ShaderNodeMath")
    h_scale.operation = "MULTIPLY"
    h_scale.inputs[1].default_value = 0.58
    nt.links.new(sep_pos.outputs["Z"], h_scale.inputs[0])
    n_scale = nt.nodes.new("ShaderNodeMath")
    n_scale.operation = "MULTIPLY"
    n_scale.inputs[1].default_value = 0.34
    nt.links.new(noise_big.outputs["Fac"], n_scale.inputs[0])
    nt.links.new(h_scale.outputs["Value"], bake_fac.inputs[0])
    nt.links.new(n_scale.outputs["Value"], bake_fac.inputs[1])

    bake_plus_ear = nt.nodes.new("ShaderNodeMath")
    bake_plus_ear.operation = "ADD"
    ear_boost = nt.nodes.new("ShaderNodeMath")
    ear_boost.operation = "MULTIPLY"
    ear_boost.inputs[1].default_value = 0.42
    nt.links.new(attr_ear.outputs["Fac"], ear_boost.inputs[0])
    nt.links.new(bake_fac.outputs["Value"], bake_plus_ear.inputs[0])
    nt.links.new(ear_boost.outputs["Value"], bake_plus_ear.inputs[1])

    crust_ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = crust_ramp.color_ramp
    cr.elements[0].position = 0.16
    cr.elements[0].color = (0.48, 0.24, 0.078, 1.0)  # warm golden-ochre lower flank
    cr.elements[1].position = 0.88
    cr.elements[1].color = (0.075, 0.020, 0.005, 1.0)  # deep caramelized ear ridge
    e1 = cr.elements.new(0.55)
    e1.color = (0.28, 0.115, 0.030, 1.0)  # rich toasted chestnut crown
    nt.links.new(bake_plus_ear.outputs["Value"], crust_ramp.inputs["Fac"])

    # Warm golden-cream baked oven-spring interior exposed along the long score cut
    mix_slash = nt.nodes.new("ShaderNodeMix")
    mix_slash.data_type = "RGBA"
    mix_slash.inputs["B"].default_value = (0.78, 0.56, 0.27, 1.0)
    nt.links.new(attr_score.outputs["Fac"], mix_slash.inputs["Factor"])
    nt.links.new(crust_ramp.outputs["Color"], mix_slash.inputs["A"])

    # Fine baker's flour settled softly along the score shoulders and mottled across the upper crust
    flour_noise = nt.nodes.new("ShaderNodeTexNoise")
    flour_noise.inputs["Scale"].default_value = 6.8
    flour_noise.inputs["Detail"].default_value = 10.0
    flour_noise.inputs["Roughness"].default_value = 0.78
    nt.links.new(texcoord.outputs["Object"], flour_noise.inputs["Vector"])

    flour_ramp = nt.nodes.new("ShaderNodeValToRGB")
    flour_ramp.color_ramp.elements[0].position = 0.48
    flour_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    flour_ramp.color_ramp.elements[1].position = 0.78
    flour_ramp.color_ramp.elements[1].color = (0.42, 0.42, 0.42, 1.0)
    nt.links.new(flour_noise.outputs["Fac"], flour_ramp.inputs["Fac"])

    # Also catch subtle dusty flour edges hugging the cut shoulder
    cut_flour = nt.nodes.new("ShaderNodeMath")
    cut_flour.operation = "MULTIPLY"
    nt.links.new(attr_score.outputs["Fac"], cut_flour.inputs[0])
    cut_flour.inputs[1].default_value = 0.24

    flour_base = nt.nodes.new("ShaderNodeMath")
    flour_base.operation = "MAXIMUM"
    nt.links.new(flour_ramp.outputs["Color"], flour_base.inputs[0])
    nt.links.new(cut_flour.outputs["Value"], flour_base.inputs[1])

    # Keep the toasted caramelized ear tip dark and flour-free
    inv_ear = nt.nodes.new("ShaderNodeMath")
    inv_ear.operation = "SUBTRACT"
    inv_ear.inputs[0].default_value = 1.0
    nt.links.new(attr_ear.outputs["Fac"], inv_ear.inputs[1])

    z_mask = nt.nodes.new("ShaderNodeMapRange")
    z_mask.inputs["From Min"].default_value = 0.20
    z_mask.inputs["From Max"].default_value = 0.50
    nt.links.new(sep_pos.outputs["Z"], z_mask.inputs["Value"])

    flour_m1 = nt.nodes.new("ShaderNodeMath")
    flour_m1.operation = "MULTIPLY"
    nt.links.new(flour_base.outputs["Value"], flour_m1.inputs[0])
    nt.links.new(inv_ear.outputs["Value"], flour_m1.inputs[1])

    flour_masked = nt.nodes.new("ShaderNodeMath")
    flour_masked.operation = "MULTIPLY"
    nt.links.new(flour_m1.outputs["Value"], flour_masked.inputs[0])
    nt.links.new(z_mask.outputs["Result"], flour_masked.inputs[1])

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["B"].default_value = (0.91, 0.87, 0.78, 1.0)
    nt.links.new(flour_masked.outputs["Value"], mix_col.inputs["Factor"])
    nt.links.new(mix_slash.outputs["Result"], mix_col.inputs["A"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

    mix_rough = nt.nodes.new("ShaderNodeMix")
    mix_rough.data_type = "FLOAT"
    mix_rough.inputs["A"].default_value = 0.78
    mix_rough.inputs["B"].default_value = 0.97
    nt.links.new(flour_masked.outputs["Value"], mix_rough.inputs["Factor"])
    nt.links.new(mix_rough.outputs["Result"], bsdf.inputs["Roughness"])

    # Fine crisp bread crust relief (organic toasted oven micro-blisters + torn crumb texture)
    med_scaled = nt.nodes.new("ShaderNodeMath")
    med_scaled.operation = "MULTIPLY"
    med_scaled.inputs[1].default_value = 0.60
    nt.links.new(noise_med.outputs["Fac"], med_scaled.inputs[0])

    fine_scaled = nt.nodes.new("ShaderNodeMath")
    fine_scaled.operation = "MULTIPLY"
    fine_scaled.inputs[1].default_value = 0.40
    nt.links.new(noise_fine.outputs["Fac"], fine_scaled.inputs[0])

    bump_add = nt.nodes.new("ShaderNodeMath")
    bump_add.operation = "ADD"
    nt.links.new(med_scaled.outputs["Value"], bump_add.inputs[0])
    nt.links.new(fine_scaled.outputs["Value"], bump_add.inputs[1])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.48
    bump.inputs["Distance"].default_value = 0.022
    nt.links.new(bump_add.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    obj.data.materials.append(mat)
    setup_camera_and_lights(theme_name, ortho_scale=3.05, target_z=0.46)


# ------------------ 2. BAKERY COOKIES ------------------
def make_cookie_mesh(name, seed=0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=5, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        ang = math.atan2(y, x)
        ruffle = 1.0 + 0.032 * math.sin(ang * 5.0 + seed) + 0.020 * math.cos(ang * 8.0 - seed * 1.4)
        x *= 0.84 * ruffle
        y *= 0.84 * ruffle
        if z < 0:
            z *= 0.06
        else:
            r2 = (x * x + y * y) / (0.84 * 0.84)
            dome = math.pow(max(0.0, z), 0.65) * 0.24
            # Slight authentic baked dimples
            dimple = 0.014 * math.sin(x * 11.0 + seed) * math.cos(y * 10.0 - seed) * max(0.0, 1.0 - r2 * 0.7)
            z = dome + dimple
        z += 0.055
        v.co = Vector((x, y, max(0.0, z)))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    add_smooth(obj)
    return obj


def build_cookies(theme_name):
    dough = bpy.data.materials.new("CookieDough")
    nt = dough.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 7.5
    n1.inputs["Detail"].default_value = 10.0
    n1.inputs["Roughness"].default_value = 0.68
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])

    # Baked cookie crackle via Voronoi distance-to-edge
    crackle = nt.nodes.new("ShaderNodeTexVoronoi")
    crackle.feature = "DISTANCE_TO_EDGE"
    crackle.inputs["Scale"].default_value = 9.0
    nt.links.new(tc.outputs["Object"], crackle.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.24
    ramp.color_ramp.elements[0].color = (0.30, 0.145, 0.042, 1.0)
    ramp.color_ramp.elements[1].position = 0.76
    ramp.color_ramp.elements[1].color = (0.56, 0.33, 0.125, 1.0)
    nt.links.new(n1.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.72

    bump_mix = nt.nodes.new("ShaderNodeMath")
    bump_mix.operation = "MULTIPLY_ADD"
    bump_mix.inputs[1].default_value = 0.55
    nt.links.new(crackle.outputs["Distance"], bump_mix.inputs[0])
    nt.links.new(n1.outputs["Fac"], bump_mix.inputs[2])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.52
    bump.inputs["Distance"].default_value = 0.028
    nt.links.new(bump_mix.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    choc = bpy.data.materials.new("DarkChocolate")
    cbsdf = choc.node_tree.nodes["Principled BSDF"]
    cbsdf.inputs["Base Color"].default_value = (0.036, 0.016, 0.008, 1.0)
    cbsdf.inputs["Roughness"].default_value = 0.22

    # Cookie 1 lies flat on left; Cookie 2 rests cleanly atop its right edge tilted toward viewer
    c1 = make_cookie_mesh("CookieBase", seed=1.1)
    c1.location = Vector((-0.44, 0.10, 0.0))
    c1.rotation_euler = Euler((math.radians(8.0), 0.0, 0.0), "XYZ")
    c1.data.materials.append(dough)

    c2 = make_cookie_mesh("CookieLean", seed=3.7)
    c2.location = Vector((0.36, -0.04, 0.48))
    c2.rotation_euler = Euler((math.radians(24.0), math.radians(-26.0), math.radians(14.0)), "XYZ")
    c2.data.materials.append(dough)

    # Flush melted dark chocolate chunks sitting proud on each cookie's baked dome
    def cookie_surface_z(x, y):
        r2 = min(0.95, (x * x + y * y) / (0.84 * 0.84))
        return 0.055 + math.pow(max(0.01, 1.0 - r2), 0.34) * 0.24

    chunk_spots = [
        (c1, -0.38, -0.22, (0.16, 0.13, 0.065)),
        (c1, 0.02, -0.36, (0.15, 0.12, 0.065)),
        (c1, -0.14, 0.18, (0.17, 0.14, 0.070)),
        (c1, -0.50, 0.14, (0.13, 0.11, 0.060)),
        (c1, 0.18, -0.02, (0.15, 0.12, 0.065)),
        (c1, -0.26, -0.46, (0.13, 0.11, 0.060)),
        (c2, -0.32, -0.18, (0.18, 0.15, 0.075)),
        (c2, 0.22, -0.28, (0.16, 0.13, 0.070)),
        (c2, -0.02, 0.14, (0.19, 0.15, 0.075)),
        (c2, 0.42, 0.06, (0.15, 0.12, 0.065)),
        (c2, -0.44, 0.22, (0.15, 0.12, 0.065)),
        (c2, 0.10, 0.44, (0.14, 0.12, 0.065)),
        (c2, -0.16, -0.46, (0.14, 0.11, 0.065)),
        (c2, 0.32, -0.08, (0.13, 0.11, 0.065)),
    ]
    for idx, (parent, cx, cy, sc) in enumerate(chunk_spots):
        cz = cookie_surface_z(cx, cy) + 0.008
        bpy.ops.mesh.primitive_cube_add(size=1.0)
        ch = bpy.context.active_object
        ch.name = f"Chunk_{idx}"
        ch.scale = sc
        ch.location = (cx, cy, cz)
        ch.rotation_euler = Euler((0.06 * math.sin(idx), 0.06 * math.cos(idx), idx * 0.72), "XYZ")
        bev = ch.modifiers.new("Bevel", "BEVEL")
        bev.width = 0.032
        bev.segments = 3
        ch.parent = parent
        ch.data.materials.append(choc)
        add_smooth(ch)

    setup_camera_and_lights(theme_name, ortho_scale=3.05, target_z=0.46)


# ------------------ 3. 1L GABLE-TOP MILK CARTON ------------------
def build_milk(theme_name):
    # Base box + folded gable roof + top crimped fin
    bm = bmesh.new()
    w, d, h_body, h_roof, h_fin = 0.44, 0.44, 1.32, 0.36, 0.14
    # Bottom ring
    b0 = bm.verts.new((-w, -d, 0.0))
    b1 = bm.verts.new((w, -d, 0.0))
    b2 = bm.verts.new((w, d, 0.0))
    b3 = bm.verts.new((-w, d, 0.0))
    # Shoulder ring
    s0 = bm.verts.new((-w, -d, h_body))
    s1 = bm.verts.new((w, -d, h_body))
    s2 = bm.verts.new((w, d, h_body))
    s3 = bm.verts.new((-w, d, h_body))
    # Gable ridge (runs along X)
    r0 = bm.verts.new((-w, -0.028, h_body + h_roof))
    r1 = bm.verts.new((w, -0.028, h_body + h_roof))
    r2 = bm.verts.new((w, 0.028, h_body + h_roof))
    r3 = bm.verts.new((-w, 0.028, h_body + h_roof))
    # Top sealed fin
    f0 = bm.verts.new((-w, -0.022, h_body + h_roof + h_fin))
    f1 = bm.verts.new((w, -0.022, h_body + h_roof + h_fin))
    f2 = bm.verts.new((w, 0.022, h_body + h_roof + h_fin))
    f3 = bm.verts.new((-w, 0.022, h_body + h_roof + h_fin))

    # Faces
    bm.faces.new((b0, b3, b2, b1))
    bm.faces.new((b0, b1, s1, s0))
    bm.faces.new((b1, b2, s2, s1))
    bm.faces.new((b2, b3, s3, s2))
    bm.faces.new((b3, b0, s0, s3))
    # Gable slopes
    bm.faces.new((s0, s1, r1, r0))
    bm.faces.new((s2, s3, r3, r2))
    # Gable ends (triangular folds)
    bm.faces.new((s1, s2, r2, r1))
    bm.faces.new((s3, s0, r0, r3))
    # Fin sides & top
    bm.faces.new((r0, r1, f1, f0))
    bm.faces.new((r2, r3, f3, f2))
    bm.faces.new((r1, r2, f2, f1))
    bm.faces.new((r3, r0, f0, f3))
    bm.faces.new((f0, f1, f2, f3))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.016, segments=2, affect="EDGES")

    mesh = bpy.data.meshes.new("MilkCartonMesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("MilkCarton", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.rotation_euler = Euler((0.0, 0.0, math.radians(-24.0)), "XYZ")
    add_smooth(obj)

    mat = bpy.data.materials.new("WaxedCarton")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.86, 0.83, 0.77, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.42
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 36.0
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.06
    bump.inputs["Distance"].default_value = 0.005
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    obj.data.materials.append(mat)

    # Subtle blind-embossed 3-ring Token Circles emblem on front wall (no text)
    for rad in (0.19, 0.125, 0.06):
        bpy.ops.mesh.primitive_torus_add(
            major_radius=rad,
            minor_radius=0.009,
            major_segments=48,
            minor_segments=12,
            location=(0.0, -d - 0.002, 0.72),
            rotation=(math.radians(90.0), 0.0, 0.0),
        )
        ring = bpy.context.active_object
        ring.parent = obj
        ring.data.materials.append(mat)
        add_smooth(ring)

    setup_camera_and_lights(theme_name, ortho_scale=2.7, target_z=0.90)


# ------------------ 4. ESPRESSO CUP & SAUCER ------------------
def lathe_mesh(name, profile, segments=64):
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for i in range(segments):
            a = (i / segments) * math.tau
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        r0, r1 = rings[j], rings[j + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    # Cap both ends so lathe center has zero pinhole
    if profile[0][0] <= 0.02:
        bm.faces.new(list(reversed(rings[0])))
    if profile[-1][0] <= 0.02:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    add_smooth(obj)
    return obj


def build_coffee(theme_name):
    glaze = bpy.data.materials.new("BoneGlaze")
    glaze.use_nodes = True
    bsdf = glaze.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.84, 0.80, 0.72, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.22
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.65
        bsdf.inputs["Coat Roughness"].default_value = 0.14

    # Saucer profile
    saucer_prof = [
        (0.01, 0.0),
        (0.55, 0.0),
        (0.62, 0.04),
        (0.96, 0.16),
        (1.02, 0.20),
        (0.98, 0.22),
        (0.56, 0.09),
        (0.42, 0.07),
        (0.01, 0.07),
    ]
    saucer = lathe_mesh("Saucer", saucer_prof)
    saucer.data.materials.append(glaze)

    # Thick-walled Italian espresso cup profile
    cup_prof = [
        (0.01, 0.075),
        (0.34, 0.075),
        (0.39, 0.14),
        (0.49, 0.42),
        (0.56, 0.78),
        (0.565, 0.84),
        (0.51, 0.85),
        (0.48, 0.82),
        (0.42, 0.44),
        (0.30, 0.18),
        (0.01, 0.15),
    ]
    cup = lathe_mesh("EspressoCup", cup_prof)
    cup.data.materials.append(glaze)

    # Ear handle
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.22,
        minor_radius=0.055,
        major_segments=48,
        minor_segments=16,
        location=(0.56, 0.0, 0.52),
        rotation=(math.radians(90.0), 0.0, 0.0),
    )
    handle = bpy.context.active_object
    handle.scale = (1.05, 1.0, 1.18)
    handle.data.materials.append(glaze)
    add_smooth(handle)

    # Rich espresso crema surface
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=0.475, fill_type="TRIFAN", location=(0, 0, 0.74))
    crema = bpy.context.active_object
    cmat = bpy.data.materials.new("Crema")
    cmat.use_nodes = True
    nt = cmat.node_tree
    cbsdf = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 9.0
    n.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.09, 0.04, 0.015, 1.0)
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = (0.36, 0.19, 0.065, 1.0)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], cbsdf.inputs["Base Color"])
    cbsdf.inputs["Roughness"].default_value = 0.18
    crema.data.materials.append(cmat)

    setup_camera_and_lights(theme_name, ortho_scale=2.55, target_z=0.45)


# ------------------ 5. KRAFT GROCERY BAG ------------------
def build_groceries(theme_name):
    bm = bmesh.new()
    # Subdivided upright paper bag with natural crumple + gusset folds
    cols, rows = 28, 22
    w, d, h = 0.56, 0.36, 1.38
    ring_verts = []
    for r in range(rows + 1):
        t = r / rows
        z = t * h
        splay = 1.0 + 0.10 * t
        ring = []
        for c in range(cols):
            u = (c / cols) * 4.0
            if u < 1.0:
                px, py = -w + 2 * w * u, -d
            elif u < 2.0:
                px, py = w, -d + 2 * d * (u - 1.0)
            elif u < 3.0:
                px, py = w - 2 * w * (u - 2.0), d
            else:
                px, py = -w, d - 2 * d * (u - 3.0)
            # Crisp flat kraft panels with subtle inward side gusset fold (no wavy accordion)
            gusset = 1.0 - 0.18 * math.exp(-((py / 0.14) ** 2)) * (1.0 if abs(px) > w * 0.88 else 0.0)
            subtle = 0.006 * math.sin(t * 9.0 + u * 3.2) * (1.0 - abs(2.0 * t - 1.0))
            px = px * splay * gusset + subtle
            py = py * splay + subtle * 0.6
            ring.append(bm.verts.new((px, py, z)))
        ring_verts.append(ring)
    for r in range(rows):
        for c in range(cols):
            nc = (c + 1) % cols
            bm.faces.new((ring_verts[r][c], ring_verts[r][nc], ring_verts[r + 1][nc], ring_verts[r + 1][c]))
    bm.faces.new(list(reversed(ring_verts[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("KraftBag")
    bm.to_mesh(mesh)
    bm.free()
    bag = bpy.data.objects.new("KraftBag", mesh)
    bpy.context.scene.collection.objects.link(bag)
    bag.rotation_euler = Euler((0.0, 0.0, math.radians(-12.0)), "XYZ")
    solid = bag.modifiers.new("Thick", "SOLIDIFY")
    solid.thickness = 0.018
    add_smooth(bag)

    kraft = bpy.data.materials.new("KraftPaper")
    kraft.use_nodes = True
    nt = kraft.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.49, 0.34, 0.19, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 18.0
    n.inputs["Detail"].default_value = 9.0
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.24
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bag.data.materials.append(kraft)

    # Crusty baguette poking out right side (diagonal scoring bump)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1.0)
    bagu = bpy.context.active_object
    bagu.scale = (0.17, 0.15, 0.72)
    bagu.location = Vector((0.24, -0.04, 1.44))
    bagu.rotation_euler = Euler((math.radians(8.0), math.radians(17.0), 0.0), "XYZ")
    bagu.parent = bag
    add_smooth(bagu)
    bmat = bpy.data.materials.new("BaguetteCrust")
    bnt = bmat.node_tree
    bbsdf = bnt.nodes["Principled BSDF"]
    btc = bnt.nodes.new("ShaderNodeTexCoord")
    bn = bnt.nodes.new("ShaderNodeTexNoise")
    bn.inputs["Scale"].default_value = 14.0
    bn.inputs["Detail"].default_value = 8.0
    bnt.links.new(btc.outputs["Object"], bn.inputs["Vector"])
    bramp = bnt.nodes.new("ShaderNodeValToRGB")
    bramp.color_ramp.elements[0].position = 0.25
    bramp.color_ramp.elements[0].color = (0.36, 0.16, 0.04, 1.0)
    bramp.color_ramp.elements[1].position = 0.78
    bramp.color_ramp.elements[1].color = (0.64, 0.39, 0.14, 1.0)
    bnt.links.new(bn.outputs["Fac"], bramp.inputs["Fac"])
    bnt.links.new(bramp.outputs["Color"], bbsdf.inputs["Base Color"])
    bbsdf.inputs["Roughness"].default_value = 0.68
    bbump = bnt.nodes.new("ShaderNodeBump")
    bbump.inputs["Strength"].default_value = 0.35
    bnt.links.new(bn.outputs["Fac"], bbump.inputs["Height"])
    bnt.links.new(bbump.outputs["Normal"], bbsdf.inputs["Normal"])
    bagu.data.materials.append(bmat)

    # Tapered organic leek leaves peeking out left side
    lmat = bpy.data.materials.new("LeekLeaf")
    lmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.13, 0.29, 0.12, 1.0)
    lmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.54
    for i, (lx, ly, tilt_y, tilt_x, h_leaf) in enumerate([(-0.22, 0.02, -16, 8, 0.68), (-0.12, 0.08, -7, -11, 0.56), (-0.31, -0.04, -26, 4, 0.60)]):
        bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.068, radius2=0.018, depth=h_leaf)
        leek = bpy.context.active_object
        leek.scale = (1.30, 0.32, 1.0)
        leek.location = Vector((lx, ly, 1.44))
        leek.rotation_euler = Euler((math.radians(tilt_x), math.radians(tilt_y), math.radians(i * 22)), "XYZ")
        leek.parent = bag
        leek.data.materials.append(lmat)
        add_smooth(leek)

    setup_camera_and_lights(theme_name, ortho_scale=3.05, target_z=1.02)


# ------------------ 6. BRASS APARTMENT KEY & ROUND TAG ------------------
def make_brass_material(name, base_col=(0.74, 0.57, 0.25, 1.0), rough=0.30):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = base_col
    bsdf.inputs["Metallic"].default_value = 0.94
    bsdf.inputs["Roughness"].default_value = rough
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 45.0
    n.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def build_rent(theme_name):
    brass = make_brass_material("PatinaBrass", (0.72, 0.54, 0.22, 1.0), 0.28)
    tag_brass = make_brass_material("TagBrass", (0.64, 0.48, 0.21, 1.0), 0.34)

    # Blank round brass tag lying flat
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.46, depth=0.06, location=(-0.56, 0.05, 0.03))
    tag = bpy.context.active_object
    tag.data.materials.append(tag_brass)
    bev = tag.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.012
    bev.segments = 3
    add_smooth(tag)

    # Split ring linking tag to key
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.18,
        minor_radius=0.024,
        major_segments=48,
        minor_segments=14,
        location=(-0.06, 0.0, 0.06),
        rotation=(math.radians(14.0), math.radians(10.0), 0.0),
    )
    ring = bpy.context.active_object
    ring.data.materials.append(brass)
    add_smooth(ring)

    # Key bow (rounded brass head) + blade + teeth
    key_parent = bpy.data.objects.new("KeyRoot", None)
    bpy.context.scene.collection.objects.link(key_parent)
    key_parent.location = Vector((0.36, -0.02, 0.08))
    key_parent.rotation_euler = Euler((math.radians(6.0), math.radians(-8.0), math.radians(-16.0)), "XYZ")

    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.34, depth=0.075, location=(-0.18, 0.0, 0.0))
    bow = bpy.context.active_object
    bow.scale = (1.12, 0.96, 1.0)
    bow.parent = key_parent
    bow.data.materials.append(brass)
    b1 = bow.modifiers.new("Bevel", "BEVEL")
    b1.width = 0.015
    b1.segments = 3
    add_smooth(bow)

    # Blade shaft
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.48, 0.0, 0.0))
    blade = bpy.context.active_object
    blade.scale = (0.94, 0.16, 0.055)
    blade.parent = key_parent
    blade.data.materials.append(brass)
    b2 = blade.modifiers.new("Bevel", "BEVEL")
    b2.width = 0.008
    b2.segments = 2

    # Key teeth notches along lower edge
    for tx, th in [(0.22, 0.09), (0.38, 0.13), (0.54, 0.08), (0.72, 0.12), (0.86, 0.07)]:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(tx, -0.10, 0.0))
        tooth = bpy.context.active_object
        tooth.scale = (0.11, th, 0.05)
        tooth.parent = key_parent
        tooth.data.materials.append(brass)

    setup_camera_and_lights(theme_name, ortho_scale=2.7, target_z=0.14)


# ------------------ 7. LEANING BRONZE TOKEN (CUSTOM ITEM) ------------------
def build_custom(theme_name):
    bronze = make_brass_material("PatinaBronze", (0.54, 0.34, 0.17, 1.0), 0.34)
    # Struck coin lathe profile standing at 16-degree lean
    prof = [
        (0.01, -0.075),
        (0.56, -0.075),
        (0.60, -0.10),
        (0.68, -0.10),
        (0.72, -0.065),
        (0.72, 0.065),
        (0.68, 0.10),
        (0.60, 0.10),
        (0.56, 0.075),
        (0.01, 0.075),
    ]
    coin = lathe_mesh("CustomToken", prof, segments=64)
    coin.location = Vector((0.0, 0.0, 0.70))
    coin.rotation_euler = Euler((math.radians(74.0), math.radians(-8.0), math.radians(-14.0)), "XYZ")
    coin.data.materials.append(bronze)

    setup_camera_and_lights(theme_name, ortho_scale=2.4, target_z=0.68)


BUILDERS = {
    "bread": (build_bread, 640, 420),
    "cookies": (build_cookies, 640, 420),
    "milk": (build_milk, 640, 560),
    "coffee": (build_coffee, 640, 460),
    "groceries": (build_groceries, 640, 560),
    "rent": (build_rent, 640, 340),
    "custom": (build_custom, 640, 520),
}


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    only = parse_only()
    names = [n for n in BUILDERS if only is None or n in only]

    for name in names:
        builder, w, h = BUILDERS[name]
        for theme_name in ("dark", "light"):
            clear_scene()
            configure_cycles(samples=72, width=w, height=h)
            builder(theme_name)
            out_path = os.path.join(OUT_DIR, f"{name}-{theme_name}.webp")
            bpy.context.scene.render.filepath = out_path
            bpy.ops.render.render(write_still=True)
            kb = os.path.getsize(out_path) / 1024.0
            print(f"[plate] {name}-{theme_name}.webp ({w}x{h}) -> {kb:.1f} kB", flush=True)


if __name__ == "__main__":
    main()
