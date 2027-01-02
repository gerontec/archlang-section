# Opens an IFC file in Bonsai (Blender) and renders it: the whole house, then each storey without what is above it.
import bpy, sys, math
from mathutils import Vector
ifc, out = sys.argv[-2:]
bpy.ops.preferences.addon_enable(module="bl_ext.blender_org.bonsai")
bpy.ops.bim.load_project(filepath=ifc)
COL={"IfcWall":(.80,.77,.71),"IfcSlab":(.45,.45,.45),"IfcRoof":(.42,.20,.14),"IfcCovering":(.62,.50,.36),"IfcDoor":(.33,.17,.07),
"IfcWindow":(.16,.38,.60),"IfcStair":(.50,.30,.14),"IfcFurniture":(.30,.46,.40)}
mats={}
for k,c in COL.items():
    m=bpy.data.materials.new(k); m.use_nodes=True
    b=next(n for n in m.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value=(*c,1); b.inputs["Roughness"].default_value=.8; mats[k]=m
def storey(o):
    while o:
        for c in o.users_collection:
            if c.name.startswith("IfcBuildingStorey/"): return c.name.split("/")[1]
        o=o.parent
parts=[]
for o in list(bpy.data.objects):
    if o.type!="MESH": continue
    k=o.name.split("/")[0]
    if k=="IfcSpace" or k not in COL: o.hide_render=True; continue
    o.data.materials.clear(); o.data.materials.append(mats[k]); parts.append((o,k,storey(o)))
print("STOREYS",{(k,s) for _,k,s in parts})
sc=bpy.context.scene
sc.render.engine="CYCLES"; sc.cycles.samples=64; sc.cycles.use_denoising=True
sc.view_settings.view_transform="Standard"
w=bpy.data.worlds.new("w"); sc.world=w; w.use_nodes=True
bg=next(n for n in w.node_tree.nodes if n.type=="BACKGROUND"); bg.inputs[0].default_value=(1,1,1,1); bg.inputs[1].default_value=.75
sc.render.film_transparent=True; sc.render.image_settings.color_mode="RGBA"
sun=bpy.data.objects.new("sun",bpy.data.lights.new("sun","SUN")); sun.data.energy=2.2; sun.data.angle=.1
sun.rotation_euler=(math.radians(42),0,math.radians(-20)); sc.collection.objects.link(sun)
cam=bpy.data.objects.new("cam",bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera=cam
cam.data.type="ORTHO"; cam.data.ortho_scale=13
def shot(name,show,z,el):
    for o,k,s in parts: o.hide_render=not show(k,s)
    t=Vector((4,-3.5,z)); a=math.radians(-50); e=math.radians(el)
    d=Vector((math.cos(e)*math.cos(a),math.cos(e)*math.sin(a),math.sin(e)))
    cam.location=t+d*40; cam.rotation_euler=(-d).to_track_quat("-Z","Y").to_euler()
    sc.render.resolution_x=960; sc.render.resolution_y=960; sc.render.filepath=f"{out}/{name}.png"; bpy.ops.render.render(write_still=True)
shot("1",lambda k,s:not(k=="IfcSlab" and s=="First floor"),2.8,28)
shot("2",lambda k,s:s=="Ground floor",1.0,52)
shot("3",lambda k,s:s=="First floor" and k!="IfcRoof",3.9,52)
