extends "res://view/brush.gd"
## 坐标由 Lin 直接写入 Node2D。绘制时只读本帧的种类、血量和状态。
const MOBS := [Color("9361dc"),Color("ed6b9a"),Color("5984b3"),Color("9545b5")]
const DARK := Color("253733")

func _draw():
    var units = get_parent().get_parent()
    var frame: PackedInt32Array = units.frame
    if frame.size() < 79 or get_index() >= frame[15]: return
    var o := 76 + 8 * get_index()
    var time: float = units.time
    var k := frame[o]
    var bob := sin(time*8 + frame[o+7]*3)
    var z: float = [1.0,.8,1.18,1.55][k]
    draw_set_transform(Vector2.ZERO,0,Vector2(z,z))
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
