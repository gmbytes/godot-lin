extends SceneTree
## Run the upstream exporter in the throwaway project, never in the source game.
const Exporter=preload("res://addons/godot_mini_game/exporter.gd")

func _initialize():
    call_deferred("run")

func run():
    var args:=OS.get_cmdline_user_args()
    if args.size()!=3:
        quit(2)
        return
    var exporter=Exporter.new()
    exporter.log_callback=func(line): print(line)
    var err:=await exporter.export_mini_game("wechat",args[1],args[2],"Web",args[0])
    if err!=OK:
        printerr("MINI_EXPORT_FAILED ",error_string(err))
        quit(1)
        return
    print("MINI_EXPORT_OK ",args[0])
    quit(0)
