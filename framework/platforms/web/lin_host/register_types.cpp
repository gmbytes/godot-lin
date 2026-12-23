// The Web template only adapts Godot's Variant ABI to a second WASM memory.
// Game, input policy, services and scene code live in Lin.
#include "register_types.h"
#include "core/object/class_db.h"
#include "core/config/engine.h"
#include "scene/2d/node_2d.h"
#include <emscripten.h>

EM_JS(void, attach_lin, (), {
    const host = globalThis.LinGame;
    if (!host) throw Error("Missing Lin WASM host");
    host.attach({
        memory: () => HEAPU8.buffer,
        alloc: n => _malloc(n),
        free: p => _free(p),
        top: Module["_lin_top"], pop: Module["_lin_pop"], type: Module["_lin_type"],
        put: Module["_lin_put"], get: Module["_lin_get"], call: Module["_lin_call"],
        keep: Module["_lin_keep"], drop: Module["_lin_drop"],
        signal: Module["_lin_signal"]
    });
});

EM_JS(void, emit_lin, (int what, int first, int second), {
    globalThis.LinGame.notify(what,first,second);
});

namespace {
constexpr int CAPACITY = 8192;
Variant stack[CAPACITY + 1];
int top = 0;
ObjectID lin_owner;
int serial = 1;
HashMap<ObjectID, int> tickets;
HashMap<int, ObjectID> ids;
HashMap<int, Variant> pinned;
HashMap<int, Callable> signals;
HashMap<int, Pair<ObjectID, StringName>> sources;

int remember(Object *obj) {
    if (!obj) return 0;
    const ObjectID id = obj->get_instance_id();
    if (const int *ticket = tickets.getptr(id)) return *ticket;
    if (serial == INT32_MAX) return 0;
    if ((serial & 63) == 0) {
        LocalVector<int> stale;
        for (const auto &entry : ids) {
            if (!ObjectDB::get_instance(entry.value)) stale.push_back(entry.key);
        }
        for (int key : stale) {
            tickets.erase(ids[key]);
            ids.erase(key);
        }
    }
    tickets[id] = ++serial;
    ids[serial] = id;
    return serial;
}

Object *resolve(int id) {
    const ObjectID *key = ids.getptr(id);
    return key ? ObjectDB::get_instance(*key) : nullptr;
}

int push(const Variant &value) {
    if (top >= CAPACITY) return 0;
    stack[++top] = value;
    return top;
}

template<typename T>
int read_value(const void *data, int n) {
    if (n != int(sizeof(T))) return 0;
    T tmp;
    memcpy(&tmp, data, sizeof(T));
    return push(tmp);
}

template<typename T>
int write_value(const Variant &value, void *dest, int n) {
    if (n != int(sizeof(T))) return -1;
    T tmp = value;
    memcpy(dest, &tmp, sizeof(T));
    return n;
}

class LinSignal : public CallableCustom {
    const int ticket;
    const ObjectID receiver;
public:
    LinSignal(int p_ticket) : ticket(p_ticket), receiver(lin_owner) {}
    uint32_t hash() const override { return uint32_t(ticket); }
    String get_as_text() const override { return "LinSignal"; }
    CompareEqualFunc get_compare_equal_func() const override {
        return [](const CallableCustom *a, const CallableCustom *b) { return a == b; };
    }
    CompareLessFunc get_compare_less_func() const override {
        return [](const CallableCustom *a, const CallableCustom *b) { return a < b; };
    }
    ObjectID get_object() const override { return receiver; }
    void call(const Variant **args, int argc, Variant &, Callable::CallError &error) const override {
        error.error = Callable::CallError::CALL_OK;
        if (!signals.has(ticket) || argc > 1 || lin_owner != receiver) return;
        int payload = 0;
        if (argc == 1) {
            if (args[0]->get_type() == Variant::BOOL) payload = bool(*args[0]);
            else if (args[0]->get_type() == Variant::OBJECT) payload = remember(args[0]->get_validated_object());
            else {
                const Variant::Type kind = args[0]->get_type();
                if (kind != Variant::INT && kind != Variant::FLOAT && kind != Variant::STRING && kind != Variant::STRING_NAME) return;
                const int mark = top;
                payload = push(*args[0]);
                if (!payload) return;
                emit_lin(-2, ticket, payload);
                while (top > mark) stack[top--] = Variant();
                return;
            }
        }
        emit_lin(-2, ticket, payload);
    }
};

void disconnect_signal(int ticket) {
    if (!sources.has(ticket)) return;
    const auto src = sources[ticket];
    Object *obj = ObjectDB::get_instance(src.first);
    if (obj && obj->is_connected(src.second, signals[ticket])) obj->disconnect(src.second, signals[ticket]);
    signals.erase(ticket);
    sources.erase(ticket);
}

void clear_host() {
    while (!sources.is_empty()) disconnect_signal(sources.begin()->key);
    while (top > 0) stack[top--] = Variant();
    pinned.clear();
    tickets.clear();
    ids.clear();
    lin_owner = ObjectID();
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int lin_top() { return top; }
EMSCRIPTEN_KEEPALIVE void lin_pop(int mark) {
    if (mark >= 0) while (top > mark) { stack[top] = Variant(); top--; }
}
EMSCRIPTEN_KEEPALIVE int lin_type(int i) {
    return i > 0 && i <= top ? int(stack[i].get_type()) : -1;
}
EMSCRIPTEN_KEEPALIVE int lin_keep(int i) {
    if (i <= 0 || i > top || pinned.size() >= 512 || serial == INT32_MAX) return 0;
    pinned[++serial] = stack[i];
    return serial;
}
EMSCRIPTEN_KEEPALIVE int lin_drop(int ticket) { return pinned.erase(ticket); }

EMSCRIPTEN_KEEPALIVE int lin_signal(int node, int name, int ticket, int action) {
    Object *src = resolve(node);
    if (action == 3) {
        disconnect_signal(ticket);
        return 1;
    }
    if (!src || lin_type(name) != Variant::STRING_NAME) return 0;
    StringName key = stack[name];
    if (action == 2) return signals.has(ticket) && src->is_connected(key, signals[ticket]);
    if (action != 1 || signals.has(ticket) || signals.size() >= 256 || !src->has_signal(key)) return 0;
    Callable cb(memnew(LinSignal(ticket)));
    if (src->connect(key, cb) != OK) return 0;
    signals[ticket] = cb;
    sources[ticket] = Pair<ObjectID, StringName>(src->get_instance_id(), key);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int lin_put(int kind, const void *data, int n) {
    if (n < 0 || n > 16777216 || (n && !data)) return 0;
    switch (kind) {
        case -2: {
            if (n != 4) return 0;
            const Variant *v = pinned.getptr(*static_cast<const int *>(data));
            return v ? push(*v) : 0;
        }
        case -1: {
            StringName name(String::utf8(static_cast<const char *>(data), n));
            Object *obj = Engine::get_singleton()->get_singleton_object(name);
            return obj ? push(obj) : 0;
        }
        case Variant::NIL: return push(Variant());
        case Variant::BOOL: return n == 1 ? push(*static_cast<const uint8_t *>(data) != 0) : 0;
        case Variant::INT: return read_value<int64_t>(data, n);
        case Variant::FLOAT: return read_value<double>(data, n);
        case Variant::STRING: return push(String::utf8(static_cast<const char *>(data), n));
        case Variant::STRING_NAME: return push(StringName(String::utf8(static_cast<const char *>(data), n)));
        case Variant::NODE_PATH: return push(NodePath(String::utf8(static_cast<const char *>(data), n)));
        case Variant::OBJECT: {
            if (n != 8) return 0;
            Object *obj = resolve(*static_cast<const int *>(data));
            return obj ? push(obj) : 0;
        }
        case Variant::PACKED_BYTE_ARRAY: {
            PackedByteArray bytes;
            if (bytes.resize(n) != OK) return 0;
            if (n) memcpy(bytes.ptrw(),data,n);
            return push(bytes);
        }
        case Variant::PACKED_VECTOR2_ARRAY: {
            PackedVector2Array pts;
            if (n % sizeof(Vector2) || pts.resize(n / sizeof(Vector2)) != OK) return 0;
            if (n) memcpy(pts.ptrw(),data,n);
            return push(pts);
        }
        case Variant::PACKED_COLOR_ARRAY: {
            PackedColorArray colors;
            if (n % sizeof(Color) || colors.resize(n / sizeof(Color)) != OK) return 0;
            if (n) memcpy(colors.ptrw(),data,n);
            return push(colors);
        }
        case Variant::VECTOR2: return read_value<Vector2>(data, n);
        case Variant::VECTOR2I: return read_value<Vector2i>(data, n);
        case Variant::RECT2: return read_value<Rect2>(data, n);
        case Variant::VECTOR3: return read_value<Vector3>(data, n);
        case Variant::QUATERNION: return read_value<Quaternion>(data, n);
        case Variant::COLOR: return read_value<Color>(data, n);
        case Variant::RECT2I: return read_value<Rect2i>(data, n);
        case Variant::VECTOR3I: return read_value<Vector3i>(data, n);
        case Variant::VECTOR4: return read_value<Vector4>(data, n);
        case Variant::VECTOR4I: return read_value<Vector4i>(data, n);
        case Variant::PLANE: return read_value<Plane>(data, n);
        case Variant::BASIS: return read_value<Basis>(data, n);
        case Variant::PROJECTION: return read_value<Projection>(data, n);
        case Variant::AABB: return read_value<AABB>(data, n);
        case Variant::TRANSFORM2D: return read_value<Transform2D>(data, n);
        case Variant::TRANSFORM3D: return read_value<Transform3D>(data, n);
        default: return 0;
    }
}

EMSCRIPTEN_KEEPALIVE int lin_get(int i, int kind, void *dest, int capacity) {
    if (lin_type(i) != kind || capacity < 0 || (capacity && !dest)) return -1;
    const Variant &v = stack[i];
    switch (kind) {
        case Variant::BOOL: return write_value<bool>(v,dest,capacity);
        case Variant::INT: return write_value<int64_t>(v,dest,capacity);
        case Variant::FLOAT: return write_value<double>(v,dest,capacity);
        case Variant::VECTOR2: return write_value<Vector2>(v,dest,capacity);
        case Variant::VECTOR2I: return write_value<Vector2i>(v,dest,capacity);
        case Variant::RECT2: return write_value<Rect2>(v,dest,capacity);
        case Variant::VECTOR3: return write_value<Vector3>(v,dest,capacity);
        case Variant::QUATERNION: return write_value<Quaternion>(v,dest,capacity);
        case Variant::COLOR: return write_value<Color>(v,dest,capacity);
        case Variant::RECT2I: return write_value<Rect2i>(v,dest,capacity);
        case Variant::VECTOR3I: return write_value<Vector3i>(v,dest,capacity);
        case Variant::VECTOR4: return write_value<Vector4>(v,dest,capacity);
        case Variant::VECTOR4I: return write_value<Vector4i>(v,dest,capacity);
        case Variant::PLANE: return write_value<Plane>(v,dest,capacity);
        case Variant::BASIS: return write_value<Basis>(v,dest,capacity);
        case Variant::PROJECTION: return write_value<Projection>(v,dest,capacity);
        case Variant::TRANSFORM2D: return write_value<Transform2D>(v,dest,capacity);
        case Variant::TRANSFORM3D: return write_value<Transform3D>(v,dest,capacity);
        case Variant::AABB: return write_value<AABB>(v,dest,capacity);
        case Variant::STRING: {
            const CharString text = String(v).utf8();
            if (capacity >= text.length() && text.length()) memcpy(dest,text.ptr(),text.length());
            return text.length();
        }
        case Variant::PACKED_BYTE_ARRAY: {
            PackedByteArray bytes = v;
            if (capacity >= bytes.size() && bytes.size()) memcpy(dest,bytes.ptr(),bytes.size());
            return bytes.size();
        }
        case Variant::OBJECT: {
            if (capacity != 8) return -1;
            const int64_t handle = remember(v.get_validated_object());
            memcpy(dest,&handle,8);
            return 8;
        }
        default: return -1;
    }
}

EMSCRIPTEN_KEEPALIVE int lin_call(int i, const char *name, int length, const int *slots, int count) {
    if (i <= 0 || i > top || top >= CAPACITY || count < 0 || count > 16 || length <= 0 || length > 256) return 0;
    const Variant *args[16];
    for (int j = 0; j < count; ++j) {
        if (slots[j] <= 0 || slots[j] > top) return 0;
        args[j] = &stack[slots[j]];
    }
    if (stack[i].get_type() == Variant::OBJECT && !stack[i].get_validated_object()) return 0;
    Callable::CallError error;
    Variant value;
    stack[i].callp(StringName(String::utf8(name,length)), args, count, value, error);
    return error.error == Callable::CallError::CALL_OK ? push(value) : 0;
}
}

class LinHost : public Node2D {
    GDCLASS(LinHost, Node2D);
protected:
    static void _bind_methods() {}
    void _notification(int what) {
        if (what == NOTIFICATION_READY) {
            ERR_FAIL_COND(lin_owner.is_valid());
            lin_owner = get_instance_id();
            ids[1] = lin_owner;
            tickets[lin_owner] = 1;
            attach_lin();
        }
        if (get_instance_id() != lin_owner) return;
        switch (what) {
            case NOTIFICATION_READY: case NOTIFICATION_PHYSICS_PROCESS:
            case NOTIFICATION_PROCESS: case NOTIFICATION_DRAW:
            case NOTIFICATION_APPLICATION_PAUSED: case NOTIFICATION_APPLICATION_RESUMED:
            case NOTIFICATION_APPLICATION_FOCUS_IN: case NOTIFICATION_APPLICATION_FOCUS_OUT:
            case NOTIFICATION_WM_SIZE_CHANGED: case NOTIFICATION_WM_CLOSE_REQUEST:
                emit_lin(what,0,0);
                break;
            case NOTIFICATION_EXIT_TREE:
                emit_lin(what,0,0);
                clear_host();
                break;
        }
    }
    void input(const Ref<InputEvent> &event) override {
        if (get_instance_id() == lin_owner && event.is_valid()) emit_lin(-3,remember(event.ptr()),0);
    }
    void unhandled_input(const Ref<InputEvent> &event) override {
        if (get_instance_id() == lin_owner && event.is_valid()) emit_lin(-1,remember(event.ptr()),0);
    }
};

void initialize_lin_host_module(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) GDREGISTER_CLASS(LinHost);
}

void uninitialize_lin_host_module(ModuleInitializationLevel level) {
    if (level == MODULE_INITIALIZATION_LEVEL_SCENE) clear_host();
}
