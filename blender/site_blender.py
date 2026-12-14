# Surveyor's terrain (DGM Urgelände) + public DGM1 around it, contours, parcel lines, building outlines -> collection "Gelände (Vermessung)".
import bpy, json
d = json.load(open("/config/site.json"))
Z0 = 2.51
old = bpy.data.collections.get("Gelände (Vermessung)")
if old:
    for o in list(old.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(old)
col = bpy.data.collections.new("Gelände (Vermessung)")
bpy.context.scene.collection.children.link(col)

def mat(name, rgb, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, alpha)
    return m

me = bpy.data.meshes.new("Gelände DGM")
me.from_pydata([tuple(v) for v in d["terrain"]["verts"]], [], [tuple(f) for f in d["terrain"]["faces"]])
me.validate(); me.update()
for p in me.polygons:
    if p.normal.z < 0:
        p.flip()
me.materials.append(mat("Gelände", (0.55, 0.66, 0.42)))
col.objects.link(bpy.data.objects.new("Gelände DGM (Urgelände, Vermesser)", me))

def curve(name, polys, rgb, bevel, z=None, cyclic=False):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = bevel
    for pts in polys:
        sp = cu.splines.new("POLY"); sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (p[0], p[1], (p[2] if p[2] is not None else z) + 0.01, 1)
        sp.use_cyclic_u = cyclic
    cu.materials.append(mat(name, rgb))
    col.objects.link(bpy.data.objects.new(name, cu))

curve("Höhenlinien", [c["pts"] for c in d["contours"] if not c["major"]], (0.35, 0.28, 0.18), 0.012)
curve("Höhenlinien Haupt", [c["pts"] for c in d["contours"] if c["major"]], (0.25, 0.18, 0.10), 0.025)
ground = Z0 - 0.20
import os
if os.path.exists("/config/dgm.json"):
    # public DGM1 (LDBV Bayern, 1 m grid, CC BY 4.0) around the survey; cells under the survey are left out
    g = json.load(open("/config/dgm.json"))
    me = bpy.data.meshes.new("Gelände DGM1")
    me.from_pydata([tuple(v) for v in g["verts"]], [], [tuple(f) for f in g["faces"]])
    me.validate(); me.update()
    for p in me.polygons:
        if p.normal.z < 0:
            p.flip()
    me.materials.append(mat("Gelände DGM1", (0.62, 0.68, 0.50)))
    o = bpy.data.objects.new("Gelände DGM1 (LDBV Bayern, 1 m, CC BY 4.0)", me)
    col.objects.link(o)
    for poly in o.data.polygons:
        poly.use_smooth = True
    if g.get("stream"):
        # stream west of the plot, traced in the DGM1 (bach2json.py): a 2.4 m water ribbon at the
        # traced level; the banks of the channel hide its edges
        import math
        sp = g["stream"]; vs, fs = [], []
        for i, (x, y, z) in enumerate(sp):
            a0, a1 = sp[max(i - 2, 0)], sp[min(i + 2, len(sp) - 1)]
            dx, dy = a1[0] - a0[0], a1[1] - a0[1]; n = math.hypot(dx, dy) or 1
            nx, ny = -dy / n * 1.2, dx / n * 1.2
            vs += [(x + nx, y + ny, z), (x - nx, y - ny, z)]
            if i:
                fs.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i))
        wm = bpy.data.meshes.new("Bach"); wm.from_pydata(vs, [], fs); wm.update()
        for p in wm.polygons:
            if p.normal.z < 0:
                p.flip()
        w = mat("Wasser", (0.16, 0.38, 0.62)); w.roughness = 0.08; w.metallic = 0.0
        if w.node_tree is None:
            w.use_nodes = True
        b = w.node_tree.nodes.get("Principled BSDF")
        if b:
            b.inputs["Base Color"].default_value = (0.10, 0.28, 0.48, 1)
            b.inputs["Roughness"].default_value = 0.05
        wm.materials.append(w)
        col.objects.link(bpy.data.objects.new("Bach (aus DGM1 abgeleitet)", wm))
    if g.get("contours"):
        # contours computed from the DGM1 (0.5 m, major every metre), lighter than the surveyor's
        # lifted 0.2 m: traced on the smoothed raster, the unsmoothed mesh would hide them on steep ground
        up = lambda cs: [[(x, y, z + 0.2) for x, y, z in c["pts"]] for c in cs]
        curve("Höhenlinien DGM1 0,5 m", up(c for c in g["contours"] if not c["major"]), (0.45, 0.38, 0.27), 0.015)
        curve("Höhenlinien DGM1 1 m", up(c for c in g["contours"] if c["major"]), (0.32, 0.24, 0.14), 0.03)
    # parcel and building lines lie on the DGM1, 5 cm above it
    curve("Flurstücksgrenzen", [[(x, y, z + 0.04) for x, y, z in p] for p in g["parcels"]], (0.80, 0.10, 0.10), 0.05)
    curve("Gebäude Kataster", [[(x, y, z + 0.04) for x, y, z in p] for p in g["buildings"]], (0.15, 0.15, 0.15), 0.05)
else:
    curve("Flurstücksgrenzen", d["parcels"], (0.80, 0.10, 0.10), 0.03, z=ground)
    curve("Gebäude Kataster", d["buildings"], (0.15, 0.15, 0.15), 0.03, z=ground, cyclic=True)
curve("Stützmauer", d["walls"], (0.45, 0.45, 0.45), 0.08)
print("site: terrain faces", len(d["terrain"]["faces"]), "rotation", d["rotation_deg"], "residuals", d["fit_residuals_m"])
