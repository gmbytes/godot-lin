extends "res://view/brush.gd"
## Original vector artwork. The values in every frame are copied out of Lin.
const PALETTE := [Color("ffcd5c"),Color("80edff"),Color("ff8657"),Color("fff5ab"),Color("ffe881"),Color("ff837c"),Color("f8ffe2")]
const MOBS := [Color("9361dc"),Color("ed6b9a"),Color("5984b3"),Color("9545b5")]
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

func letters(p: Vector2,text: String,size: int,col: Color):
    var q := p-Vector2(55,0)
    draw_string_outline(font,q,text,HORIZONTAL_ALIGNMENT_CENTER,110,size,6,DARK)
    draw_string(font,q,text,HORIZONTAL_ALIGNMENT_CENTER,110,size,col)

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

func slime(o: int):
    var k := frame[o]
    var p := Vector2(frame[o+1],frame[o+2])
    var bob := sin(time*8 + frame[o+7]*3)
    var z: float = [1.0,.8,1.18,1.55][k]
    draw_set_transform(p,0,Vector2(z,z))
    oval(Vector2(0,4),24,8,Color("82583355"))
    var color: Color = MOBS[k].lightened(.5 if frame[o+6] > 0 else .0)
    var pos := Vector2(0,-12-bob*2)
    oval(pos,23,21+bob*1.5,color.darkened(.32))
    oval(pos-Vector2(0,2),21,19+bob*1.5,color)
    for side in [-1,1]:
        var eye := pos+Vector2(8*side,0)
        ball(eye,4.2,Color("2c2239"))
        ball(eye+Vector2(-1,-1),1.3,Color.WHITE)
        oval(eye+Vector2(side*5,5),3,1.7,Color("ffbbcb"))
    oval(pos-Vector2(7,13),6,3,Color(1,1,1,.45))
    draw_arc(pos+Vector2(0,3),3,0,PI,8,DARK,1.8,true)
    if k == 3:
        draw_colored_polygon([Vector2(-14,-29),Vector2(-20,-49),Vector2(-7,-40),Vector2(0,-53),Vector2(8,-40),Vector2(18,-49),Vector2(13,-29)],Color("ffcf4c"))
        ball(Vector2(0,-36),4,Color("fc6267"))
    elif k == 2:
        draw_arc(pos,22,PI,TAU,20,Color("384968"),9,true)
        draw_arc(pos,20,PI,TAU,20,Color("80abc9"),5,true)
    elif k == 1:
        for j in 2: draw_line(Vector2(-30,-9-j*6),Vector2(-19,-9-j*6),Color.WHITE,2)
    if frame[o+5] > 0:
        draw_arc(pos,26,0,TAU,36,Color("9feeff"),2.5,true)
    var top := -61 if k == 3 else -45
    draw_rect(Rect2(-20,top,40,7),DARK)
    draw_rect(Rect2(-18,top+2,36.0*frame[o+3]/maxi(frame[o+4],1),3),Color("a1fd8e"))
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
    var off := 76
    for i in frame[15]:
        slime(off)
        off += 8
    for i in frame[16]:
        var f := frame[off+3]/float(frame[off+4])
        var p := Vector2(frame[off+1],frame[off+2] - 45*sin(PI*f))
        var col: Color = PALETTE[frame[off]]
        ball(p,13,Color(col,.42))
        ball(p,7,col)
        ball(p,4,Color.WHITE)
        off += 5
    for i in frame[17]:
        var k := frame[off]
        var p := Vector2(frame[off+1],frame[off+2])
        var t := frame[off+4]/float(frame[off+5])
        var color: Color = PALETTE[k]
        if t < .45: draw_arc(p,10+70*t,0,TAU,32,Color(color,1-2*t),3,true)
        if k != 6 and t < .87:
            letters(p+Vector2(0,-37-48*t-(26 if k==4 else 0)),("+" if k==4 else "−")+str(frame[off+3]),19,color)
        off += 6
    if spark > 0:
        for i in 8:
            draw_arc(plots[i],52+(1.0-spark)*40,0,TAU,40,Color(accent,spark),3,true)
