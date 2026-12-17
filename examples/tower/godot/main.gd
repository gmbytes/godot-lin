extends Node2D
## Rendering and input host for the upstream Lin simulation. Target viewport 1440 x 900.
const Runtime = preload("res://framework/game_bootstrap/runtime.gd")
const Backend = Runtime.Backend
const FONT = preload("res://fonts/meadow.ttf")
const CARD := ["风羽枭","霜花灵","焰尾狸"]
const INFO := ["迅捷连射","冰霜减速","范围灼击"]
const COLORS := [Color("ffd77c"),Color("a2e2ff"),Color("ffad7b")]
const WHITE := Color("fff9db")
const GOLD := Color("ffd66b")
const FADE := Color("b3d2b3")
const INK := Color("103d35")
const BASE := Color("143e36")
const TRAY := Color("275448")
const PALE := Color("d7f7b4")
const RULE_NAMES := ["初始","花期","盛放"]
var app:=Runtime.new()
var host:=app.host
var releases:=app.releases
var hit_radius:=61
var frame := PackedInt32Array()
var items: Array[Button] = []
var switches: Array[Button] = []
var title: Label
var hint: Label
var rate: Label
var play: Button
var speed: Button
var pause: Button
var auto_btn: Button
var upgrade: Button
var sell: Button
var panel: ColorRect
var status: Label
var detail: Label
var notice: Label
var busy := false
var testing := false
var playing := false
var flash := 0.0
var selected_drag := -1
var view_id := ""
var dialog := ""
var elapsed := 0
var demo_switch := 0

func valid_config(value:Dictionary) -> bool:
    return value.get("accent") is String and Color.html_is_valid(value.accent)

func _ready():
    $Units.font = FONT
    var ok:=app.start(self,valid_config)
    testing=app.testing
    if not ok:
        push_error("TOWER_INIT_FAILED")
        label("启动失败，请检查 Lin 扩展及资源清单",110,315,1220,100,34,Color.DARK_RED)
        if testing: get_tree().quit(1)
        return
    restore_results()
    hit_radius=host.snapshot(2)[0]
    var layout := host.snapshot(1)
    $Meadow.setup(layout)
    $Units.plots = $Meadow.plots
    frame = host.snapshot()
    make_ui()
    releases.changed.connect(on_version)
    update_frame()
    playing = true
    print("TOWER_READY ", OS.get_name()," ",Engine.get_architecture_name()," lbc=",releases.allows_code)
    if testing:
        playing = false
        load("res://tests/smoke.gd").new().run(self)
    elif "--preview" in OS.get_cmdline_user_args():
        playing = false
        if "--battle" in OS.get_cmdline_user_args():
            command(42)
            command(464)
            choose(1)
        await get_tree().process_frame
        await RenderingServer.frame_post_draw
        var file := "tower_battle.png" if "--battle" in OS.get_cmdline_user_args() else "tower.png"
        get_tree().quit(get_viewport().get_texture().get_image().save_png(ProjectSettings.globalize_path("res://../../../artifacts/"+file)))

func box(color: Color, edge := Color.TRANSPARENT, radius := 15) -> StyleBoxFlat:
    var style := StyleBoxFlat.new()
    style.bg_color = color
    style.set_corner_radius_all(radius)
    style.set_border_width_all(2)
    style.border_color = edge
    return style

func slab(x,y,w,h,shade: Color, parent: Node) -> Panel:
    var bg := Panel.new()
    parent.add_child(bg)
    bg.position = Vector2(x,y)
    bg.size = Vector2(w,h)
    bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
    var skin := box(shade,Color("142e2a88"),22)
    skin.shadow_offset = Vector2(0,5)
    skin.shadow_size = 3
    skin.shadow_color = Color("173d373c")
    bg.add_theme_stylebox_override("panel",skin)
    return bg

func label(text: String,x,y,w,h,pts: int,color:=WHITE, node:Label=null, parent:Node=null) -> Label:
    var l := Label.new() if node==null else node
    if node == null:
        if parent==null: $Hud.add_child(l)
        else: parent.add_child(l)
        l.text = text
    l.mouse_filter = Control.MOUSE_FILTER_IGNORE
    l.position = Vector2(x,y)
    l.size = Vector2(w,h)
    l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
    l.add_theme_color_override("font_color",color)
    l.add_theme_font_override("font",FONT)
    l.add_theme_font_size_override("font_size",pts)
    return l

func style(b: Button, bg:Color, fg:Color, edge:=Color.TRANSPARENT):
    for key in ["normal","hover","pressed"]:
        var color := bg.lightened(.075) if key=="hover" else (bg.darkened(.09) if key=="pressed" else bg)
        b.add_theme_stylebox_override(key,box(color,edge))
        b.add_theme_color_override("font_color" if key=="normal" else "font_"+key+"_color",fg)

func button(text:String,x,y,w,h,callback:Callable,pts:=23,parent:Node=null) -> Button:
    var b := Button.new()
    if parent==null: $Hud.add_child(b)
    else: parent.add_child(b)
    b.position = Vector2(x,y)
    b.size = Vector2(w,h)
    b.focus_mode = Control.FOCUS_NONE
    b.text = text
    b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
    b.add_theme_font_override("font",FONT)
    b.add_theme_font_size_override("font_size",pts)
    style(b,TRAY,WHITE)
    b.pressed.connect(callback)
    return b

func make_ui():
    slab(19,14,1402,76,BASE,$Hud)
    label("苔光防线",40,24,177,50,34,PALE)
    for spec in [["波次",241,$Wave,WHITE],["生命",441,$Life,Color("ffad97")],["金币",602,$Coins,GOLD],["击败",786,$Kills,WHITE]]:
        label(spec[0],spec[1],31,62,40,19,FADE)
        label("",spec[1]+59,24,109,50,28,spec[3],spec[2])
    auto_btn = button("演示",988,26,108,52,command.bind(42))
    speed = button("1×",1106,26,82,52,command.bind(45))
    pause = button("暂停",1198,26,113,52,command.bind(46))
    button("?",1321,26,76,52,show_help,28)
    slab(18,731,1404,152,BASE,$Hud)
    hint = label("",44,738,606,42,19,PALE)
    hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
    for i in 3:
        var card := button("",40+210*i,786,199,79,command.bind(20+i))
        card.button_down.connect(begin_drag.bind(i))
        card.button_up.connect(end_drag)
        items.append(card)
        label(CARD[i],52+210*i,788,100,39,23,INK)
        label(str(frame[frame.size()-3+i])+" 金",146+210*i,790,79,37,19,INK)
        label(INFO[i],52+210*i,825,116,30,17,INK)
        label(str(i+1),183+210*i,823,38,32,18,INK)
    title = label("",677,739,373,42,18,FADE)
    for i in 3:
        switches.append(button(RULE_NAMES[i],683+124*i,791,113,65,choose.bind(i),22))
    rate = label("",1064,737,339,45,19,GOLD)
    play = button("开始第 1 波",1074,786,322,78,primary,28)
    style(play,GOLD,INK)
    upgrade = button("升级",34,651,174,63,command.bind(40))
    sell = button("出售",218,651,174,63,command.bind(41))
    style(upgrade,PALE,INK)
    style(sell,BASE,WHITE)
    notice = label("",430,100,580,56,23,WHITE)
    notice.add_theme_stylebox_override("normal",box(Color("153d35ee")))
    notice.hide()

func begin_drag(index:int):
    selected_drag = index

func end_drag():
    if selected_drag < 0: return
    var target := plot_at(get_local_mouse_position())
    if target >= 0:
        command(20+selected_drag)
        command(30+target)
    selected_drag = -1

func update_frame():
    frame = host.snapshot()
    if frame.size()<79:
        playing = false
        push_error("Invalid Lin frame")
        return
    $Units.frame = frame
    var slot := frame[11]
    var flags := "%d.%d.%d.%d.%d.%d.%d.%d.%d" % [frame[0],frame[2],frame[10],slot,frame[12],frame[18],frame[19],releases.active,frame[21+7*slot] if slot>=0 else -1]
    if flags != view_id:
        view_id = flags
        for i in 3:
            style(items[i],COLORS[i].lightened(.27) if frame[10]==i else COLORS[i],INK,Color.WHITE if frame[10]==i else COLORS[i])
            style(switches[i],PALE if releases.active==i else TRAY,INK if releases.active==i else WHITE)
        speed.text = str(frame[12])+"×"
        pause.text = "继续" if frame[18] else "暂停"
        auto_btn.text = "接管" if frame[19] else "演示"
        upgrade.visible = slot>=0
        sell.visible = slot>=0
        if slot>=0:
            var o := 20+slot*7
            var rank := frame[o+1]
            upgrade.text = "升级  "+str(frame[o+5])+" 金" if rank<3 else "已满级"
            upgrade.disabled = rank>=3
            sell.text = "出售  "+str(frame[o+6])+" 金"
            hint.text = CARD[frame[o]]+"   /   "+str(rank)+" 星      点击其他地基切换选择"
        elif frame[10]>=0: hint.text = "已选 "+CARD[frame[10]]+"     点击空地基建造"
        elif frame[19]: hint.text = "自动演示中     点击「接管」继续本局"
        else: hint.text = "选择守卫，再点「＋」地基建造"
        title.text = "规则切换   /   "+("Lin 热更新" if releases.allows_code else "内置规则")
        $Units.accent = Color(releases.data.accent)
    if frame[0] == 0: play.text = "开始第 "+str(frame[2]+1)+" 波"
    elif frame[0] >= 2: play.text = "重新开局"
    elif frame[7]>0: play.text = "星落   "+str(ceili(frame[7]/60.0))+" 秒"
    else: play.text = "释放星落"
    if frame[18]: play.text = "继续战斗"
    rate.text = "风羽枭  "+str(frame[13])+" 伤害    ·    奖励  "+str(frame[14])+" 金"
    if frame[0]>=2 and host.dispatch(61)==1:
        var record:=host.snapshot(3)
        if not app.state.write("results",{"wins":record[0],"best_kills":record[1]}):
            app.log.info("Records","Could not save the completed round")
        if dialog=="" and not testing:
            show_dialog("胜利" if frame[0]==2 else "防线失守","击败 %d 只怪物     剩余生命 %d\n通关 %d 次     最高击败 %d 只" % [frame[5],frame[3],record[0],record[1]],"重新开局")

func restore_results():
    var record:=app.state.read("results")
    var wins:Variant=record.get("wins",0)
    var best:Variant=record.get("best_kills",0)
    if (wins is int or wins is float) and (best is int or best is float):
        host.dispatch(60,int(wins),int(best))

func tip(text:String):
    notice.text = text
    notice.show()
    flash = 1.7

func command(op:int) -> int:
    if busy: return -1
    var code := host.dispatch(op)
    if code < 0:
        if code == -6: tip("请先选择一名守卫")
        elif code == -7: tip("金币不足或操作不可用")
        elif code == -8: tip("等待敌人进入战场或技能冷却")
    update_frame()
    if not testing and op>=20 and op<=46:
        print("TOWER_INPUT op=",op," result=",code," tick=",frame[1]," coins=",frame[4]," kills=",frame[5]," paused=",frame[18])
    return code

func on_version(_id:int):
    hit_radius=host.snapshot(2)[0]
    view_id=""
    update_frame()

func choose(index:int) -> bool:
    if busy: return false
    busy = true
    var ok := releases.select(index)
    busy = false
    if ok:
        hit_radius=host.snapshot(2)[0]
        $Units.spark = 1.0
        tip(("已回滚   " if index == 0 else "已切换   ")+RULE_NAMES[index]+"规则")
    else: tip("更新失败，保留已验证的规则")
    update_frame()
    if not testing:
        print("TOWER_PROFILE id=",releases.active," damage=",frame[13]," reward=",frame[14]," tick=",frame[1]," success=",ok," fps=",Engine.get_frames_per_second())
    return ok

func primary():
    if frame[0]>=2: restart()
    elif frame[18]: command(46)
    else: command(44)

func restart():
    close_dialog()
    command(Backend.RESET)
    restore_results()
    choose(0)
    demo_switch = 0
    elapsed = 0

func close_dialog():
    if is_instance_valid(panel):
        app.ui.close(&"dialog")
        panel = null
    dialog = ""

func show_help():
    if dialog!="":
        close_dialog()
        return
    show_dialog("守住树屋","建造守卫，抵御 8 波来袭的史莱姆。第 4、8 波有首领。\n点守卫可升级或出售。空格开波或释放星落。\n1 / 2 / 3 选守卫     U 升级     S 出售     P 暂停     X 倍速\nF2 演示     F5 花期     F6 回滚     H 战报     F1 帮助","返回战场")

func show_stats():
    if dialog!="":
        close_dialog()
        return
    var record:=host.snapshot(3)
    show_dialog("对局战报","%s     规则 %s     帧 %d\n最近命中 %d    最近奖励 %d    漏怪 %d\n已击败 %d    生命 %d    金币 %d\n通关 %d 次     最高击败 %d 只" % [OS.get_name(),RULE_NAMES[releases.active],frame[1],frame[8],frame[9],frame[6],frame[5],frame[3],frame[4],record[0],record[1]],"返回战场")

func show_dialog(heading:String,body:String,caption:String):
    dialog = heading
    panel = ColorRect.new()
    app.ui.show_view(&"dialog",panel)
    panel.color = Color("0e271c99")
    panel.size = Vector2(1440,900)
    slab(300,218,840,454,BASE,panel)
    status = label(heading,320,240,800,68,38,GOLD,null,panel)
    detail = label(body,320,318,800,215,23,WHITE,null,panel)
    var b := button(caption,577,565,286,68,restart if frame[0]>=2 else close_dialog,25,panel)
    style(b,PALE,INK)

func plot_at(p:Vector2) -> int:
    for i in 8:
        var delta:Vector2 = p-$Meadow.plots[i]
        if frame[21+i*7]>0: delta.y += 24
        if delta.length() < hit_radius: return i
    return -1

func _unhandled_input(event):
    if not playing: return
    if event is InputEventKey and event.pressed and not event.echo:
        if dialog!="":
            if event.keycode in [KEY_ESCAPE,KEY_H,KEY_F1]: close_dialog()
            return
        match event.keycode:
            KEY_1,KEY_2,KEY_3: command(20+event.keycode-KEY_1)
            KEY_SPACE: primary()
            KEY_U: command(40)
            KEY_S: command(41)
            KEY_P: command(46)
            KEY_X: command(45)
            KEY_ESCAPE: command(43)
            KEY_F2: command(42)
            KEY_F5: choose(1)
            KEY_F6: choose(0)
            KEY_H: show_stats()
            KEY_F1: show_help()
    if dialog!="": return
    if event is InputEventMouseMotion: $Units.hover = plot_at(event.position)
    if event is InputEventMouseButton and event.pressed:
        var target := plot_at(event.position)
        if event.button_index == MOUSE_BUTTON_LEFT and target>=0: command(30+target)
        elif event.button_index == MOUSE_BUTTON_RIGHT: command(43)

func _physics_process(dt):
    if not playing or busy or dialog!="": return
    flash -= dt
    if flash<=0: notice.hide()
    if frame[18] or frame[0]>=2: return
    if frame[19]:
        elapsed += frame[12]
        if demo_switch == 0 and elapsed >= 324:
            choose(1)
            demo_switch = 1
        elif demo_switch == 1 and elapsed >= 535:
            choose(0)
            demo_switch = 2
    command(11)
