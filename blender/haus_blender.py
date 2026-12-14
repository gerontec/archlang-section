"""Whole house (all storeys, all furniture) + underfloor heating EG in Blender; renders and saves a .blend."""
import json
import bpy
from mathutils import Vector

Z0 = 2.51                      # EG finished floor in the GLB (m)
ZP = Z0 - 0.024 - 0.045        # pipe axis: under 24 mm boards, in the 76 mm screed

bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath="/config/haus.glb")

# Haus Nord: archlang-3d cannot build it joined to the house (slab with open edges, V-GEO-02), so
# its two storeys are separate GLBs placed here, each at its own height (2026-12-14):
# west outer face = haus.arch x -1740, north outer face = haus.arch y -8640 (Blender y +8.64);
# garage floor 680,96 = 0,19 below Haus's EG floor (Eingangspodest 681,15, assumed = EG floor),
# upper floor = garage floor + 2,85 (outside stair 15 x 19,0).
NORD = [("/config/nord_eg.glb", "Haus Nord EG (Garage)", Z0 - 0.19),
        ("/config/nord_og.glb", "Haus Nord OG", Z0 - 0.19 + 2.85)]
for path, label, zf in NORD:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    # the GLB keeps the module's plan coordinates (mm -> m, y up = north, floor at z 0)
    dx, dy, dz = -1.74, 8.64, zf
    col = bpy.data.collections.new(label)
    bpy.context.scene.collection.children.link(col)
    for o in new:
        if o.parent is None:
            o.location += Vector((dx, dy, dz))
        for c in list(o.users_collection):
            c.objects.unlink(o)
        col.objects.link(o)
    print(label, "objects", len(new), "shift %.3f %.3f %.3f" % (dx, dy, dz))


def top(o):
    while o.parent:
        o = o.parent
    return o.name


def mat(name, rgb):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1.0)
    return m


# --- underfloor heating EG: its own collection ---
fbh = bpy.data.collections.new("FBH EG")
bpy.context.scene.collection.children.link(fbh)
M = {"supply": mat("FBH Vorlauf", (0.95, 0.08, 0.05)), "return": mat("FBH Rücklauf", (0.05, 0.35, 1.0)),
     "hkv": mat("HKV", (0.95, 0.45, 0.05))}
d = json.load(open("/config/fbh_L0.json"))
for c in d["circuits"]:
    for kind, label in (("supply", "Vorlauf"), ("return", "Rücklauf")):
        cv = bpy.data.curves.new(f"HK {c['hk']} {label}", "CURVE")
        cv.dimensions = "3D"
        cv.bevel_depth = c["pipe_mm"] / 2000
        cv.bevel_resolution = 2
        for p in c["pipes"]:
            if p["kind"] != kind:
                continue
            sp = cv.splines.new("POLY")
            sp.points.add(len(p["points"]) - 1)
            for i, (x, y) in enumerate(p["points"]):
                sp.points[i].co = (x / 1000, -y / 1000, ZP, 1)
        ob = bpy.data.objects.new(f"HK {c['hk']} {c['name']} {label}", cv)
        ob.data.materials.append(M[kind])
        fbh.objects.link(ob)
# screed plane just under the pipes (hidden under the EG floor; in the heating views it hides the basement)
me = bpy.data.meshes.new("Estrich EG")
zs = ZP - max(c["pipe_mm"] for c in d["circuits"]) / 2000 - 0.003
me.from_pydata([(0.14, -0.14, zs), (8.77, -0.14, zs), (8.77, -12.86, zs), (0.14, -12.86, zs)], [], [(0, 1, 2, 3)])
me.materials.append(mat("Estrich", (0.90, 0.89, 0.86)))
fbh.objects.link(bpy.data.objects.new("Estrich EG (Ebene der Rohre)", me))
for m in d["manifolds"]:
    x0, y0, x1, y1 = m["rect"]
    v = [(x / 1000, -y / 1000, z) for x in (x0, x1) for y in (y0, y1) for z in (Z0 + 0.05, Z0 + 0.85)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me = bpy.data.meshes.new("HKV")
    me.from_pydata(v, [], f)
    me.materials.append(M["hkv"])
    ob = bpy.data.objects.new("HKV Fußbodenheizung (darüber Elektroverteiler)", me)
    fbh.objects.link(ob)

# --- groups for the views ---
upper = [o for o in bpy.data.objects if top(o) not in ("level:L0", "level:L-1") and o.users_collection[0] is not fbh and o.users_collection[0].name != "Haus Nord EG (Garage)"]
eg_floor = [o for o in bpy.data.objects if top(o) == "level:L0" and o.name.split(":")[0] in ("floor", "slab")]
print("objects", len(bpy.data.objects), "upper", len(upper), "eg floor", len(eg_floor))

scene = bpy.context.scene
w = bpy.data.worlds.get("White") or bpy.data.worlds.new("White")
w.color = (1, 1, 1)
scene.world = w
scene.render.engine = "BLENDER_WORKBENCH"
sh = scene.display.shading
sh.light, sh.color_type = "STUDIO", "MATERIAL"
sh.show_cavity, sh.show_object_outline = True, True
scene.display.shadow_focus = 0.6
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "Standard"
cd = bpy.data.cameras.new("Kamera")
cam = bpy.data.objects.new("Kamera", cd)
scene.collection.objects.link(cam)
scene.camera = cam
cd.clip_start = 0.05


def show(objs, on):
    for o in objs:
        o.hide_render = not on
        o.hide_set(not on)


# --- archway Stube | living room: ArchLang draws a full-height rectangular opening, so the
# arch is added here (segmental arch, crown 2.14 m = ceiling - 20 cm, owner 2026-12-14)
import math
AX0, AX1, AY0, AY1 = 0.945, 2.745, -8.835, -8.985   # plan x 945-2745, wall y 8835-8985
A_TOP = 2.34; A_CROWN = A_TOP - 0.20; A_SPRING = A_CROWN - 0.25   # owner: ceiling to crown 20 cm; rise ASSUMED 25 cm
half, rise = (AX1 - AX0) / 2, A_CROWN - A_SPRING
R = (half * half + rise * rise) / (2 * rise)            # radius of the segment through springs + crown
cx, cz = (AX0 + AX1) / 2, A_CROWN - R
N = 48
xs = [AX0 + (AX1 - AX0) * i / N for i in range(N + 1)]
zs = [cz + math.sqrt(max(R * R - (x - cx) ** 2, 0)) for x in xs]
verts, faces = [], []
for y in (AY0, AY1):
    for x, z in zip(xs, zs):
        verts += [(x, y, Z0 + z), (x, y, Z0 + A_TOP)]
off = 2 * (N + 1)
for i in range(N):
    a, b = 2 * i, 2 * (i + 1)
    faces += [(a, b, b + 1, a + 1), (off + a, off + a + 1, off + b + 1, off + b),   # both wall faces
              (a, b, off + b, off + a)]                                              # intrados
faces += [(0, 1, off + 1, off), (2 * N, off + 2 * N, off + 2 * N + 1, 2 * N + 1)]   # ends at the jambs
me = bpy.data.meshes.new("Torbogen")
me.from_pydata(verts, [], faces)
wall_mat = next((m for o in bpy.data.objects if o.name.startswith("wall:") and o.type == "MESH"
                 for m in o.data.materials if m), None)
if wall_mat:
    me.materials.append(wall_mat)
ob = bpy.data.objects.new("wall:Torbogen Stube-Wohnzimmer (Stichbogen 1800)", me)
bpy.context.scene.collection.objects.link(ob)
print("archway radius %.3f m" % R)

VIEWS = [
    # name, upper storeys shown, EG floor shown, camera
    ("haus_1_aussen_suedwest", True, True, dict(loc=(-10.0, -24.0, 12.0), at=(4.4, -6.5, 3.2), lens=40)),
    ("haus_2_aussen_nordost", True, True, dict(loc=(19.0, 9.0, 11.0), at=(4.4, -6.5, 3.2), lens=40)),
    ("haus_3_eg_moebel", False, True, dict(loc=(-6.0, -20.0, Z0 + 11.0), at=(4.4, -6.6, Z0), lens=38)),
    ("haus_4_eg_fbh_unter_moebeln", False, False, dict(loc=(-6.0, -20.0, Z0 + 11.0), at=(4.4, -6.6, Z0), lens=38)),
    ("haus_5_eg_draufsicht_fbh", False, False, dict(loc=(4.455, -6.5, Z0 + 30), rot=(0, 0, 0), ortho=14.2)),
    ("haus_6_wohnzimmer_innen", False, True, dict(loc=(0.55, -12.45, Z0 + 1.65), at=(3.6, -9.4, Z0 + 0.7), lens=18)),
    ("haus_8_torbogen", False, True, dict(loc=(2.75, -11.6, Z0 + 1.55), at=(1.845, -8.9, Z0 + 1.45), lens=22)),
    ("haus_7_kueche_haengeschraenke", False, True, dict(loc=(3.30, -5.0, Z0 + 1.6), at=(0.0, -4.3, Z0 + 1.2), lens=16)),
]
for name, up, floor, v in VIEWS:
    show(upper, up)
    show(eg_floor, floor)
    cam.location = Vector(v["loc"])
    if "rot" in v:
        cam.rotation_euler = v["rot"]
    else:
        cam.rotation_euler = (Vector(v["at"]) - cam.location).to_track_quat("-Z", "Y").to_euler()
    if "ortho" in v:
        cd.type, cd.ortho_scale = "ORTHO", v["ortho"]
        scene.render.resolution_x, scene.render.resolution_y = 1100, 1600
        sh.show_shadows = False
    else:
        cd.type, cd.lens = "PERSP", v["lens"]
        scene.render.resolution_x, scene.render.resolution_y = 1600, 1100
        sh.show_shadows = True
    scene.render.filepath = f"/config/views/{name}.png"
    bpy.ops.render.render(write_still=True)
    print("rendered", name)

# leave everything visible, camera on the EG view, and save
show(upper, True)
show(eg_floor, True)
bpy.ops.wm.save_as_mainfile(filepath="/config/haus_fbh.blend")
print("saved /config/haus_fbh.blend")

# view cameras for interactive use (collection "Ansichten"), saves the file again
exec(open("/config/site_blender.py").read())
exec(open("/config/cams.py").read())
