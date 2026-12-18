// Godot's own .NET bindings. No external packages or application code.
using Godot;
using System.Runtime.InteropServices;

public partial class Official : Node
{
    private Node3D target;
    private Label caption;
    private Button action;

    public override void _Ready()
    {
        target = GetNode<Node3D>("../Probe");
        caption = GetNode<Label>("../Caption");
        action = GetNode<Button>("../Action");
        GD.Print("BENCH_CSHARP " + RuntimeInformation.FrameworkDescription + " " + RuntimeInformation.ProcessArchitecture);
    }

    public long Measure(long op, string text, long count, bool cached)
    {
        using var shared = cached ? new StringName(text) : null;
        ulong start = Time.GetTicksUsec();
        switch (op)
        {
            case 1:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using var value = target.Call(shared ?? temporary);
                    if (!value.AsBool()) return -4;
                }
                break;
            case 2:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using Variant type = "Node3D";
                    using var value = target.Call(shared ?? temporary, type);
                    if (!value.AsBool()) return -4;
                }
                break;
            case 3:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using var value = caption.Call(shared ?? temporary);
                    if (value.AsString() != "LinAlpha") return -4;
                }
                break;
            case 4:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    target.Set(shared ?? temporary, (i & 1) == 0 ? 9 : 11);
                }
                break;
            case 5:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using var value = target.Get(shared ?? temporary);
                    if (value.AsInt64() != 7) return -4;
                }
                break;
            case 6:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    target.Set(shared ?? temporary, (i & 1) == 0);
                }
                break;
            case 7:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using var value = target.Get(shared ?? temporary);
                    if (!value.AsBool()) return -4;
                }
                break;
            case 8:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using Variant value = (i & 1) == 0 ? "LinAlpha" : "LinBravo";
                    caption.Set(shared ?? temporary, value);
                }
                break;
            case 9:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using var value = caption.Get(shared ?? temporary);
                    if (value.AsString() != "LinAlpha") return -4;
                }
                break;
            case 10:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    target.Set(shared ?? temporary, (i & 1) == 0 ? new Vector3(1, 2, 3) : new Vector3(4, 5, 6));
                }
                break;
            case 11:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    using var value = target.Get(shared ?? temporary);
                    if (value.AsVector3() != new Vector3(1, 2, 3)) return -4;
                }
                break;
            case 12:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    if (!action.HasSignal(shared ?? temporary)) return -4;
                }
                break;
            case 13:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    if (action.HasSignal(shared ?? temporary)) return -4;
                }
                break;
            case 14:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    target.CallDeferred(shared ?? temporary);
                }
                break;
            case 15:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    if (action.EmitSignal(shared ?? temporary) != Error.Ok) return -4;
                }
                break;
            case 16:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    if (action.EmitSignal(shared ?? temporary, true) != Error.Ok) return -4;
                }
                break;
            case 17:
                for (int i = 0; i < count; i++)
                {
                    using var temporary = cached ? null : new StringName(text);
                    target.SetDeferred(shared ?? temporary, 11);
                }
                break;
            case 18:
                for (int i = 0; i < count; i++) target.Translate(new Vector3(1, 0, 0));
                break;
            case 19:
                for (int i = 0; i < count; i++) target.Rotation = (i & 1) == 0 ? Vector3.Zero : new Vector3(0, 0.125f, 0);
                break;
            case 20:
                for (int i = 0; i < count; i++) if (target.Rotation.Y != 0.125f) return -4;
                break;
            case 21:
                for (int i = 0; i < count; i++) target.Visible = (i & 1) == 0;
                break;
            case 22:
                for (int i = 0; i < count; i++) if (!target.Visible) return -4;
                break;
            case 23:
                for (int i = 0; i < count; i++)
                {
                    using var value = new StringName((i & 1) == 0 ? "LinAlpha" : "LinBravo");
                    target.Name = value;
                }
                break;
            case 24:
                for (int i = 0; i < count; i++)
                {
                    using var value = target.Name;
                    if (value.IsEmpty) return -4;
                }
                break;
            case 25:
                for (int i = 0; i < count; i++) target.ProcessPriority = (i & 1) == 0 ? 9 : 11;
                break;
            case 26:
                for (int i = 0; i < count; i++) if (target.ProcessPriority != 7) return -4;
                break;
            default: return -7;
        }
        return (long)(Time.GetTicksUsec() - start);
    }
}
