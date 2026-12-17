extends "res://view/brush.gd"
## The entire meadow is cached by CanvasItem. The road is sampled from Lin's lane.
const FIELD := Color("80bc68")
var plots := PackedVector2Array()
var road := PackedVector2Array()
var rng := RandomNumberGenerator.new()

func setup(points: PackedInt32Array):
    for i in range(0,points.size(),2):
        var p := Vector2(points[i],points[i+1])
        if i < 16: plots.append(p)
        else: road.append(p)
    queue_redraw()

func free_ground(p: Vector2, margin: float) -> bool:
    for at in plots:
        if p.distance_squared_to(at) < (margin+40)*(margin+40): return false
    for at in road:
        if p.distance_squared_to(at) < (margin+40)*(margin+40): return false
    return true

func fir(p: Vector2, s: float, hue: float):
    oval(p + Vector2(6,3)*s,31*s,11*s,Color("245c4940"))
    draw_set_transform(p,0,Vector2.ONE*s)
    draw_rect(Rect2(-6,-30,12,31),Color("6d4733"))
    var pine := Color("176354").lerp(Color("46813f"),hue)
    for j in 3:
        var y := -10.0-20*j
        var w := 32.0-j*5
        quad(Vector2(-w,y-6),Vector2(0,y-52),Vector2(w,y-6),Vector2(-w*.1,y+3),pine.darkened(.18))
        quad(Vector2(-w,y-9),Vector2(0,y-52),Vector2(w,y-9),Vector2(4,y-3),pine.lightened(j*.05))
        quad(Vector2(-w,y-9),Vector2(0,y-52),Vector2(-7,y-10),Vector2(-21+j*4,y-5),pine.lightened(.19+j*.04))
    draw_set_transform(Vector2.ZERO)

func stone(p: Vector2,s: float):
    oval(p,17*s,6*s,Color("34624950"))
    draw_set_transform(p,0,Vector2.ONE*s)
    draw_colored_polygon([Vector2(-13,0),Vector2(-8,-17),Vector2(5,-20),Vector2(15,-6),Vector2(10,1)],Color("637668"))
    draw_colored_polygon([Vector2(-13,-3),Vector2(-8,-17),Vector2(5,-20),Vector2(6,-10)],Color("9fac8b"))
    draw_set_transform(Vector2.ZERO)

func gate(p: Vector2):
    oval(p+Vector2(0,7),67,17,Color("244e424d"))
    draw_set_transform(p,0)
    ball(Vector2(0,-12),51,Color("4c604c"))
    ball(Vector2(0,-12),34,Color("183e3b"))
    draw_rect(Rect2(-32,-14,64,22),Color("183e3b"))
    for i in 9:
        var a := PI+(i+0.5)*PI/9
        draw_set_transform(p+Vector2(0,-12)+Vector2.from_angle(a)*44,a)
        draw_rect(Rect2(-10,-7,22,14),Color("85957a"))
        draw_rect(Rect2(6,-7,6,14),Color("b6c193"))
    draw_set_transform(Vector2.ZERO)
    for i in [-1,1]:
        draw_rect(Rect2(p+Vector2(43*i-12,-12),Vector2(24,26)),Color("75856f"))
        ball(p+Vector2(43*i,-6),5,Color("eaff91"))

func home(p: Vector2):
    oval(p+Vector2(0,11),89,25,Color("36584365"))
    fir(p+Vector2(42,2),1.5,.2)
    fir(p+Vector2(-51,5),1.05,.3)
    draw_set_transform(p,0)
    draw_rect(Rect2(-46,-51,92,62),Color("63453a"))
    draw_rect(Rect2(-40,-48,80,52),Color("c68a52"))
    for i in 4:
        draw_line(Vector2(-40,-8-i*11),Vector2(40,-8-i*11),Color("9c643d"),2)
    ball(Vector2(0,-20),15,Color("49362c"))
    draw_rect(Rect2(-15,-20,30,31),Color("49362c"))
    ball(Vector2(7,-9),2,Color("ffe687"))
    for i in [-28,28]:
        draw_rect(Rect2(i-8,-30,16,20),Color("7b4834"))
        draw_rect(Rect2(i-6,-28,12,15),Color("ffec91"))
    draw_colored_polygon([Vector2(-61,-40),Vector2(0,-100),Vector2(61,-40),Vector2(0,-34)],Color("7e4230"))
    draw_colored_polygon([Vector2(-61,-47),Vector2(0,-104),Vector2(61,-47),Vector2(0,-41)],Color("d05b39"))
    draw_colored_polygon([Vector2(-61,-47),Vector2(0,-104),Vector2(5,-99),Vector2(-40,-47)],Color("ffb356"))
    ball(Vector2(0,-65),13,Color("883b28"))
    ball(Vector2(0,-65),9,Color("ffdc6d"))
    draw_line(Vector2(0,-102),Vector2(0,-137),Color("644638"),4)
    draw_colored_polygon([Vector2(1,-138),Vector2(34,-134),Vector2(22,-125),Vector2(34,-116),Vector2(1,-119)],Color("ffce53"))
    draw_set_transform(Vector2.ZERO)

func _draw():
    rng.seed = 46199
    draw_rect(Rect2(0,0,1440,900),FIELD)
    for i in 245:
        var p := Vector2(rng.randf()*1440,rng.randf()*850)
        var r := rng.randf_range(20,108)
        oval(p,r,r*.65,Color("c2db7440") if i%2 else Color("51965e30"))
    var grass := PackedVector2Array()
    var highlights := PackedVector2Array()
    for i in 680:
        var p := Vector2(rng.randf()*1440,105+rng.randf()*645)
        var pair := PackedVector2Array([p+Vector2(-3,-4),p,p,p+Vector2(2,-6)])
        if i%2: grass.append_array(pair)
        else: highlights.append_array(pair)
        if i%6 == 1:
            ball(p+Vector2(1,-5),2.5,Color("fff3bb"))
            ball(p+Vector2(5,-3),1.6,Color("f7ba6e"))
    draw_multiline(grass,Color("43884c82"),1.8,true)
    draw_multiline(highlights,Color("ebff9499"),1.8,true)
    if road.is_empty(): return
    draw_polyline(road,Color("447854"),93,true)
    draw_polyline(road,Color("6b9149"),88,true)
    draw_polyline(road,Color("c59258"),80,true)
    draw_polyline(road,Color("ecc27e"),73,true)
    draw_polyline(road,Color("f5ce89"),58,true)
    for i in 620:
        var p := road[rng.randi_range(0,road.size()-1)] + Vector2.from_angle(rng.randf()*TAU)*rng.randf_range(0,34)
        oval(p,rng.randf_range(1,6),rng.randf_range(1,3),Color("c5824c63") if i%2 else Color("fff2ad9f"))
    for i in range(8,road.size()-3,14):
        var p := road[i]
        draw_set_transform(p,(road[i+1]-road[i-1]).angle())
        draw_polyline([Vector2(-5,-8),Vector2(4,0),Vector2(-5,8)],Color("ffefafc9"),4,true)
        draw_set_transform(Vector2.ZERO)
    for i in 180:
        var p := Vector2(rng.randf()*1440, 144+rng.randf()*600)
        if free_ground(p,20):
            if i%4 == 0: stone(p,rng.randf_range(.45,1))
            else:
                oval(p,17,6,Color("32634b4f"))
                for x in [-9,6,0]:
                    ball(p+Vector2(x,-6-abs(x)*.3),rng.randf_range(7,12),Color("4b9652"))
                    ball(p+Vector2(x-2,-11-abs(x)*.3),6,Color("68a942"))
    for row in [107,151,767,808]:
        for x in range(-12,1490,36):
            var p := Vector2(x+rng.randf()*20,row+rng.randf_range(-16,15))
            if free_ground(p,44): fir(p,rng.randf_range(.65,1.45),rng.randf())
    for y in range(150,800,46):
        for x in [0,44,1390,1440]:
            var p := Vector2(x+rng.randf_range(-25,25),y)
            if free_ground(p,50): fir(p,rng.randf_range(.78,1.68),rng.randf())
    for p in plots:
        oval(p+Vector2(0,9),52,33,Color("3c683d7f"))
        oval(p+Vector2(0,5),47,31,Color("7b613c"))
        oval(p,47,30,Color("ffe3a0"))
        oval(p,42,26,Color("b8864d"))
        oval(p,39,23,Color("dcac67"))
    gate(road[0])
    home(road[-1])
