"""Tronix3D concept drone: a 3D-printed tactical FPV quadcopter (original design).

Run:  Blender -b -P blender/build_drone.py -- <out_dir> <preview_png>
Units: 1 Blender unit = 1 mm (scene scale_length 0.001). Z up, front = -Y, origin at ground centre.
Objects are separate and named for the website's exploded view.
"""
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Euler, Matrix

random.seed(7)
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else os.path.dirname(__file__)
PREVIEW = argv[1] if len(argv) > 1 else os.path.join(OUT, 'preview.png')

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.unit_settings.system = 'METRIC'
sc.unit_settings.scale_length = 0.001
sc.unit_settings.length_unit = 'MILLIMETERS'

# ------------------------------------------------------------------ helpers
def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o

def apply_mods(o):
    activate(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

def join(objs, name):
    objs = [o for o in objs if o]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    o.data.name = name
    return o

def setmat(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    return o

def cyl(r, h, loc, verts=32, rot=(0, 0, 0), m=None, name='cyl'):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    if m: setmat(o, m)
    return o

def box(size, loc, rot=(0, 0, 0), bevel=0.0, segs=3, m=None, name='box'):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    activate(o)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        b = o.modifiers.new('bv', 'BEVEL'); b.width = bevel; b.segments = segs; b.limit_method = 'ANGLE'
        apply_mods(o)
    o.name = name
    if m: setmat(o, m)
    return o

def cyl_between(a, b, r, verts=32, m=None, name='cb'):
    a, b = Vector(a), Vector(b)
    d = b - a
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_euler()
    return cyl(r, d.length, (a + b) / 2, verts=verts, rot=rot, m=m, name=name)

def boolean(o, cutter, op='DIFFERENCE', keep=False):
    md = o.modifiers.new('bo', 'BOOLEAN'); md.operation = op; md.object = cutter; md.solver = 'EXACT'
    apply_mods(o)
    if not keep:
        bpy.data.objects.remove(cutter, do_unlink=True)
    return o

def remesh(o, voxel, smooth=2, target=None):
    r = o.modifiers.new('rm', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.adaptivity = 0
    apply_mods(o)
    if smooth:
        s = o.modifiers.new('sm', 'SMOOTH'); s.factor = 0.5; s.iterations = smooth
        apply_mods(o)
    if target and tris(o) > target:
        d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = target / tris(o)
        apply_mods(o)
    return o

def smooth_by_angle(o, deg=38):
    activate(o)
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))
    except Exception:
        bpy.ops.object.shade_smooth()

class Skel:
    """Vertex/edge graph turned into organic tubes with the Skin modifier."""
    def __init__(s):
        s.v, s.r, s.e = [], [], []
    def p(s, co, r):
        s.v.append(tuple(co)); s.r.append(r); return len(s.v) - 1
    def line(s, ia, ib, step=6.0):
        a, b = Vector(s.v[ia]), Vector(s.v[ib])
        n = max(1, int((b - a).length / step))
        prev = ia
        for k in range(1, n):
            t = k / n
            i = s.p(a.lerp(b, t), s.r[ia] + (s.r[ib] - s.r[ia]) * t)
            s.e.append((prev, i)); prev = i
        s.e.append((prev, ib))
    def chain(s, ids, step=6.0):
        for a, b in zip(ids, ids[1:]):
            s.line(a, b, step)
    def build(s, name, subdiv=None, seg=14):
        """Union of spheres (nodes) and tapered cones (edges); always voxel-remeshed afterwards."""
        bm = bmesh.new()
        for co, r in zip(s.v, s.r):
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r, matrix=Matrix.Translation(co))
        for a, b in s.e:
            A, B = Vector(s.v[a]), Vector(s.v[b])
            d = B - A
            if d.length < 1e-6:
                continue
            rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
            bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=s.r[a], radius2=s.r[b],
                                  depth=d.length, matrix=Matrix.Translation((A + B) / 2) @ rot)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
        return o

# ------------------------------------------------------------------ materials
def mat(name, color, metal=0.0, rough=0.5, alpha=1.0, trans=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        if hasattr(m, 'surface_render_method'): m.surface_render_method = 'BLENDED'
        if hasattr(m, 'blend_method'): m.blend_method = 'BLEND'
    if trans:
        b.inputs['Transmission Weight'].default_value = trans
    return m

def add_layer_lines(m, pitch=0.3, strength=0.12):
    """Faint horizontal additive layer lines (bump from object-space Z)."""
    nt = m.node_tree; n = nt.nodes; l = nt.links
    bsdf = n['Principled BSDF']
    tc = n.new('ShaderNodeTexCoord'); sep = n.new('ShaderNodeSeparateXYZ')
    mul = n.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 1 / pitch
    fr = n.new('ShaderNodeMath'); fr.operation = 'PINGPONG'; fr.inputs[1].default_value = 0.5
    noise = n.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 0.6
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = strength; bump.inputs['Distance'].default_value = 0.05
    rmix = n.new('ShaderNodeMapRange'); rmix.inputs['To Min'].default_value = bsdf.inputs['Roughness'].default_value - 0.06
    rmix.inputs['To Max'].default_value = bsdf.inputs['Roughness'].default_value + 0.08
    l.new(tc.outputs['Object'], sep.inputs[0]); l.new(sep.outputs['Z'], mul.inputs[0]); l.new(mul.outputs[0], fr.inputs[0])
    l.new(fr.outputs[0], bump.inputs['Height']); l.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    l.new(tc.outputs['Object'], noise.inputs['Vector']); l.new(noise.outputs['Fac'], rmix.inputs['Value'])
    l.new(rmix.outputs[0], bsdf.inputs['Roughness'])
    return m

M = {
    'ti': add_layer_lines(mat('Ti64_Printed', (0.46, 0.47, 0.49), 1.0, 0.42)),
    'lattice': add_layer_lines(mat('Ti64_Lattice', (0.52, 0.53, 0.55), 1.0, 0.36), 0.25, 0.08),
    'machined': mat('Ti64_Machined', (0.78, 0.79, 0.80), 1.0, 0.12),
    'anod': mat('Black_Anodized', (0.018, 0.019, 0.021), 0.85, 0.32),
    'copper': mat('Copper_Winding', (0.95, 0.47, 0.25), 1.0, 0.28),
    'steel': mat('Steel', (0.62, 0.63, 0.64), 1.0, 0.22),
    'darksteel': mat('Steel_BlackOxide', (0.04, 0.04, 0.045), 0.9, 0.35),
    'gold': mat('Gold_Contacts', (1.0, 0.72, 0.32), 1.0, 0.22),
    'pcb': mat('PCB_Green', (0.015, 0.16, 0.06), 0.0, 0.38),
    'chip': mat('IC_Black', (0.012, 0.012, 0.014), 0.0, 0.45),
    'cap': mat('Capacitor_Tan', (0.45, 0.3, 0.14), 0.0, 0.5),
    'prop': mat('Prop_SmokedPC', (0.05, 0.055, 0.06), 0.0, 0.12, alpha=0.82, trans=0.35),
    'wrap': mat('LiPo_Wrap', (0.02, 0.02, 0.022), 0.0, 0.72),
    'label': mat('LiPo_Label', (0.08, 0.085, 0.09), 0.2, 0.45),
    'strap': mat('Nylon_Strap', (0.03, 0.03, 0.035), 0.0, 0.92),
    'red': mat('Silicone_Red', (0.55, 0.02, 0.015), 0.0, 0.45),
    'black': mat('Silicone_Black', (0.015, 0.015, 0.015), 0.0, 0.45),
    'yellow': mat('XT60_Yellow', (0.85, 0.55, 0.03), 0.0, 0.42),
    'glass': mat('Lens_Glass', (0.01, 0.012, 0.02), 0.3, 0.04),
    'plastic': mat('Black_Plastic', (0.025, 0.025, 0.028), 0.0, 0.55),
}

# ------------------------------------------------------------------ layout
MOTOR_D = 220.0
MR = MOTOR_D / 2 / math.sqrt(2)                         # 77.8 mm on each axis
MOTORS = {'FL': (MR, -MR), 'FR': (-MR, -MR), 'BL': (MR, MR), 'BR': (-MR, MR)}  # front = -Y, left = +X
PAD_Z, PAD_R, PAD_H = 13.0, 15.0, 4.0
PAD_TOP = PAD_Z + PAD_H / 2
BODY_X, BODY_Y = 24.0, 34.0
Z_BOT, Z_MID, Z_TOP = 5.0, PAD_Z, 30.0

# ------------------------------------------------------------------ 1. printed unibody frame
sk = Skel()
corner = {}
for sx in (-1, 1):
    for sy in (-1, 1):
        b = sk.p((sx * BODY_X, sy * BODY_Y, Z_BOT), 3.4)
        m_ = sk.p((sx * BODY_X, sy * BODY_Y, Z_MID), 6.4)
        t = sk.p((sx * BODY_X, sy * BODY_Y, Z_TOP), 3.2)
        sk.chain([b, m_, t], 4)
        foot = sk.p((sx * (BODY_X + 2), sy * (BODY_Y + 3), 2.6), 2.6)
        sk.line(b, foot, 4)
        corner[(sx, sy)] = (b, m_, t)
# bottom + top rings
for z_i, r in ((0, 2.8), (2, 2.6)):
    ring = [corner[(-1, -1)][z_i], corner[(1, -1)][z_i], corner[(1, 1)][z_i], corner[(-1, 1)][z_i], corner[(-1, -1)][z_i]]
    sk.chain(ring)
# battery rails on top
for sx in (-1, 1):
    f = sk.p((sx * 12, -BODY_Y, Z_TOP), 2.8); r_ = sk.p((sx * 12, BODY_Y, Z_TOP), 2.8)
    sk.line(f, r_)
    sk.line(corner[(sx, -1)][2], f); sk.line(corner[(sx, 1)][2], r_)
# side braces (long sides), one diagonal per panel leaves windows onto the stack
for sx in (-1, 1):
    mid_b = sk.p((sx * BODY_X, 0, Z_BOT), 2.4); mid_t = sk.p((sx * BODY_X, 0, Z_TOP), 2.2)
    sk.line(corner[(sx, -1)][1], mid_t); sk.line(mid_b, corner[(sx, 1)][1]); sk.line(mid_b, mid_t)

beam_pts = {}
for key, (mx, my) in MOTORS.items():
    sx, sy = (1 if mx > 0 else -1), (1 if my > 0 else -1)
    cb, cm, ct = corner[(sx, sy)]
    root = Vector((sx * BODY_X, sy * BODY_Y, 0))
    tip = Vector((mx, my, 0))
    d = (tip - root); L = d.length; d.normalize(); n = Vector((-d.y, d.x, 0))
    P_top = sk.p((mx, my, PAD_Z), 5.0)
    P_bot = sk.p((mx, my, PAD_Z - 3.5), 3.0)
    # main beam (tapers toward the motor)
    ts = [0.25, 0.5, 0.78]
    bp = [sk.p(root + d * L * t + Vector((0, 0, Z_MID)), 6.4 - 1.6 * t) for t in ts]
    sk.chain([cm] + bp + [P_top], 5)
    beam_pts[key] = (root + Vector((0, 0, Z_MID)), tip + Vector((0, 0, PAD_Z)), d, n, L)
    # forked lower rails: split, then rejoin under the motor pad
    for side in (1, -1):
        f1 = sk.p(root + d * L * 0.36 + n * 7.5 * side + Vector((0, 0, 5.5)), 3.1)
        f2 = sk.p(root + d * L * 0.72 + n * 5.0 * side + Vector((0, 0, 7.5)), 2.5)
        sk.chain([cb, f1, f2, P_bot], 5)
        # webs between beam and rails
        sk.line(bp[0] if side > 0 else bp[1], f1, 4)
        sk.line(bp[1] if side > 0 else bp[2], f2, 4)
        f2_ = f2
    sk.line(P_top, P_bot, 2)

frame_skin = sk.build('frame_skin', subdiv=1)
pads = [cyl(PAD_R, PAD_H, (mx, my, PAD_Z), 64, name='pad') for mx, my in MOTORS.values()]
tray = box((BODY_X * 2 + 4, BODY_Y * 2 + 4, 2.6), (0, 0, Z_BOT - 0.6), bevel=1.2, name='tray')
body = join([frame_skin, tray] + pads, 'Body_Printed_Frame')
print('frame raw tris', tris(body))
remesh(body, 0.4, smooth=4, target=75000)
print('frame remeshed tris', tris(body))

# Motor bolt pattern (16x16 M3) + centre bore through each pad
cutters = []
for mx, my in MOTORS.values():
    cutters.append(cyl(4.6, 14, (mx, my, PAD_Z), 32))
    for a in range(4):
        ang = math.pi / 4 + a * math.pi / 2
        cutters.append(cyl(1.65, 14, (mx + math.cos(ang) * 8 * math.sqrt(2), my + math.sin(ang) * 8 * math.sqrt(2), PAD_Z), 20))
boolean(body, join(cutters, 'pad_cut'))

# Front-left arm cut-away: hollow the beam, open the top, reveal lattice + wiring channel
a0, a1, d, n, L = beam_pts['FL']
seg0, seg1 = a0.lerp(a1, 0.3), a0.lerp(a1, 0.74)
c0, c1 = a0.lerp(a1, 0.35), a0.lerp(a1, 0.69)
void = cyl_between(seg0, seg1, 3.9, 48)
boolean(body, void)
ang = math.atan2(d.y, d.x)
cut = box(((c1 - c0).length, 18, 12), ((c0 + c1) / 2 + Vector((0, 0, 6.0))), rot=(0, 0, ang))
boolean(body, cut)

# lattice (octet-style strut grid) clipped to the void, below the cut plane
lk = Skel()
grid = {}
step = 2.4
nu = int((seg1 - seg0).length / step) + 1
offs = [-3.6, -1.2, 1.2, 3.6]
for i in range(nu):
    for j, v in enumerate(offs):
        for k, w in enumerate(offs):
            co = seg0 + d * (i * step) + n * v + Vector((0, 0, w))
            grid[(i, j, k)] = lk.p(co, 0.42)
for (i, j, k), idx in grid.items():
    for di, dj, dk in ((1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 1), (1, -1, 1)):
        o_ = grid.get((i + di, j + dj, k + dk))
        if o_ is not None:
            lk.e.append((idx, o_))
lattice = lk.build('lattice', subdiv=0)
remesh(lattice, 0.16, smooth=1, target=22000)
boolean(lattice, cyl_between(seg0 + d * 0.3, seg1 - d * 0.3, 3.75, 48), 'INTERSECT')
boolean(lattice, box((80, 80, 20), (seg0 + seg1) / 2 + Vector((0, 0, -10 + 0.4))), 'INTERSECT')
chan_axis0, chan_axis1 = seg0 + Vector((0, 0, -1.9)), seg1 + Vector((0, 0, -1.9))
boolean(lattice, cyl_between(chan_axis0, chan_axis1, 1.75, 32))
setmat(lattice, M['lattice'])
tube = cyl_between(chan_axis0 + d * 0.5, chan_axis1 - d * 0.5, 1.55, 32)
boolean(tube, cyl_between(chan_axis0 - d, chan_axis1 + d, 1.1, 32))
setmat(tube, M['ti'])
wires = []
for (v, w), mm in (((-0.45, -0.25), 'red'), ((0.45, -0.25), 'black'), ((0.0, 0.45), 'yellow')):
    off = n * v + Vector((0, 0, w))
    wires.append(cyl_between(chan_axis0 + off + d * 0.2, chan_axis1 + off - d * 0.2, 0.36, 12, m=M[mm]))

setmat(body, M['ti'])
body.data.materials.append(M['machined'])
for p in body.data.polygons:
    c = p.center
    if p.normal.z > 0.93 and c.z > PAD_TOP - 0.7 and min((Vector((mx, my)) - c.xy).length for mx, my in MOTORS.values()) < PAD_R + 0.2:
        p.material_index = 1
body = join([body, lattice, tube] + wires, 'Body_Printed_Frame')
smooth_by_angle(body, 36)

# ------------------------------------------------------------------ 2. motors (2207-style)
def make_motor(name, x, y):
    z0 = PAD_TOP
    parts = []
    parts.append(cyl(13.5, 3.0, (0, 0, z0 + 1.5), 64, m=M['anod']))           # base
    parts.append(cyl(10.6, 7.5, (0, 0, z0 + 7.0), 48, m=M['darksteel']))      # stator core
    for k in range(12):                                                       # copper windings
        a = k * math.tau / 12
        parts.append(box((3.4, 4.2, 7.0), (math.cos(a) * 9.6, math.sin(a) * 9.6, z0 + 7.0), rot=(0, 0, a), bevel=0.8, segs=2, m=M['copper']))
    bell = cyl(14.0, 12.0, (0, 0, z0 + 9.0), 72)
    bv = bell.modifiers.new('bv', 'BEVEL'); bv.width = 0.8; bv.segments = 3; bv.limit_method = 'ANGLE'; apply_mods(bell)
    boolean(bell, cyl(13.0, 11.6, (0, 0, z0 + 8.4), 72))
    vc = []
    for k in range(6):
        a = k * math.tau / 6 + 0.26
        vc.append(box((5.0, 2.6, 6.5), (math.cos(a) * 14, math.sin(a) * 14, z0 + 8.0), rot=(0, 0, a + math.pi / 2), bevel=1.0, segs=2))
        vc.append(box((5.5, 2.4, 4.0), (math.cos(a) * 8.2, math.sin(a) * 8.2, z0 + 15.0), rot=(0, 0, a), bevel=1.0, segs=2))
    boolean(bell, join(vc, 'vents'))
    setmat(bell, M['anod']); parts.append(bell)
    parts.append(cyl(14.06, 1.0, (0, 0, z0 + 14.2), 72, m=M['machined']))     # machined lip
    parts.append(cyl(2.5, 9.0, (0, 0, z0 + 18.5), 24, m=M['steel']))           # shaft
    parts.append(cyl(4.2, 3.6, (0, 0, z0 + 22.5), 6, m=M['steel']))            # prop nut
    parts.append(cyl(3.2, 1.2, (0, 0, z0 + 24.9), 24, m=M['steel']))
    o = join(parts, name)
    smooth_by_angle(o, 32)
    o.location = (x, y, 0)
    return o

motors = [make_motor('Motor_' + k, *v) for k, v in MOTORS.items()]

# ------------------------------------------------------------------ 3. props (5" 3-blade)
def make_prop(name, x, y, spin):
    bm = bmesh.new()
    R, r0, NS, NR, PITCH = 63.5, 6.0, 18, 16, 110.0
    blade_rings = []
    for i in range(NS + 1):
        t = i / NS
        r = r0 + (R - r0) * t
        chord = (7.0 + 9.5 * math.sin(math.pi * (0.12 + 0.88 * t)) * (1 - 0.35 * t))
        if i == NS: chord *= 0.45
        thick = 2.3 * (1 - t) + 0.7
        beta = math.atan(PITCH / (2 * math.pi * max(r, 8)))
        sweep = 4.0 * t * t
        ring = []
        for j in range(NR):
            a = math.tau * j / NR
            cx = 0.5 * chord * math.cos(a)
            cz = 0.5 * thick * math.sin(a) + 0.6 * (1 - (2 * cx / chord) ** 2) * (1 - t * 0.5)   # camber
            yy = cx * math.cos(beta) - cz * math.sin(beta)
            zz = cx * math.sin(beta) + cz * math.cos(beta)
            ring.append(bm.verts.new((r, spin * (yy + sweep), zz)))
        blade_rings.append(ring)
    for ra, rb in zip(blade_rings, blade_rings[1:]):
        for j in range(NR):
            bm.faces.new((ra[j], ra[(j + 1) % NR], rb[(j + 1) % NR], rb[j]))
    bm.faces.new(list(reversed(blade_rings[0]))); bm.faces.new(blade_rings[-1])
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    for k in (1, 2):
        dup = bmesh.ops.duplicate(bm, geom=geom)
        vs = [g for g in dup['geom'] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.rotate(bm, verts=vs, cent=(0, 0, 0), matrix=Euler((0, 0, k * math.tau / 3)).to_matrix())
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    blades = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(blades)
    setmat(blades, M['prop'])
    hub = cyl(7.0, 6.0, (0, 0, 0), 48, m=M['prop'])
    bv = hub.modifiers.new('bv', 'BEVEL'); bv.width = 1.2; bv.segments = 3; bv.limit_method = 'ANGLE'; apply_mods(hub)
    boolean(hub, cyl(2.6, 8, (0, 0, 0), 24))
    o = join([blades, hub], name)
    smooth_by_angle(o, 50)
    o.location = (x, y, PAD_TOP + 19.0)
    return o

props = [make_prop('Prop_' + k, x, y, 1 if k in ('FL', 'BR') else -1) for k, (x, y) in MOTORS.items()]

# ------------------------------------------------------------------ 4. battery + strap + XT60 leads
BAT = dict(c=(0, 4, 0), size=(33, 70, 30))
bz0 = Z_TOP + 2.8
bat_parts = [box(BAT['size'], (0, 4, bz0 + 15), bevel=3.0, segs=4, m=M['wrap'], name='bat')]
bat_parts.append(box((35.4, 40, 0.6), (0, 0, bz0 + 30.05), bevel=0.25, segs=2, m=M['label']))     # label panel
bat_parts.append(box((0.6, 40, 20), (16.75, 0, bz0 + 15), bevel=0.25, segs=2, m=M['label']))
strap = box((36.6, 20, 39.0), (0, 4, bz0 + 10.8), bevel=1.0, segs=2, name='strap')
boolean(strap, box((34.0, 24, 36.6), (0, 4, bz0 + 10.8)))
setmat(strap, M['strap']); bat_parts.append(strap)
bat_parts.append(box((14, 22, 2.2), (0, 4, bz0 + 31.6), bevel=0.6, segs=2, m=M['plastic']))       # buckle

def wire(points, r, m, name='wire'):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 3
    cu.resolution_u = 10; cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(points) - 1)
    for bp_, p in zip(sp.bezier_points, points):
        bp_.co = p; bp_.handle_left_type = bp_.handle_right_type = 'AUTO'
    o = bpy.data.objects.new(name, cu); bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    activate(o); bpy.ops.object.convert(target='MESH')
    return bpy.context.object

xt_y, xt_z = 46.0, 24.0
for sx, mm in ((3.2, 'red'), (-3.2, 'black')):
    bat_parts.append(wire([(sx, 38, bz0 + 8), (sx * 1.2, 46, bz0 + 7), (sx, 49, bz0 + 1), (sx * 0.8, xt_y, xt_z + 8.5)], 1.5, M[mm]))
    bat_parts.append(wire([(sx * 0.8, xt_y, xt_z - 8.5), (sx, 44, 12), (sx, 36, 9), (sx * 0.6, 26, 8.5)], 1.5, M[mm]))
xt = box((16, 8, 15.5), (0, xt_y, xt_z), bevel=1.2, segs=2, m=M['yellow'])
bat_parts.append(xt)
for sx in (-3.6, 3.6):
    bat_parts.append(cyl(1.8, 2.0, (sx, xt_y, xt_z + 8.6), 16, m=M['gold']))
battery = join(bat_parts, 'Battery')
smooth_by_angle(battery, 40)

# ------------------------------------------------------------------ 5. FPV camera + printed roll cage
cam_parts = []
cam_c = Vector((0, -41.0, 17.0))
tilt = (math.radians(-20), 0, 0)
cbody = box((19, 19, 19), cam_c, rot=tilt, bevel=1.6, segs=3, m=M['plastic'])
lens_dir = Vector((0, -1, 0)); lens_dir.rotate(Euler(tilt))
cam_parts += [cbody,
              cyl_between(cam_c + lens_dir * 9.0, cam_c + lens_dir * 15.0, 7.0, 48, m=M['anod']),
              cyl_between(cam_c + lens_dir * 15.0, cam_c + lens_dir * 16.2, 6.2, 48, m=M['machined']),
              cyl_between(cam_c + lens_dir * 15.8, cam_c + lens_dir * 16.4, 5.0, 48, m=M['glass'])]
ck = Skel()
for sx in (-1, 1):
    p0 = ck.p((sx * BODY_X, -BODY_Y, 9), 2.2); p1 = ck.p((sx * BODY_X, -BODY_Y, 27), 2.2)
    q0 = ck.p((sx * 12.5, -44, 8.5), 2.0); q1 = ck.p((sx * 12.5, -44, 27.5), 2.0)
    h0 = ck.p((sx * 12.5, -56, 11), 1.8); h1 = ck.p((sx * 12.5, -55, 27.5), 1.8)
    ck.chain([p0, q0, h0, h1, q1, p1], 4); ck.line(q0, q1, 4); ck.line(p0, q1, 4)
    if sx == 1: hR0, hR1 = h0, h1
    else: hL0, hL1 = h0, h1
top = ck.p((0, -57.5, 30.5), 1.8); bot = ck.p((0, -57, 8.0), 1.8)
ck.chain([hL1, top, hR1], 4); ck.chain([hL0, bot, hR0], 4)
cage = ck.build('cage', subdiv=1)
remesh(cage, 0.22, smooth=2, target=16000)
setmat(cage, M['ti'])
cam_parts.append(cage)
camera_obj = join(cam_parts, 'Camera')
smooth_by_angle(camera_obj, 36)

# ------------------------------------------------------------------ 6. flight controller stack (20x20)
def board(z, kind):
    ps = [box((27, 27, 1.6), (0, 0, z), bevel=0.8, segs=2, m=M['pcb'])]
    top = z + 0.8
    for sx in (-1, 1):
        for sy in (-1, 1):
            ps.append(cyl(2.4, 1.64, (sx * 10, sy * 10, z), 20, m=M['gold']))            # mounting pads
    if kind == 'fc':
        ps.append(box((7, 7, 1.0), (0, 0, top + 0.5), bevel=0.3, segs=1, m=M['chip']))
        ps.append(box((9, 7.4, 3.2), (0, -12.4, top + 1.6), bevel=0.8, segs=2, m=M['steel']))   # USB-C
        for i in range(8):
            ps.append(box((0.7, 0.7, 2.4), (-12.0, -6 + i * 1.7, top + 1.2), m=M['gold']))
            ps.append(box((0.7, 0.7, 2.4), (12.0, -6 + i * 1.7, top + 1.2), m=M['gold']))
        for _ in range(6):
            ps.append(box((3, 3, 0.8), (random.uniform(-8, 8), random.uniform(-8, 8), top + 0.4), m=M['chip']))
    else:
        for i in range(8):
            a = i * math.tau / 8
            ps.append(box((3.4, 3.4, 1.0), (math.cos(a) * 9, math.sin(a) * 9, top + 0.5), rot=(0, 0, a), m=M['chip']))
        for sx in (-1, 1):
            for sy in (-1, 1):
                ps.append(box((4.5, 2.4, 0.4), (sx * 11.2, sy * 6.5, top + 0.2), m=M['gold']))  # motor solder pads
        ps.append(cyl_between((-6, 15.5, z + 4.6), (6, 15.5, z + 4.6), 4.0, 32, m=M['chip']))    # bulk capacitor
    for _ in range(28):
        ps.append(box((1.0, 0.5, 0.5), (random.uniform(-11, 11), random.uniform(-11, 11), top + 0.25), rot=(0, 0, random.choice((0, math.pi / 2))), m=M['cap']))
    return ps

stack = join(board(9.0, 'esc') + board(15.5, 'fc'), 'Flight_Controller_Stack')
smooth_by_angle(stack, 30)

# ------------------------------------------------------------------ 7. screws & hardware
hw = []
heads = []
sockets = []
for mx, my in MOTORS.values():
    for a in range(4):
        ang = math.pi / 4 + a * math.pi / 2
        x, y = mx + math.cos(ang) * 8 * math.sqrt(2), my + math.sin(ang) * 8 * math.sqrt(2)
        heads.append(cyl(2.7, 1.8, (x, y, PAD_Z - PAD_H / 2 - 0.9), 24))
        sockets.append(cyl(1.25, 1.6, (x, y, PAD_Z - PAD_H / 2 - 1.6), 6))
for sx in (-1, 1):
    for sy in (-1, 1):
        hw.append(cyl(2.6, 13.0, (sx * 10, sy * 10, Z_BOT + 0.7 + 6.5), 6, m=M['anod']))     # standoffs
        hw.append(cyl(2.4, 1.6, (sx * 10, sy * 10, 19.0), 6, m=M['anod']))
        heads.append(cyl(2.7, 1.8, (sx * 10, sy * 10, 1.2), 24))                                # tray screws
        sockets.append(cyl(1.25, 1.6, (sx * 10, sy * 10, 0.5), 6))
for sx in (-1, 1):                                                                              # antenna mount screws
    heads.append(cyl(2.2, 1.6, (-16 + sx * 3.6, 41.5, 35.5), 24, rot=(0, math.pi / 2, 0)))
    sockets.append(cyl(1.0, 1.4, (-16 + sx * 4.3, 41.5, 35.5), 6, rot=(0, math.pi / 2, 0)))
head_obj = join(heads, 'heads')
bv = head_obj.modifiers.new('bv', 'BEVEL'); bv.width = 0.3; bv.segments = 2; bv.limit_method = 'ANGLE'; apply_mods(head_obj)
boolean(head_obj, join(sockets, 'sockets'))
setmat(head_obj, M['darksteel'])
screws = join([head_obj] + hw, 'Screws_Hardware')
smooth_by_angle(screws, 40)

# ------------------------------------------------------------------ 8. rear antenna on printed stub
ak = Skel()
s0 = ak.p((-16, BODY_Y, Z_TOP), 3.4); s1 = ak.p((-17, 41.5, 35.5), 3.0); s2 = ak.p((-18, 46, 39.5), 2.6)
ak.chain([s0, s1, s2], 2.5)
stub = ak.build('stub', subdiv=1)
remesh(stub, 0.2, smooth=2, target=6000)
setmat(stub, M['ti'])
adir = Vector((-0.1, 0.5, 0.86)).normalized()
a_base = Vector((-18, 46, 39.5))
ant = [stub,
       cyl_between(a_base, a_base + adir * 4.0, 3.2, 6, m=M['gold']),
       cyl_between(a_base + adir * 3.5, a_base + adir * 40, 1.3, 16, m=M['black']),
       cyl_between(a_base + adir * 38, a_base + adir * 54, 2.5, 24, m=M['plastic'])]
antenna = join(ant, 'Antenna_Stub')
smooth_by_angle(antenna, 40)

DRONE = [body] + motors + props + [battery, camera_obj, stack, screws, antenna]
total = 0
for o in DRONE:
    total += tris(o)
    print(f'{o.name:28s} {tris(o):>8d} tris')
print('TOTAL', total)

# ------------------------------------------------------------------ studio, camera, preview render
bpy.ops.mesh.primitive_plane_add(size=4000, location=(0, 0, 0))
ground = bpy.context.object; ground.name = 'Studio_Floor'
setmat(ground, mat('Floor', (0.012, 0.013, 0.015), 0.0, 0.3))
world = bpy.data.worlds.new('Studio'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.013, 0.016, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
for name, rot, e, col in (('Key', (0.75, 0.1, 0.9), 3.2, (1, 0.97, 0.93)),
                          ('Rim', (-1.0, 0.0, 2.7), 4.5, (0.85, 0.9, 1.0)),
                          ('Fill', (1.1, 0.0, -1.9), 0.9, (1, 1, 1)),
                          ('Accent', (-1.2, 0.3, -0.9), 1.6, (1.0, 0.45, 0.25))):
    ld = bpy.data.lights.new(name, 'SUN'); ld.energy = e; ld.color = col; ld.angle = math.radians(6)
    lo = bpy.data.objects.new(name, ld); lo.rotation_euler = rot; sc.collection.objects.link(lo)
cd = bpy.data.cameras.new('Cam'); cd.lens = 55; cd.clip_start = 1; cd.clip_end = 20000
cam = bpy.data.objects.new('Camera_Render', cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (430, -480, 330)
tgt = bpy.data.objects.new('Target', None); tgt.location = (0, 0, 28); sc.collection.objects.link(tgt)
tc_ = cam.constraints.new('TRACK_TO'); tc_.target = tgt; tc_.track_axis = 'TRACK_NEGATIVE_Z'; tc_.up_axis = 'UP_Y'

sc.render.engine = 'CYCLES'
sc.cycles.samples = 64
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1600, 1000
sc.view_settings.view_transform = 'AgX'
sc.render.filepath = PREVIEW

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'tronix_drone.blend'))

bpy.ops.object.select_all(action='DESELECT')
for o in DRONE:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'tronix_drone.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True)
if PREVIEW != '-':
    bpy.ops.render.render(write_still=True)
print('DONE')
