extends CanvasLayer
## Optional local diagnostics. No connection to an external debugger or data export.
var _pages:Dictionary={}
var _active:=&""
var _body:=Label.new()
var _timer:=0.0
var enabled:=false

func _ready():
    layer=90
    visible=false
    _body.position=Vector2(12,12)
    _body.size=Vector2(610,320)
    _body.clip_text=true
    _body.mouse_filter=Control.MOUSE_FILTER_IGNORE
    _body.add_theme_font_size_override("font_size",16)
    var bg:=StyleBoxFlat.new()
    bg.bg_color=Color("091622ee")
    bg.set_content_margin_all(15)
    bg.set_corner_radius_all(8)
    _body.add_theme_stylebox_override("normal",bg)
    add_child(_body)

func add_page(id:StringName,provider:Callable) -> bool:
    if id==&"" or _pages.has(id) or not provider.is_valid(): return false
    _pages[id]=provider
    if _active==&"": _active=id
    return true

func remove_page(id:StringName):
    _pages.erase(id)
    if id==_active: _active=_pages.keys()[0] if not _pages.is_empty() else &""

func page(id:StringName) -> String:
    if _pages.has(id) and _pages[id].is_valid(): return str(_pages[id].call())
    return ""

func _input(event):
    if not enabled or not event is InputEventKey or not event.pressed or event.echo: return
    if event.keycode==KEY_F3:
        visible=not visible
    elif visible and event.keycode==KEY_TAB and not _pages.is_empty():
        var keys:=_pages.keys()
        _active=keys[(keys.find(_active)+1)%keys.size()]
    else: return
    _timer=0
    get_viewport().set_input_as_handled()

func _process(delta):
    if not visible or not enabled: return
    _timer-=delta
    if _timer<=0:
        _timer=.25
        _body.text="F3   |   TAB     "+str(_active)+"\n\n"+page(_active)

func clear():
    visible=false
    _pages.clear()
