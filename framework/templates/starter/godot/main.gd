extends Node2D
const Runtime=preload("res://framework/game_bootstrap/runtime.gd")
var app:=Runtime.new()
var color:=Color.WHITE
var radius:=40
var best:=0
var buttons:Array[Button]=[]

func _ready():
    if not app.start(self,valid):
        push_error("GAME_INIT_FAILED")
        get_tree().quit(1)
        return
    $Target.draw.connect(draw_target)
    app.events.listen(&"point",on_point)
    app.releases.changed.connect(on_release)
    if not app.testing: best=int(app.state.read("record").get("best",0))
    for id in app.releases.manifest.profiles:
        var b:=Button.new()
        b.name="Profile"+id
        add_child(b)
        b.position=Vector2(370+buttons.size()*180,451)
        b.size=Vector2(162,60)
        b.text=app.data.config(str(app.releases.manifest.profiles[id].data).trim_prefix("config/")).name
        b.focus_mode=Control.FOCUS_NONE
        b.add_theme_font_size_override("font_size",19)
        b.pressed.connect(app.releases.select.bind(int(id)))
        buttons.append(b)
    on_release(0)
    if app.testing: load("res://tests/smoke.gd").new().run(self)

func valid(data:Dictionary) -> bool:
    return data.get("accent") is String and Color.html_is_valid(data.accent) and data.get("name") is String

func on_point(value):
    if int(value)>best:
        best=int(value)
        if not app.testing: app.state.write("record",{"best":best})
    redraw()

func on_release(version:int):
    app.data.set_language("en")
    color=Color(app.releases.data.accent)
    $Target/Core.texture=app.releases.catalog.texture("textures/star")
    $Score.add_theme_color_override("font_color",color)
    for b in buttons:
        var active:=b.name=="Profile"+str(version)
        var style:=StyleBoxFlat.new()
        style.set_corner_radius_all(14)
        style.bg_color=color if active else Color("183247")
        b.add_theme_stylebox_override("normal",style)
        b.add_theme_color_override("font_color",Color("102337") if active else Color.WHITE)
    redraw()

func redraw():
    radius=app.host.snapshot()[2]
    $Target/Hit.position=Vector2(-radius,-radius)
    $Target/Hit.size=Vector2(radius*2,radius*2)
    $Target.queue_redraw()
    queue_redraw()

func _physics_process(_delta):
    if app.started and not app.testing:
        # Lin moves the target transform. Its cached drawing travels with it.
        app.host.dispatch(2)

func _unhandled_input(event):
    if event is InputEventMouseButton and event.button_index==MOUSE_BUTTON_LEFT and event.pressed and event.position.y<433:
        app.host.dispatch(1,roundi(event.position.x),roundi(event.position.y))
        redraw()
        var view:=app.host.snapshot()
        print("STAR_TAP profile=",app.releases.active," radius=",view[2]," tick=",view[5]," fps=",Engine.get_frames_per_second())

func _draw():
    if not app.started: return
    var font:=ThemeDB.fallback_font
    var pale:=Color("c5d9ef")
    draw_string(font,Vector2(47,57),app.data.text("title"),HORIZONTAL_ALIGNMENT_LEFT,-1,32,color)
    draw_string(font,Vector2(192,54),app.data.text("hint"),HORIZONTAL_ALIGNMENT_LEFT,-1,21,pale)
    draw_line(Vector2(46,88),Vector2(914,88),Color("23425a"),2)
    draw_line(Vector2(46,428),Vector2(914,428),Color("23425a"),2)
    for i in 26:
        for j in 9: draw_rect(Rect2(63+33*i,119+34*j,2,2),Color("274259"))
    draw_string(font,Vector2(49,490),app.data.text("record")+"   "+str(best),HORIZONTAL_ALIGNMENT_LEFT,-1,23,pale)

func draw_target():
    $Target.draw_circle(Vector2.ZERO,radius+9,Color(color,.14),true,-1,true)
    $Target.draw_circle(Vector2.ZERO,radius,color,true,-1,true)
    $Target.draw_circle(Vector2.ZERO,radius-7,Color("152b3f"),true,-1,true)
