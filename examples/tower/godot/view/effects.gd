extends "res://view/brush.gd"
## 子节点位于 Enemies 之后，保持弹道与伤害数字覆盖敌人的绘制顺序。
const PALETTE := [Color("ffcd5c"),Color("80edff"),Color("ff8657"),Color("fff5ab"),Color("ffe881"),Color("ff837c"),Color("f8ffe2")]
const DARK := Color("253733")

func letters(p: Vector2,text: String,size: int,col: Color):
    var font: Font = get_parent().font
    var q := p-Vector2(55,0)
    draw_string_outline(font,q,text,HORIZONTAL_ALIGNMENT_CENTER,110,size,6,DARK)
    draw_string(font,q,text,HORIZONTAL_ALIGNMENT_CENTER,110,size,col)

func _draw():
    var units = get_parent()
    var frame: PackedInt32Array = units.frame
    var plots: PackedVector2Array = units.plots
    var spark: float = units.spark
    var accent: Color = units.accent
    if frame.size() < 79 or plots.size() != 8: return
    var off := 76 + 8 * frame[15]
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
