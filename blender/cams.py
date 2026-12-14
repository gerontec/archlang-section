# One camera per render view in collection "Ansichten" (select it, Ctrl+Num0 = look through it).
import bpy
from mathutils import Vector
Z0 = 2.51
CAMS = [
    # orthographic plans at a true scale on A4 portrait (2480 x 3508 px = 300 dpi): the camera's
    # ortho_scale is the paper's long side in m times the scale (0,297 m x 1000 = 297 m)
    ("9 Bach West", dict(loc=(-30.0, -30.0, 9.0), at=(-12.0, 0.0, 1.0), lens=32)),
    ("0 Lageplan 1:1000 (A4 hoch)", dict(loc=(10.2, 15.4, 150.0), rot=(0, 0, 0), ortho=297.0)),
    ("0 Lageplan 1:500 (A4 hoch)", dict(loc=(3.6, 0.0, 150.0), rot=(0, 0, 0), ortho=148.5)),
    ("1 Außen Südwest", dict(loc=(-10.0, -24.0, 12.0), at=(4.4, -6.5, 3.2), lens=40)),
    ("2 Außen Nordost", dict(loc=(19.0, 9.0, 11.0), at=(4.4, -6.5, 3.2), lens=40)),
    ("3 EG von oben schräg", dict(loc=(-6.0, -20.0, Z0 + 11.0), at=(4.4, -6.6, Z0), lens=38)),
    ("4 EG Draufsicht", dict(loc=(4.455, -6.5, Z0 + 30), rot=(0, 0, 0), ortho=14.2)),
    ("5 Küche EG", dict(loc=(3.30, -5.0, Z0 + 1.6), at=(0.0, -4.3, Z0 + 1.2), lens=16)),
    ("6 Wohnzimmer", dict(loc=(0.55, -12.45, Z0 + 1.65), at=(3.6, -9.4, Z0 + 0.7), lens=18)),
    ("8 Osthang mit Gelände", dict(loc=(-14.0, 22.0, 16.0), at=(6.0, 3.0, 3.0), lens=30)),
    ("7 Torbogen", dict(loc=(2.75, -11.6, Z0 + 1.55), at=(1.845, -8.9, Z0 + 1.45), lens=22)),
]
col = bpy.data.collections.get("Ansichten") or bpy.data.collections.new("Ansichten")
if col.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(col)
for o in list(col.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for name, v in CAMS:
    cd = bpy.data.cameras.new(name)
    if "ortho" in v:
        cd.type, cd.ortho_scale = "ORTHO", v["ortho"]
    else:
        cd.lens = v["lens"]
    cd.clip_start, cd.clip_end = 0.05, 400
    cd.sensor_fit = "VERTICAL" if "A4 hoch" in name else "AUTO"
    ob = bpy.data.objects.new(name, cd)
    ob.location = Vector(v["loc"])
    ob.rotation_euler = v["rot"] if "rot" in v else (Vector(v["at"]) - ob.location).to_track_quat("-Z", "Y").to_euler()
    col.objects.link(ob)
sc = bpy.context.scene
sc.camera = bpy.data.objects["0 Lageplan 1:1000 (A4 hoch)"]
sc.render.resolution_x, sc.render.resolution_y = 2480, 3508
for o in bpy.data.objects:            # show everything again for interactive use
    o.hide_render = False
    o.hide_set(False) if o.name in bpy.context.view_layer.objects else None
# open the file looking through the 1:1000 camera (Num 0 returns there; Pos1 frames all 230 m)
for win in bpy.context.window_manager.windows:
    for area in win.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.shading.type = "SOLID"
bpy.ops.wm.save_mainfile(filepath="/config/haus_fbh.blend")
print("cameras:", [o.name for o in col.objects])
