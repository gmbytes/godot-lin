extends Button
## Godot 负责圆形命中区。pressed 的连接与得分逻辑在 Lin 中。
func _has_point(point: Vector2) -> bool:
    var center := size * 0.5
    return point.distance_squared_to(center) <= center.x * center.x
