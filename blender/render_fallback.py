"""Renders the static-tier turntable (public/fallback/frame-00..15.webp + poster.webp) from tronix_drone.blend.
Run: Blender -b blender/tronix_drone.blend -P blender/render_fallback.py -- <out_dir>"""
import bpy, math, sys, os
out = sys.argv[sys.argv.index('--') + 1]
sc = bpy.context.scene
bpy.data.objects['Studio_Floor'].hide_render = True
sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = 640
sc.cycles.samples = 40
sc.render.image_settings.file_format = 'WEBP'
sc.render.image_settings.color_mode = 'RGBA'
sc.render.image_settings.quality = 82
pivot = bpy.data.objects.new('Turntable', None); sc.collection.objects.link(pivot)
for o in list(sc.objects):
    if o.type == 'MESH' and o.name != 'Studio_Floor':
        o.parent = pivot
cam = sc.camera
cam.location = (300, -330, 230)
cam.data.lens = 50
bpy.data.objects['Target'].location = (0, 0, 32)
for i in range(16):
    pivot.rotation_euler = (0, 0, -0.6 + i * math.tau / 16)
    sc.render.filepath = os.path.join(out, f'frame-{i:02d}.webp')
    bpy.ops.render.render(write_still=True)
pivot.rotation_euler = (0, 0, -0.6)
sc.render.filepath = os.path.join(out, 'poster.webp')
bpy.ops.render.render(write_still=True)
