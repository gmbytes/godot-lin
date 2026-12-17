extends SceneTree
## Keep the private key out of the Godot project and all distributable folders.
const SHA := HashingContext.HASH_SHA256
var crypto := Crypto.new()

func _initialize() -> void:
    quit(1)
    var args := OS.get_cmdline_user_args()
    if args.size() != 5:
        return
    if process_release(args[0], args[1], args[2], args[3], int(args[4])):
        print("CRYPTO_OK")
        quit(0)

func store(path: String, data: PackedByteArray) -> bool:
    var file := FileAccess.open(path, FileAccess.WRITE)
    if not file:
        return false
    file.store_buffer(data)
    file.close()
    return FileAccess.get_file_as_bytes(path) == data

func process_release(action: String, root: String, folder: String, keys: String, version: int) -> bool:
    var path := keys + "/dev_signing_key.pem"
    var pub := root + "/public.txt"
    var key := CryptoKey.new()
    var raw := FileAccess.get_file_as_string(folder + "/manifest.json")
    var manifest: Variant = JSON.parse_string(raw)
    var identity: Variant = JSON.parse_string(FileAccess.get_file_as_string(root + "/identity.json"))
    if not manifest is Dictionary or not identity is Dictionary:
        return false
    for field in identity:
        if manifest.get(field) != identity[field]:
            push_error("Fixed identity changed: " + field)
            return false
    var signature := folder + "/manifest.sig"
    var digest := raw.sha256_buffer()
    if action == "verify":
        return key.load_from_string(FileAccess.get_file_as_string(pub), true) == OK and crypto.verify(SHA, digest, FileAccess.get_file_as_bytes(signature), key)
    for id in manifest.assets:
        var asset: String = manifest.assets[id].file
        for part in id.split("/"):
            if not part.is_valid_ascii_identifier():
                push_error("Invalid asset ID: " + id)
                return false
        if asset.ends_with(".json") and not JSON.parse_string(FileAccess.get_file_as_string(folder + "/resources/" + asset)) is Dictionary:
            push_error("Expected a JSON object: " + asset)
            return false
    if FileAccess.file_exists(path):
        if key.load_from_string(FileAccess.get_file_as_string(path)) != OK:
            return false
    elif FileAccess.file_exists(pub):
        push_error("Private signing key missing. Restore the original key in " + keys)
        return false
    elif action == "baseline":
        key = crypto.generate_rsa(2048)
        var tmp := path + "." + str(OS.get_process_id())
        if not store(tmp, key.save_to_string().to_utf8_buffer()) or FileAccess.file_exists(path) or DirAccess.rename_absolute(tmp, path) != OK:
            return false
    else:
        return false
    var public_pem := key.save_to_string(true)
    if FileAccess.file_exists(pub) and public_pem != FileAccess.get_file_as_string(pub):
        push_error("Signing key mismatch. Restore the matching private key before rebuilding.")
        return false
    if action == "baseline":
        if not store(pub, public_pem.to_utf8_buffer()):
            return false
    elif not FileAccess.file_exists(pub):
        return false
    var sig := crypto.sign(SHA, digest, key)
    if sig.is_empty() or not crypto.verify(SHA, digest, sig, key) or not store(signature, sig):
        return false
    if action == "release":
        var issued := int(Time.get_unix_time_from_system() * 1000)
        var current := root + "/feed/current.json"
        if FileAccess.file_exists(current):
            var prev: Variant = JSON.parse_string(FileAccess.get_file_as_string(current))
            if not prev is Dictionary or int(prev.get("issued", 0)) >= 9007199254740991:
                return false
            issued = maxi(issued, int(prev.get("issued", 0)) + 1)
        var release := digest.hex_encode()
        var message := "lin-update-v1|%s|%s|%d|%d" % [identity.build, release, version, issued]
        var proof := crypto.sign(SHA, message.sha256_buffer(), key)
        if proof.is_empty():
            return false
        var pointer := {"release": release, "version": version, "issued": issued, "signature": Marshalls.raw_to_base64(proof)}
        return store(folder.get_base_dir() + "/current.json", JSON.stringify(pointer).to_utf8_buffer())
    return true
