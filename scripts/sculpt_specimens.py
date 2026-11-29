"""Build or render the ABYSS specimens in Blender 4.5 LTS."""

from collections import Counter
from math import atan2, cos, exp, pi, sin, sqrt, tau
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_ocean_assets import export, material, mesh_object, rings, tube, use_vertex_color


def apply(obj, modifier):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def drift_tentacle(name, coordinates, length, radius, mat, phase):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    curve.use_fill_caps = True
    curve.materials.append(mat)
    spline = curve.splines.new('POLY')
    spline.points.add(len(coordinates) - 1)
    centers = KDTree(len(coordinates))
    for i, (point, co) in enumerate(zip(spline.points, coordinates, strict=True)):
        t = i / (len(coordinates) - 1)
        point.co = (*co, 1)
        point.radius = .039 + (1 - t)**1.45 * (1 + .19*sin(t*21 + phase))
        centers.insert(co, i)
    centers.balance()
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    obj = bpy.context.object
    obj.select_set(False)
    mesh = obj.data
    uv = mesh.uv_layers.new(name='Filament UV')
    paint = mesh.color_attributes.new(name='Bioluminescence', type='FLOAT_COLOR', domain='POINT')
    samples = []
    for vertex in mesh.vertices:
        center, i, _ = centers.find(vertex.co)
        t = min(1, max(0, (coordinates[0].z - center.z) / length))
        axis = (coordinates[min(i+1, len(coordinates)-1)] - coordinates[max(0, i-1)]).normalized()
        u = axis.cross(Vector((1, 0, 0))).normalized()
        v = axis.cross(u)
        normal = vertex.co - center
        samples.append(((atan2(normal.dot(v), normal.dot(u)) / tau) % 1, t))
        bright = t**2.45
        paint.data[vertex.index].color = (.035+.39*bright, .27+.71*bright, .52+.47*bright, 1)
    for poly in mesh.polygons:
        poly.use_smooth = True
        coords = [samples[mesh.loops[i].vertex_index] for i in poly.loop_indices]
        seam = max(x for x, _ in coords) - min(x for x, _ in coords) > .55
        for loop, (u, v) in zip(poly.loop_indices, coords, strict=True):
            if poly.loop_total > 4:
                center_u = .30 if v < .5 else .70
                uv.data[loop].uv = (center_u + .024*cos(tau*u), .031 + .024*sin(tau*u))
            else:
                uv.data[loop].uv = (u + 1 if seam and u < .4 else u, .065 + v*.925)
    return obj


def medusa():
    bell = material('Mesoglea', (.09, .42, .59, 1), .19, Transmission_Weight=.52, IOR=1.34,
                    Coat_Weight=.36, Subsurface_Weight=.15,
                    Emission_Color=(.045, .24, .34, 1), Emission_Strength=.34)
    vessel = material('Radial canals', (.22, .24, .68, 1), .29,
                      Emission_Color=(.145, .34, .88, 1), Emission_Strength=.76)
    oral = material('Frilled oral tissue', (.29, .17, .63, 1), .32, Transmission_Weight=.24,
                    Emission_Color=(.26, .22, .73, 1), Emission_Strength=.49)
    filament = material('Tentacle tissue', (1, 1, 1, 1), .26,
                        Emission_Color=(.05, .25, .52, 1), Emission_Strength=.26)
    use_vertex_color(filament)
    profile = []
    for i in range(47):
        p = i/46
        outer = p < .5
        theta = (2*p if outer else 2*(1-p))*pi/2
        r = max(.012, sin(theta))
        row = []
        for j in range(126):
            a = tau*j/126
            lobes = .045*cos(21*a+.38*sin(3*a)) + .022*sin(5*a) + .018*cos(11*a+.2)
            radius = 1.83*r*(1 + lobes*r**3)
            ridge = (.081*cos(21*a+.35) + .045*sin(5*a+.55) + .021*sin(42*a))*r**5
            z = (.95 if outer else .63)*cos(theta)**(.93 if outer else .67) + ridge
            row.append((radius*cos(a), radius*sin(a)*.91, z))
        profile.append(row)
    shell = mesh_object('Bell', [rings(profile[::-1], smooth=True)], [bell])
    finish = shell.modifiers.new('Sculpted mesoglea subdivision', 'SUBSURF')
    finish.levels = 1
    apply(shell, finish)

    canals, organs, frills = [], [], []
    for k in range(21):
        a = k*tau/21
        radial = []
        for i in range(31):
            t = i/30
            r = .12 + 1.65*t
            angle = a + .11*sin(t*4.7 + k*.23)*t
            radial.append(Vector((r*cos(angle), .91*r*sin(angle), .57*max(0, 1-(r/1.86)**2)**.6-.058)))
        canals.append(tube(radial, lambda t: .012+.020*sin(pi*t), 7))
        for side in (-1, 1):
            twig = [radial[i] + Vector((-.12*sin(a)*side*(i-15)/12, .12*cos(a)*side*(i-15)/12, -.018))
                    for i in range(15, 28)]
            canals.append(tube(twig, lambda t: .010*(1-.8*t), 5))
    for k in range(5):
        a = k*tau/5
        lobe = [Vector((.43*cos(a+.9*t/33), .4*sin(a+.9*t/33), .46-.30*sin(pi*t/33))) for t in range(34)]
        organs.append(tube(lobe, lambda t: .025+.111*max(0, sin(pi*t))**.8, 11))
        rows = []
        for i in range(67):
            t = i/66
            angle = a + .95*t + .26*sin(t*8+a)
            r = .24+.58*t+.12*sin(t*7+a)
            center = Vector((r*cos(angle), r*sin(angle), -.12-(1.9+.22*sin(a))*t))
            row = []
            for j in range(23):
                u = j*tau/23
                width = .024 + (.14+.09*sin(23*t+a)) * max(.05, sin(pi*t))**.71
                width *= 1 + .34*sin(5*u+31*t) + .15*cos(9*u-21*t)
                row.append(center + Vector((cos(angle)*cos(u)*width - sin(angle)*sin(u)*width*.45,
                                           sin(angle)*cos(u)*width + cos(angle)*sin(u)*width*.45,
                                           .035*sin(u*6+29*t)*sin(pi*t))))
            rows.append(row[::-1])
        frills.append(rings(rows, smooth=True))
    ribs = mesh_object('Radial ribs', canals+organs, [vessel])
    arms = mesh_object('Oral arms', frills, [oral])

    tentacles = []
    for k in range(27):
        a = k*tau/27
        major = k % 3 == 0
        length = 2.4 + .65*cos(k*2.17) + (.86 if major else .13)
        coordinates = []
        for i in range(76):
            t = i/75
            angle = a + .33*t + (.24*sin(8.2*t+k*.63) + .13*sin(16*t+k))*t
            r = 1.72 - .65*sin(pi*t) + .49*t + .15*sin(13*t+k)*t
            coordinates.append(Vector((r*cos(angle), .92*r*sin(angle), -.005 - length*t + .095*sin(15*t+k)*t)))
        tentacles.append(drift_tentacle(f'Tentacle {k+1:02}', coordinates, length, .048 if major else .027, filament, a))
    bpy.ops.object.select_all(action='DESELECT')
    for obj in tentacles:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = tentacles[0]
    bpy.ops.object.join()
    tentacles[0].name = 'Tentacles'
    tentacles[0].select_set(False)
    return [shell, ribs, arms, tentacles[0]]


def cathedral():
    rock = material('Volcanic basalt', (.035, .045, .064, 1), .89)
    coral = material('Deepwater coral', (.36, .15, .29, 1), .63,
                     Emission_Color=(.24, .055, .15, 1), Emission_Strength=.34)
    quartz = material('Hydrothermal crystals', (.14, .53, .61, 1), .15, Transmission_Weight=.54,
                      IOR=1.48, Coat_Weight=.26, Emission_Color=(.075, .28, .40, 1), Emission_Strength=.41)
    rng = random.Random(6839)
    rock_parts, branches, crystals = [], [], []

    def column(points, radius, sides=15):
        rows = []
        for i, p in enumerate(points):
            tangent = (points[min(i+1, len(points)-1)]-points[max(0, i-1)]).normalized()
            u = tangent.cross(Vector((0, 1, 0))).normalized()
            v = tangent.cross(u)
            t = i/(len(points)-1)
            row = []
            for j in range(sides):
                a = j*tau/sides
                r = radius(t)*(1+.12*sin(t*83)+.16*cos(5*a+i*.13))*rng.uniform(.83, 1.18)
                row.append(p + u*(r*cos(a)) + v*(.82*r*sin(a)) + tangent*rng.uniform(-.09, .09))
            rows.append(row)
        return rings(rows)

    arch = [Vector((2.25*cos(tau*i/88), .19*sin(tau*i/44), .58+4.76*sin(tau*i/88))) for i in range(45)]
    rock_parts.append(column(arch, lambda t: .48 + .51*(abs(2*t-1)**2) + .16*sin(t*8)**2))
    for x, y, z, width, lean in [(-2.9,.14,3.57,.81,.32),(-2.4,-.46,4.18,.68,-.44),(-3.64,.36,2.1,.53,-.18),
                                 (2.52,-.31,4.72,.71,.32),(3.26,.18,3.32,.75,.36),(3.69,-.24,2.18,.46,.23),
                                 (-1.61,.39,1.74,.53,-.14),(1.65,.56,1.3,.60,.19)]:
        pts = [Vector((x+lean*i/22+.095*sin(i*.65), y+.18*sin(i*.22), z*i/22)) for i in range(23)]
        rock_parts.append(column(pts, lambda t: width*(.17+.83*(1-t)**.69)))
    stone = mesh_object('Layered volcanic cathedral', rock_parts, [rock])
    displacement = stone.modifiers.new('Eroded stone strata', 'DISPLACE')
    texture = bpy.data.textures.new('Basalt erosion', 'CLOUDS')
    texture.noise_scale = .28
    texture.noise_depth = 2
    displacement.texture = texture
    displacement.strength = .16
    apply(stone, displacement)

    def grow(p, direction, length, width, level):
        bend = Vector((rng.uniform(-.31,.31), rng.uniform(-.23,.23), rng.uniform(.04,.17)))
        nodes = [p + direction*length*i/9 + bend*length*(i/9)**2 for i in range(10)]
        branches.append(tube(nodes, lambda t: width*(1-.77*t), 7))
        if level:
            for i in (6, 9):
                tip = (direction + Vector((rng.uniform(-.9,.9),rng.uniform(-.9,.9),.43))).normalized()
                grow(nodes[i], tip, length*rng.uniform(.49,.67), width*.57, level-1)

    for i in range(23):
        a = rng.uniform(.04, pi-.04)
        side = -1 if i%3==0 else 1
        base = Vector((2.58*cos(a) + rng.uniform(-.57,.57), side*rng.uniform(.56,.92), .35+4.76*sin(a)))
        direction = Vector((.47*cos(a)+rng.uniform(-.2,.2), side*rng.uniform(.1,.51), .55)).normalized()
        grow(base, direction, rng.uniform(.29,.73), rng.uniform(.035,.091), 2 if i%4 else 3)

    for i in range(33):
        a = rng.uniform(.04, pi-.04)
        base = Vector((2.53*cos(a)+rng.uniform(-.5,.5), -rng.uniform(.22,.92), .36+4.7*sin(a)))
        for _ in range(rng.randint(2, 5)):
            direction = Vector((cos(a)+rng.uniform(-.63,.63), -rng.uniform(.13,.86), rng.uniform(.25,1))).normalized()
            p = base + Vector((rng.uniform(-.27,.27), rng.uniform(-.22,.22), rng.uniform(-.19,.19)))
            u = direction.cross(Vector((0,1,0))).normalized()
            v = direction.cross(u)
            twist = rng.uniform(0, tau)
            width, length = rng.uniform(.047,.178), rng.uniform(.27,1.04)
            rows = []
            for t, r in [(.0,.65),(.19,1),(.67,.88),(.85,.65),(1,.012)]:
                rows.append([p + direction*(t*length) + width*r*(u*cos(twist+tau*k/6)+v*sin(twist+tau*k/6))
                             for k in range(6)])
            crystals.append(rings(rows))
    return [stone, mesh_object('Coral fans', branches, [coral]), mesh_object('Crystal clusters', crystals, [quartz])]


def shell_target():
    nacre = material('Chambered nacre', (.35, .54, .63, 1), .27, Coat_Weight=.38,
                     Emission_Color=(.071,.24,.35,1), Emission_Strength=.31)
    rows = []
    for i in range(185):
        t = i/184
        a = 3.48*pi*t - 1.3
        growth = exp(2.8*(t-1))
        r = .23+2.47*growth
        row = []
        for j in range(51):
            u = j*tau/51
            seam = 1 + .074*cos(a*13 + sin(2*u)) + .045*cos(9*u+a*3)
            lip = 1+.24*exp(-((t-.989)/.016)**2)
            radial = r + growth*1.27*cos(u)*seam*lip
            row.append((radial*cos(a), growth*sin(u)*1.06*seam*lip, radial*sin(a)))
        rows.append(row)
    return [mesh_object('Nautilus shell', [rings(rows, smooth=True)], [nacre])]


def manta_target():
    skin = material('Pelagic ray skin', (.11,.30,.51,1), .32, Coat_Weight=.31,
                    Emission_Color=(.045,.187,.34,1), Emission_Strength=.35)
    rows = []
    for i in range(147):
        t = i/146
        z = 2.08-4.1*t
        span = .035 + 3.7*max(.002,sin(pi*t))**1.9*(1-.52*t)
        row = []
        for j in range(62):
            a=j*tau/62
            x=span*cos(a)
            fin=abs(cos(a))**2.4
            sweep=1.21*fin*sin(pi*t)
            thickness=(.035+.42*exp(-(x/.91)**2)*sin(pi*t))*(1+.09*sin(z*8))
            row.append((x, thickness*sin(a)+.17*fin*sin(pi*t), z-sweep))
        rows.append(row[::-1])
    other = []
    tail = [Vector((.16*sin(t*6), .12*sin(t*4), -1.95-2.82*t)) for t in (i/58 for i in range(59))]
    other.append(tube(tail, lambda t: .008+.094*(1-t)**1.7, 9))
    for side in (-1,1):
        lobe = [Vector((side*(.29+.27*sin(t*2.4)), -.035-.16*sin(pi*t), 1.21+1.22*t)) for t in (i/20 for i in range(21))]
        other.append(tube(lobe, lambda t: .012+.117*(1-t)**.69, 12))
    return [mesh_object('Swept manta ray', [rings(rows, smooth=True)]+other, [skin])]


def artifact_target():
    patina = material('Mineralized coral relic', (.31,.21,.46,1), .51,
                      Emission_Color=(.11,.075,.28,1), Emission_Strength=.34)
    vertices, faces, texcoords, corners = [], [], [], {}
    front_faces = []
    nx, nz = 97, 88

    def inside(x, z):
        a = atan2(z*.92, x)
        width = 1 - .32*exp(-((z+1.54)/.47)**2) + .12*exp(-((z+.56)/.37)**2)
        outer = ((x/(1.84*width))**2+((z-.13)/2.06)**2 < 1+.035*sin(13*a)+.018*cos(27*a))
        sockets = any(((x-side*.74)/.48)**2+((z-.21-side*.055)/.46)**2 < 1 for side in (-1,1))
        nose = -.83 < z < -.30 and abs(x) < (.09+(-z-.3)*.31)
        mouth = -.99 < z < -.87 and abs(x) < .72 and cos(x*31)>.28
        return outer and not (sockets or nose or mouth)

    def add_corner(i, j):
        if (i,j) not in corners:
            x,z = -2.04+4.08*i/(nx-1), -2.04+4.43*j/(nz-1)
            bulk = sqrt(max(.015, 1-(x/2.12)**2-((z-.15)/2.39)**2))
            sockets = sum(exp(-((x-side*.72)/.63)**2-((z-.24)/.53)**2) for side in (-1,1))
            coral = .042*sin(16*x+13*z)*cos(18*z-7*x)+.036*sin(27*z+11*x)
            brow = .19*exp(-((abs(x)-.74)/.60)**2-((z-.67)/.24)**2)
            y = -.83*bulk + .33*sockets - brow + coral
            corners[i,j] = len(vertices)
            vertices.extend([(x,y,z),(x,.29*bulk+.075*cos(3*x+5*z),z)])
        return corners[i,j]

    for j in range(nz-1):
        for i in range(nx-1):
            x,z = -2.04+4.08*(i+.5)/(nx-1), -2.04+4.43*(j+.5)/(nz-1)
            if not inside(x,z):
                continue
            front_faces.append((add_corner(i,j),add_corner(i+1,j),add_corner(i+1,j+1),add_corner(i,j+1)))
    edges = Counter(tuple(sorted((a,b))) for face in front_faces for a,b in zip(face,face[1:]+face[:1]))
    side_index = 0
    for face in front_faces:
        for back, rim in enumerate((face, tuple(v+1 for v in face[::-1]))):
            faces.append(rim)
            texcoords.append(tuple((.04 + .48*back + (vertices[i][0]+2.1)/4.2*.42,
                                    .035 + (vertices[i][2]+2.05)/4.5*.82) for i in rim))
        for a,b in zip(face,face[1:]+face[:1]):
            if edges[tuple(sorted((a,b)))]==1:
                faces.append((b,a,a+1,b+1))
                x = .025 + (side_index % 32)*.03
                y = .874 + (side_index // 32)*.0052
                texcoords.append(((x,y),(x+.025,y),(x+.025,y+.0042),(x,y+.0042)))
                side_index += 1
    relief = (vertices,faces,texcoords,[],0,True)
    growth = []
    for side in (-1,1):
        for n in range(8):
            a = .44+n*.25
            p = Vector((side*1.57*cos(a), -.31, .20+1.71*sin(a)))
            direction = Vector((side*.47*cos(a), -.28, .66)).normalized()
            path = [p+direction*t*(.34+.23*sin(n*1.6))+Vector((side*.12*sin(3*t),.11*t*t,.14*sin(2*t)))
                    for t in (i/15 for i in range(16))]
            growth.append(tube(path, lambda t: .011+.058*(1-t), 7))
    relic = mesh_object('Coral skull relic', [relief]+growth, [patina])
    worn = relic.modifiers.new('Water-worn relief', 'SMOOTH')
    worn.factor = .56
    worn.iterations = 3
    apply(relic, worn)
    return [relic]


def oarfish():
    silver = material('Pearlescent scales', (1,1,1,1), .28, Metallic=.42, Coat_Weight=.46)
    use_vertex_color(silver)
    membrane = material('Copper fin membrane', (.57,.09,.13,1), .30, Transmission_Weight=.32,
                        Emission_Color=(.49,.09,.17,1), Emission_Strength=.31)
    rays = material('Copper fin rays', (.78,.23,.14,1), .41,
                    Emission_Color=(.68,.13,.12,1), Emission_Strength=.55)
    photophores = material('Lateral photophores', (.07,.64,.85,1), .21,
                           Emission_Color=(.095,.76,1,1), Emission_Strength=3.7)
    enamel = material('Indigo eye', (.014,.027,.047,1), .12, Coat_Weight=.7)
    iris = material('Amber iris', (.92,.40,.09,1), .22, Metallic=.42,
                    Emission_Color=(.48,.16,.035,1), Emission_Strength=.36)

    def profile(t):
        head = .48 * exp(-((t-.083)/.064)**2)
        ribbon = .50 * max(.001, sin(pi*t))**.53 * (1-t)**.78
        taper = .9 + .1 * cos(8*t)
        return .013 + (head+ribbon)*taper, .022 + .31*head + .41*ribbon

    def flank(t, a, lift=0):
        h, w = profile(t)
        return Vector((-5.65 + 13.15*t, w*cos(a), h*sin(a)+lift-.12*t*t))

    rows = [[flank(i/150, tau*j/36) for j in range(36)] for i in range(151)]
    skin = rings(rows, smooth=True, color_at=lambda t: (1,1,1,1))
    for i in range(151):
        t = i/150
        for j in range(36):
            a = tau*j/36
            top = (1 + sin(a))*.5
            grain = (.5 + .5*sin(123*t + 11*a))*sin(262*t + 17*a)**2
            scale = .68 - .48*top**2 + grain*.19
            band = .65 + .35*abs(cos(74*t+.37*sin(3*a)))**.8
            skin[3][i*36+j] = (scale*.56*band, scale*.76*band, scale, 1)
    body = mesh_object('Oarfish ribbon body', [skin], [silver])
    sails, fin_rays, lights, eyes = [], [], [], []
    for i in range(139):
        t = .055 + .931*i/138
        height = (.23+.82*exp(-((t-.12)/.055)**2)+.16*sin(6*t)**2)*(1-t)**.56
        height *= .87 + .13*cos(t*105)
        root = flank(t, pi/2)
        sails.append([root+Vector((.39*f*f, .022*cos(a)*sin(pi*f), height*f))
                      for f,a in [(0,0),(.44,0),(.87,0),(1,pi/2),(.87,pi),(.44,pi)]])
        if i % 2 == 0:
            path = [root+Vector((.39*f*f, .025*sin(pi*f), height*f)) for f in (j/7 for j in range(8))]
            fin_rays.append(tube(path, lambda f: .0037 + .011*(1-f)**.8, 5))
    fins = [rings(sails, smooth=True)]
    for side in (-1,1):
        pectoral = []
        for i in range(6):
            root = flank(.11+i*.006, (0 if side>0 else pi)) + Vector((0,0,-.15))
            length = 1.09-i*.085
            path = [root+Vector((length*f**1.2, side*.26*f, -.60*f+.19*f*f)) for f in (j/12 for j in range(13))]
            fin_rays.append(tube(path, lambda f: .003+.026*(1-f)**.8, 6))
            pectoral.append(path)
        vertices = [p for ray in pectoral for p in ray]
        faces, uvs = [], []
        for j in range(5):
            for i in range(12):
                a,b = 13*j+i,13*(j+1)+i
                faces.append((a,a+1,b+1,b) if side>0 else (b,b+1,a+1,a))
                uv = ((i/12,j/5),((i+1)/12,j/5),((i+1)/12,(j+1)/5),(i/12,(j+1)/5))
                uvs.append(uv if side>0 else uv[::-1])
        fins.append((vertices,faces,uvs,[],0,True))
        for i in range(44):
            t = .117+.86*i/44
            a = -.19 if side>0 else pi+.19
            p = flank(t,a) + Vector((0, side*.012, .043*sin(t*23)))
            lights.append(ellipsoid(p, (.045*(1-.52*t),.015,.032*(1-.53*t)), 10, 8))
        for i in range(3):
            t = .109 + i*.017
            path = [flank(t+.010*cos(f*pi), (1-2*f)*.66 if side>0 else pi-(1-2*f)*.66)
                    + Vector((0,side*.008,0)) for f in (j/18 for j in range(19))]
            eyes.append(tube(path, lambda f: .012+.006*sin(pi*f), 6))
        jaw = []
        for i in range(21):
            f = i/20
            a = -.41-.32*sin(pi*f)+.19*f
            jaw.append(flank(.020+.045*f, a if side>0 else pi-a)+Vector((0,side*.006,-.014)))
        eyes.append(tube(jaw, lambda f:.0035+.009*sin(pi*f)**.66, 6))
        center = flank(.065, .22 if side>0 else pi-.22)
        eyes.extend([ellipsoid(center, (.173,.070,.138),20,12),
                     ellipsoid(center+Vector((-.023,side*.049,0)),(.116,.042,.098),20,12,slot=1),
                     ellipsoid(center+Vector((-.046,side*.080,.006)),(.061,.020,.070),16,10)])
    for j in range(7):
        t = .057+j*.006
        p = flank(t, pi/2)
        path = [p+Vector(((.78+j*.07)*f**1.4, .16*sin(4*f+j)*f, (1.63-j*.09)*f-.47*f**3))
                for f in (i/21 for i in range(22))]
        fin_rays.append(tube(path, lambda f: .0045+.024*(1-f)**.83,7))
    return [body, mesh_object('Translucent dorsal sail', fins, [membrane]),
            mesh_object('Dorsal ribs and pectoral streamers', fin_rays, [rays]),
            mesh_object('Lateral photophores', lights, [photophores]), mesh_object('Eyes and gill slits', eyes, [enamel,iris])]


def ellipsoid(center, size, sides=24, levels=16, slot=0):
    rows = []
    for i in range(levels+1):
        a = .015 + (pi-.03)*i/levels
        rows.append([Vector(center)+Vector((size[0]*sin(a)*cos(b), -size[1]*cos(a), size[2]*sin(a)*sin(b)))
                     for b in (tau*j/sides for j in range(sides))][::-1])
    return rings(rows, slot, smooth=True)


def bathysphere():
    steel = material('Pitted pressure hull', (1,1,1,1), .55, Metallic=.72, Coat_Weight=.15)
    use_vertex_color(steel)
    bronze = material('Tarnished brass collars', (.41,.215,.082,1), .37, Metallic=.74)
    gasket = material('Blackened cage steel', (.071,.092,.11,1), .56, Metallic=.76)
    glass = material('Viewport glass', (.28,.67,.70,1), .13, Transmission_Weight=.87, IOR=1.49)
    glow = material('Beacon and floodlight emitters', (.21,.82,.85,1), .21,
                    Emission_Color=(.19,.89,1,1), Emission_Strength=4.4)
    amber = material('Copper status lamps', (.94,.33,.07,1), .22,
                     Emission_Color=(.94,.25,.06,1), Emission_Strength=2.1)
    coral = material('Wreck lace corals', (.43,.21,.31,1), .63,
                     Emission_Color=(.25,.061,.12,1), Emission_Strength=.42)
    rng = random.Random(9184)
    radius = 1.46
    sides, layers = 120, 92
    hull = []
    for i in range(layers+1):
        a = .372+(pi-.393)*i/layers
        row = []
        for j in range(sides):
            b = j*tau/sides
            dents = -.056*exp(-((a-1.08)/.27)**2)*exp(-((b-2.43)/.35)**2)
            scars = .009*sin(a*65+b*12)*sin(b*32-a*40)
            plating = .012*sin(a*23)**6
            r = radius+dents+scars+plating
            row.append(Vector((r*sin(a)*cos(b), -r*cos(a), r*sin(a)*sin(b))))
        hull.append(row[::-1])
    hull_mesh = rings(hull, smooth=True, color_at=lambda t:(1,1,1,1))
    # The front ring stays open so the viewport looks into the actual beacon assembly.
    cap_faces = 2*sides
    hull_mesh = (hull_mesh[0], hull_mesh[1][:-cap_faces]+hull_mesh[1][-sides:],
                 hull_mesh[2][:-cap_faces]+hull_mesh[2][-sides:], hull_mesh[3], 0, True)
    for i,row in enumerate(hull):
        for j,p in enumerate(row):
            rust = .5 + .27*sin(6*p.x+4*p.z+sin(4*p.y)) + .26*cos(19*p.x-13*p.y+8*p.z)*sin(15*p.z)
            pitting = .89 + .20*sin(87*p.x+41*p.z)**3
            oxide = min(1,max(0,(rust-.46)*2.5))
            hull_mesh[3][i*sides+j] = tuple((s*(1-oxide)+r*oxide)*pitting
                                          for s,r in zip((.16,.24,.26),(.32,.113,.044)))+(1,)
    hull_mesh = (hull_mesh[0][:-2]+hull_mesh[0][-1:],
                 [tuple((len(hull_mesh[0])-2 if v==len(hull_mesh[0])-1 else v) for v in face)
                  for face in hull_mesh[1]], hull_mesh[2], hull_mesh[3][:-2]+hull_mesh[3][-1:],0,True)
    hull_obj = mesh_object('Open pressure hull with oxide patina', [hull_mesh], [steel])
    hardware, lamps, branches = [], [], []

    def collar(center, r, thickness, slot=0, wobble=0):
        rows = []
        for i in range(97):
            a = tau*i/96
            p = r + wobble*cos(12*a)
            rows.append([Vector(center)+Vector(((p+thickness*cos(b))*cos(a), thickness*sin(b),
                         (p+thickness*cos(b))*sin(a))) for b in (tau*j/10 for j in range(10))])
        # Omit caps at the closed ring seam.
        v,f,uv,c,_,sm = rings(rows,slot,smooth=True)
        return v[:-2],f[:-20],uv[:-20],c,slot,sm

    for a in (.56,.76,1.04,1.34,1.64,1.97,2.3):
        hardware.append(collar((0,-radius*cos(a),0),radius*sin(a),.032 if a<1.34 else .025,1))
    hardware += [collar((0,-1.415,0),.624,.075,0,.017), collar((0,-1.482,0),.485,.034),
                 collar((0,-1.378,0),.544,.045,1), collar((0,-1.30,0),.42,.053)]
    for i in range(12):
        a = tau*i/12
        p = (.624*cos(a),-1.482,.624*sin(a))
        hardware.append(ellipsoid(p,(.065,.057,.065),6,7,1))
    for side in (-1,1):
        x,z = side*1.04,.43
        for y,r in [(-1.20,.223),(-1.43,.193),(-1.69,.155)]:
            hardware.append(collar((x,y,z),r,.023,1))
        for i in range(7):
            a = tau*i/7
            nodes = [Vector((x + cos(a)*r, y, z + sin(a)*r)) for y,r in [(-1.16,.214),(-1.43,.201),(-1.69,.154)]]
            hardware.append(tube(nodes,lambda f:.024,6,slot=1))
        lamps.append(ellipsoid((x,-1.48,z),(.135,.068,.135),20,12))
        lamps.append(ellipsoid((side*.865,-.99,-.59),(.105,.069,.065),14,9,slot=1))
        skid = [Vector((side*(.81+.1*sin(t*pi)), -1.25+2.43*t, -1.14-.37*sin(pi*t))) for t in (i/32 for i in range(33))]
        hardware.append(tube(skid, lambda f:.059,10,slot=1))
        for y in (-.62,.54):
            path = [Vector((side*.84, y, -.96)), Vector((side*.91,y,-1.53))]
            hardware.append(tube(path,lambda f:.073,8,slot=1))
    hardware.append(collar((0,.07,1.47),.25,.077,1))
    for i in range(3):
        x = -.101+i*.101
        hardware.append(tube([Vector((x,-1.011,-.97)),Vector((x,-.968,-1.07))],lambda f:.015,6))
    for i in range(13):
        a = tau*i/13
        p = Vector((.31*cos(a),-1.075,.31*sin(a)))
        lamps.append(ellipsoid(p,(.033,.030,.033),8,8,slot=i%2))
    lamps.append(ellipsoid((0,-.99,0),(.102,.105,.102),20,12))
    hardware.append(collar((0,-1.094,0),.192,.035,0))
    lens = mesh_object('Recessed domed viewport', [ellipsoid((0,-1.365,0),(.487,.138,.487),64,24)], [glass])

    def grow(p, direction, length, width, depth):
        curve = Vector((rng.uniform(-.29,.29),rng.uniform(-.3,.3),.17))
        path = [p+direction*length*f+curve*length*f*f for f in (i/11 for i in range(12))]
        branches.append(tube(path, lambda f:width*(1-.83*f),7))
        if depth:
            for i in (6,9,11):
                tip = (direction+Vector((rng.uniform(-.95,.87),rng.uniform(-.8,.9),.38))).normalized()
                grow(path[i],tip,length*rng.uniform(.40,.64),width*.55,depth-1)

    for i in range(12):
        a = rng.uniform(.5,1.65)
        b = rng.uniform(1.78,3.75)
        p = Vector((1.43*sin(a)*cos(b),-1.45*cos(a),1.42*sin(a)*sin(b)))
        heading = (p.normalized()+Vector((-.45,-.18,.55))).normalized()
        grow(p,heading,rng.uniform(.35,.83),rng.uniform(.027,.061), 2)
    return [hull_obj, mesh_object('Ribbing bolts and floodlight cages', hardware, [bronze,gasket]), lens,
            mesh_object('Interior beacon and twin floodlights', lamps, [glow,amber]),
            mesh_object('Colonial coral overgrowth', branches, [coral])]


def gliding_manta():
    skin = material('Gliding ray feathered skin', (1,1,1,1), .34, Coat_Weight=.37,
                    Emission_Color=(.021,.15,.27,1), Emission_Strength=.28)
    use_vertex_color(skin)
    rows = []
    for i in range(145):
        x = 4.28*(2*i/144-1)
        s = abs(x)/4.28
        leading = -2.15 + 1.02*s + 1.33*s**3
        trailing = 2.17 - 3.94*s + 1.99*s**3 + .11*sin(s*4*pi)*(1-s)
        thickness = (.025+.42*exp(-(x/.78)**2))*(1-.92*s**3)
        lift = .82*s**2.65 - .24*s**6
        row = []
        for j in range(54):
            a=tau*j/54
            chord = (.5-.5*cos(a))
            row.append((x, leading+(trailing-leading)*chord,
                        thickness*sin(a)*(1-.44*chord)+lift-.20*s*chord))
        rows.append(row[::-1])
    body = rings(rows,smooth=True,color_at=lambda t:(1,1,1,1))
    for i, row in enumerate(rows):
        for j,(x,y,z) in enumerate(row):
            wing = min(1,abs(x)/3.3)
            t = (y+2.15)/4.33
            freckle = (.5+.5*cos(56*x+19*y)*sin(31*y-3*x))**10
            mark = exp(-((abs(x)-.48-.18*sin(t*6))/.13)**2)*exp(-((t-.33)/.31)**2)
            body[3][i*54+j] = (.066+.085*mark+.14*wing**2+.13*freckle,
                                .14+.37*mark+.26*wing**1.8+.15*freckle,
                                .25+.42*mark+.47*wing+.11*freckle,1)
    tail = [Vector((.17*sin(t*8),2.12+3.25*t,-.09+.21*sin(t*5))) for t in (i/53 for i in range(54))]
    parts = [body,tube(tail, lambda t:.009+.081*(1-t)**1.7,9,color_at=lambda t:(.17,.40,.62,1))]
    for side in (-1,1):
        lobe = [Vector((side*(.29+.26*sin(t*2.5)),-1.58-.99*t,-.06-.27*sin(pi*t))) for t in (i/24 for i in range(25))]
        parts.append(tube(lobe,lambda t:.009+.129*(1-t)**.64,11,color_at=lambda t:(.15+.15*t,.37+.17*t,.54+.32*t,1)))
        for i in range(5):
            path = [Vector((side*(.16+.20*f),-.83+.146*i+.08*f,-.28+.12*f)) for f in (j/8 for j in range(9))]
            parts.append(tube(path,lambda f:.009+.007*sin(f*pi),6,color_at=lambda t:(.025,.09,.16,1)))
    return [mesh_object('Curved wings and cephalic lobes',parts,[skin])]


def preview(name, objects, output):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 10
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.resolution_x = 560
    scene.render.resolution_y = 560
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes['Background']
    background.inputs['Color'].default_value = (.015,.024,.045,1)
    background.inputs['Strength'].default_value = .53
    if name == 'oarfish':
        for obj in objects:
            for v in obj.data.vertices:
                tail = max(0,min(1,(v.co.x+4.75)/12.0))
                v.co.y += .78*tail*sin(.88*v.co.x-.9)
                v.co.z += .37*tail*sin(.75*v.co.x+.4)
    pts = [v.co for obj in objects for v in obj.data.vertices]
    center = Vector([(min(p[i] for p in pts)+max(p[i] for p in pts))*.5 for i in range(3)])
    span = max(max(p[i] for p in pts)-min(p[i] for p in pts) for i in range(3))
    camera = bpy.data.objects.new('Specimen preview camera', bpy.data.cameras.new('Specimen preview camera'))
    scene.collection.objects.link(camera)
    angle = {
        'hydrothermal-crystal-vent': (.48,-2.5,.35), 'oarfish': (.17,-2.8,.31),
        'bathysphere-wreck': (1.05,-2.9,.43), 'gliding-manta': (1.22,-1.7,2.6),
    }.get(name, (.18,-2.5,.35))
    camera.location = center+Vector(angle)*span
    camera.rotation_euler = (center-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = span*1.29
    scene.camera = camera
    for label, position, color, intensity in [
        ('Cyan key',(-1.4,-1.3,1.2),(.26,.82,1),112), ('Violet rim',(1.2,.65,.42),(.53,.31,1),151),
        ('Pearl fill',(.67,-.55,.8),(.82,.91,1),47),
    ]:
        data = bpy.data.lights.new(label,'AREA')
        data.energy = intensity*span**2
        data.color = color
        data.shape = 'DISK'
        data.size = span*.8
        lamp = bpy.data.objects.new(label,data)
        scene.collection.objects.link(lamp)
        lamp.location = center+Vector(position)*span
        lamp.rotation_euler=(center-lamp.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str(output/f'{name}-blender.png')
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index('--')+1:]
    mode = args[0]
    output = Path(args[1]).resolve() if mode == 'preview' else None
    selected = set(args[2:] if output else args[1:])
    if output:
        output.mkdir(parents=True, exist_ok=True)
    for name, build in [('hero-medusae',medusa),('hydrothermal-crystal-vent',cathedral),
                        ('target-nautilus',shell_target),('target-manta',manta_target),('target-coral-relic',artifact_target),
                        ('oarfish',oarfish),('bathysphere-wreck',bathysphere),('gliding-manta',gliding_manta)]:
        if selected and name not in selected:
            continue
        for obj in list(bpy.data.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        objects=build()
        print(name, sum(len(obj.data.vertices) for obj in objects), 'vertices', flush=True)
        if output:
            preview(name, objects, output)
        else:
            export(name, objects)


if __name__=='__main__':
    main()
