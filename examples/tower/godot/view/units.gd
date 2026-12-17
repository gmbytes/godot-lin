extends "res://view/brush.gd"
## Original vector artwork. The values in every frame are copied out of Lin.
const PALETTE := [Color("ffcd5c"),Color("80edff"),Color("ff8657"),Color("fff5ab"),Color("ffe881"),Color("ff837c"),Color("f8ffe2")]
const DARK := Color("253733")
var plots := PackedVector2Array()
var frame := PackedInt32Array()
var accent := Color("fff5b4")
var font: Font
var time := 0.0
var hover := -1
var spark := 0.0

func _process(delta):
    spark = maxf(0,spark-delta)
    if frame.size() > 18 and not frame[18]: time += delta
    queue_redraw()
    for i in $Enemies.get_child_count(): $Enemies.get_child(i).queue_redraw()
    $Effects.queue_redraw()

func guard(p: Vector2, kind: int, rank: int, face: float, zoom: float):
    draw_set_transform(p,0,Vector2.ONE*zoom)
    var tint: Color = PALETTE[kind]
    var shell: Color = [Color("a76538"),Color("369bbb"),Color("db5a2c")][kind]
    oval(Vector2(0,2),34,12,Color("64452777"))
    for side in [-1,1]:
        var dx: float = side
        oval(Vector2(12*dx,-4),9,5,Color("eda744"))
        draw_colored_polygon([Vector2(12*dx,-20),Vector2(38*dx,-11),Vector2(30*dx,-40),Vector2(7*dx,-51)],shell.darkened(.2))
    ball(Vector2(0,-30),26,shell)
    oval(Vector2(0,-23),17,15,Color("ffedcc"))
    if kind == 1:
        for i in 6:
            var a := TAU*i/6.0+time*.34
            var leaf := Vector2.from_angle(a)
            var n := leaf.orthogonal()*12
            var middle := Vector2(0,-55)
            draw_colored_polygon([middle+leaf*16,middle+leaf*32+n,middle+leaf*45,middle+leaf*32-n],Color("a4f5fa"))
    else:
        for side in [-1,1]:
            var tip := Vector2(side*(25 if kind==2 else 31),-96 if kind==2 else -82)
            draw_colored_polygon([Vector2(1,-62),tip,Vector2(side*32,-45)],shell.darkened(.24))
            draw_colored_polygon([Vector2(9*side,-62),tip+Vector2(0,8),Vector2(side*26,-52)],tint)
    oval(Vector2(0,-53),33,28,shell.darkened(.18))
    oval(Vector2(0,-56),32,26,shell)
    for side in [-1,1]:
        var eye := Vector2(side*13,-54)
        ball(eye,15,Color("fff1ce") if kind != 1 else Color("e9ffff"))
        ball(eye+Vector2(face*3,0),8,DARK)
        ball(eye+Vector2(face*3-2,-3),2.8,Color.WHITE)
    if kind == 0:
        draw_colored_polygon([Vector2(-7,-46),Vector2(7,-46),Vector2(0,-35)],tint)
    elif kind == 2:
        ball(Vector2(0,-43),5,DARK)
    else:
        ball(Vector2(0,-76),7,Color.WHITE)
    for i in rank:
        var pos := Vector2((i-(rank-1)*.5)*15,13)
        ball(pos,6,DARK)
        ball(pos,4,tint)
    draw_set_transform(Vector2.ZERO)

func _draw():
    if frame.size() < 79 or plots.size()!=8: return
    var selected := frame[11]
    if selected >= 0:
        var radius := frame[20+selected*7+4]
        ball(plots[selected],radius,Color(1,1,.72,.15))
        draw_arc(plots[selected],radius,0,TAU,96,Color("fff9bfe0"),3,true)
    for i in 8:
        var p := plots[i]
        var o := 20+i*7
        if i == selected or i == hover:
            draw_arc(p,53,0,TAU,48,Color("fff9bf"),3,true)
        if frame[o+1]>0:
            guard(p,frame[o],frame[o+1],frame[o+3]/100.0,1+frame[o+2]*.006)
        else:
            var c := Color("fffdc0") if frame[10] >= 0 else Color("ffdf9b")
            draw_line(p-Vector2(11,0),p+Vector2(11,0),c,5,true)
            draw_line(p-Vector2(0,10),p+Vector2(0,10),c,5,true)
