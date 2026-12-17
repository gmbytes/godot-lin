extends Node2D
## Shared antialiased mask for scenery, characters and effects.
## A textured quad avoids uploading a polygon for every small circle.
const DISC: Texture2D = preload("res://view/disc.tres")

func oval(center: Vector2, rx: float, ry: float, color: Color):
    draw_texture_rect(DISC, Rect2(center-Vector2(rx,ry),Vector2(rx*2,ry*2)),false,color)

func ball(center: Vector2, radius: float, color: Color):
    oval(center,radius,radius,color)

func quad(a: Vector2,b: Vector2,c: Vector2,d: Vector2,color: Color):
    draw_primitive(PackedVector2Array([a,b,c,d]),PackedColorArray([color,color,color,color]),PackedVector2Array())
