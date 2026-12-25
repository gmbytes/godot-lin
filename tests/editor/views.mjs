// Simulate edits made by an editor or an AI agent. All files live under a
// disposable project. Only the workspace tool may produce generated files.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {read,json,files} from '../../tools/shared/host.mjs'

// The language server and the AI inventory must describe the same compilation.
// No separate gen-view command is run before this check.
export function checkIndexedViews(id) {
    const base='bin/games/'+id+'/'
    const views=base+'generated/ui/'
    const source=base+'editor/windows_x86_64/source/'
    const catalog=json(views+'manifest.json')
    assert.equal(catalog.marker,'@lin')
    assert(catalog.signals.Button.some(h=>h.signal==='pressed' && h.payload===''))
    const names=['src/ui/generated_views.lin','services/generated_views.lin','src/generated_ui_dispatch.generated.lin']
    for(const page of catalog.pages) {
        if(page.nodes.length) names.push('src/ui_'+page.feature+'/ui_'+page.page+'.generated.lin')
        for(const node of page.nodes) for(const conn of node.connections) {
            const option=catalog.signals[node.type].find(h=>h.signal===conn.signal)
            assert(option,conn.handler)
            assert.equal(node.prefix+option.suffix,conn.handler)
            assert.equal(option.payload,conn.payload)
        }
    }
    assert.deepEqual([...files(views)].map(([name])=>name).filter(name=>name.endsWith('.lin')).sort(),names.sort())
    for(const name of names) assert.equal(read(views+name),read(source+name),name)
    console.log('PASS indexed UI inventory and Lin bindings',catalog.pages.length,'pages')
}

export function checkViews(dir,put,run) {
    const remove=file=>fs.unlinkSync(dir+'/'+file)
    const generate=pattern=>run(pattern,'gen-view')
    const base='games/blank/'
    const src=base+'game/features/shop/'
    const godot=base+'godot/features/shop/'
    const panel=godot+'ui_purchase.tscn', page=src+'ui_purchase.lin'
    const scene='[gd_scene format=3]\n[node name="Panel" type="Control"]\n'+
        '[node name="Decor" type="Label" parent="."]\nunique_name_in_owner = true\n'+
        'text = "[node name=\\"Fake\\"]"\n'+
        '[node name="Accept" type="Button" parent="." groups=[\n"qa", "@lin",\n]]\n'
    const code='import src.ui\n// pub fun PurchaseOnMissingPressed() {}\n'+
        'pub fun PurchaseConfig() -> ui.Config {\n'+
        '    ui.Config{layer:.Modal; focus:"Accept"; watch:ui.WATCH_COINS}\n}\n'+
        'pub fun PurchaseOnOpen(itemId: I64) {}\n'+
        'pub fun PurchaseOnAcceptPressed() { let example = "fun PurchaseOnFake() {}" }\n'
    const output=dir+'/bin/games/blank/generated/ui/'
    const api=output+'src/ui/generated_views.lin', glue=output+'services/generated_views.lin'
    const registry=output+'src/generated_ui_dispatch.generated.lin', inventory=output+'manifest.json'
    const nodes=output+'src/ui_shop/ui_purchase.generated.lin'
    // A fresh game has no authored page or signal dependencies. An editor
    // can still select an appropriate type and signature for its first node.
    generate()
    const empty=json(inventory)
    assert.deepEqual(empty.pages,[])
    assert.equal(empty.marker,'@lin')
    assert.deepEqual(empty.sharedPages.map(p=>p.request).sort(),['ConfirmPage','LoadingPage','RetryPage','SettingsPage'])
    assert(empty.lifecycle.some(h=>h.suffix==='OnOpen' && h.acceptsPageArgument))
    assert(empty.lifecycle.some(h=>h.suffix==='OnCreate' && !h.acceptsPageArgument))
    for(const [kind,name,payload] of [['LineEdit','text_submitted','String'],['Button','pressed',''],
        ['HSlider','value_changed','F64'],['OptionButton','item_selected','I64'],['CheckBox','toggled','Bool']]) {
        assert(empty.signals[kind].some(h=>h.signal===name && h.payload===payload),kind)
    }
    assert.doesNotMatch(read(glue),/BindSignal\(|LineEditApi|RangeApi/)
    const marker='bin/games/blank/generated/ui/.lin_generated'
    const previous=read(dir+'/'+marker)
    put(marker,'unmanaged')
    generate(/Refusing to replace unmanaged views/)
    assert.deepEqual(json(inventory),empty)
    put(marker,previous)
    const settings=read(dir+'/'+base+'game.json')
    const select=features=>put(base+'game.json',JSON.stringify({...JSON.parse(settings),features}))
    select(['ui_mount'])
    generate()
    assert.deepEqual(json(inventory).sharedPages,[])
    assert.doesNotMatch(read(api),/SettingsPage\(/)
    select(['unknown_page'])
    generate(/Unknown framework feature/)
    assert(!fs.existsSync(inventory))
    put(base+'game.json',settings)
    put(panel,scene)
    generate(/missing paired Lin file.*ui_purchase\.lin/)
    put(page,code)
    run()
    generate()
    const files=[api,glue,nodes,registry]
    const first=files.map(file=>read(file))
    const manifest=read(inventory)
    for(const source of first) assert.match(source,/^@file:NoGC$/m)
    assert.match(first[0],/PurchasePage\(itemId: I64\)/)
    assert.doesNotMatch(first[0],/godot\.Button|IsShopCommand/)
    assert.match(first[2],/pub accept: godot\.Button/)
    assert.doesNotMatch(first[2],/Decor|decor|Fake/)
    assert.match(first[1],/BindField\(id,root,0,"Accept","Button"\)/)
    assert.match(first[3],/\.Call\(ui_shop.PurchaseOnAcceptPressed\)/)
    const row=json(inventory).pages[0]
    assert.equal(row.argument,'itemId')
    assert.deepEqual(row.watch,['coins'])
    assert.equal(row.nodes.length,1)
    const pressed=json(inventory).signals.Button.find(s=>s.signal==='pressed')
    assert.equal(row.nodes[0].prefix+pressed.suffix,'PurchaseOnAcceptPressed')
    assert.equal(row.nodes[0].connections[0].handler,'PurchaseOnAcceptPressed')
    generate()
    assert.deepEqual(files.map(file=>read(file)),first)
    assert.equal(read(inventory),manifest)
    put(panel,scene.replace('Accept','Renamed'))
    generate(/missing @lin node Accept/)
    for(const file of [...files,inventory]) assert(!fs.existsSync(file),'stale output: '+file)

    for(const [source,error] of [
        [scene.replace('"@lin"','"@linBtn"'),/unknown group/],
        [scene.replace('"@lin"','@lin'),/quoted names/],
        [scene.replace('"qa",','"qa"'),/separate group names/],
        [scene.replace('groups=[','group=['),/expected groups=/],
        [scene+'groups = [&"@lin"]\n',/in the \[node .* header/],
        [scene.replace('"@lin"','"ui"'),/missing @lin node/],
        [scene.replace('type="Button"','type="Label"'),/unknown callback/],
        [scene.replace('parent="." groups','parent="Oops" groups'),/missing parent/],
        [scene+'[node name="Accept" type="CheckBox" parent="Decor" groups=["@lin"]]\n',/duplicate @lin field/],
        [scene+'[node name="Accept" type="Button" parent="."]\n',/duplicate scene node/],
        [scene+'[connection signal="pressed" from="Accept" to="." method="hide"]\n',/pressed is already connected/],
        [scene.replace('Accept','Let'),/invalid Lin field/],
        [scene.replace('Button','UnknownWidget'),/unsupported @lin type/],
    ]) { put(panel,source); generate(error) }
    put(panel,scene)
    for(const [source,error] of [
        [code.replaceAll('Purchase','Order'),/expected page prefix Purchase/],
        [code.replace('itemId: I64','itemId: String'),/one I64/],
        [code.replace('AcceptPressed','AcceptPressd'),/ui_purchase.lin:\d+.*unknown callback/],
        [code.replace('AcceptPressed()','AcceptPressed(value: Bool)'),/expects no payload/],
        [code.replace('pub fun PurchaseOnOpen','fun PurchaseOnOpen'),/must be pub/],
        [code.replace('ui.WATCH_COINS','ui.WATCH_COINS | ui.WATCH_COINS'),/invalid ui.Config field/],
        [code.replace('layer:.Modal','layer:.Modal; modal:false'),/Modal cannot disable/],
        [code.replace('layer:.Modal','layer:.Main'),/invalid UI root/],
        [code.replace('layer:.Modal','layer:.Modal; mount:"UIModal/../Card"'),/invalid or duplicate mount/],
        [code.replace('layer:.Modal','unknown:true'),/invalid ui.Config field/],
        [code.replace('ui.Config{','loadGame(); ui.Config{'),/expected pub fun/],
    ]) { put(page,source); generate(error) }
    put(page,code)
    put(src+'controller.lin','fun PurchaseOnAcceptPressed(g: ^Game) {}\n')
    generate(/duplicate UI handler/)
    put(src+'controller.lin','fun OldNameOnAcceptPressed(g: ^Game) {}')
    generate(/no matching UI page/)
    remove(src+'controller.lin')
    const service=base+'game/features/network/controller.lin'
    put(service,'fun NetworkOnTimeout(g: ^Game) {}\n')
    generate()
    assert.equal(read(inventory),manifest)
    remove(service)
    const child='[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://features/shop/card.tscn" id="p"]\n'
    put(godot+'card.tscn',scene)
    put(panel,child+'[node name="Outer" type="Control"]\n'+
        '[node name="Card" parent="." groups=["@lin"] instance=ExtResource("p")]\n')
    put(page,'// Unconfigured page with a nested instance.\n')
    generate()
    assert.match(read(nodes),/pub card: godot\.Control/)
    assert.doesNotMatch(read(nodes),/accept/)
    put(panel,child+'[node name="Panel" instance=ExtResource("p")]\n')
    put(page,code)
    generate()
    assert.equal(read(nodes),first[2])
    const inherited=json(inventory).pages[0].nodes[0]
    assert.equal(inherited.scene,'godot/features/shop/card.tscn')
    assert.match(scene.split('\n')[inherited.line-1],/^\[node name="Accept"/)
    put(panel,'[gd_scene format=3]\n[node name="Accept" type="Button" groups=[&"@lin"]]\n')
    generate()
    assert.match(read(glue),/BindField\(id,root,0,"\.","Button"\)/)
    assert.equal(json(inventory).pages[0].focus,'.')
    put(panel,scene.replace('parent="." groups','parent="Decor" groups'))
    generate()
    assert.match(read(glue),/"Decor\/Accept"/)
    assert.equal(read(nodes),first[2],'moving a control should not change its API')
    put(panel,scene)
    const mail=base+'game/features/mail/', letters=base+'godot/features/mail/'
    put(mail+'ui_letter.lin',code.replaceAll('Purchase','Letter'))
    put(letters+'ui_letter.tscn',scene)
    generate()
    assert.match(read(api),/LetterPage\(/)
    assert.equal(read(api).match(/pub const WATCH_COINS:/g).length,1)
    const other=output+'src/ui_mail/ui_letter.generated.lin'
    assert.match(read(other),/LetterNodes/)
    assert.doesNotMatch(read(other),/PurchaseNodes/)
    put(mail+'ui_purchase.lin','')
    put(letters+'ui_purchase.tscn',scene)
    generate(/duplicate UI page/)
    remove(mail+'ui_purchase.lin')
    remove(letters+'ui_purchase.tscn')
    const mounted=code.replace('layer:.Modal','layer:.Modal; mount:"UIModal/Existing"')
    put(page,mounted)
    put(mail+'ui_letter.lin',mounted.replaceAll('Purchase','Letter'))
    generate(/duplicate mount/)
    remove(letters+'ui_letter.tscn')
    generate(/missing paired ui_\*\.tscn/)
    remove(mail+'ui_letter.lin')
    remove(page)
    remove(panel)
    generate()
    assert(!fs.existsSync(nodes)&&!fs.existsSync(other))
    assert.deepEqual(json(inventory),empty)
    for(const file of [base+'ui.json',src+'ui.json']) {
        put(file,'{}')
        generate(/remove this file/)
        remove(file)
    }
    // A controller can receive Game, but signal payloads still come from Godot.
    // An AI layout edit should never need a hand-written method ID or type tag.
    const inputs={
        CheckBox:[['pressed','Pressed',''],['toggled','Toggled','Bool']],
        CheckButton:[['toggled','Toggled','Bool']],
        HSlider:[['value_changed','ValueChanged','F64']],
        VSlider:[['value_changed','ValueChanged','F64']],
        LineEdit:[['text_changed','TextChanged','String'],['text_submitted','TextSubmitted','String']],
        TextEdit:[['text_changed','TextChanged','']],
        OptionButton:[['item_selected','ItemSelected','I64']],
        AnimationPlayer:[['animation_finished','AnimationFinished','String']],
        TextureButton:[['button_down','ButtonDown',''],['button_up','ButtonUp','']],
        Timer:[['timeout','Timeout','']],
    }
    let form='[gd_scene format=3]\n[node name="Form" type="Control"]\n'
    let handlers='// Signals may have spaces and line breaks.\n'
    const expected=[]
    for(const [type,signals] of Object.entries(inputs)) {
        form+='[node name="Edit'+type+'" type="'+type+'" parent="." groups=["@lin"]]\n'
        for(const [signal,suffix,payload] of signals) {
            const name='PurchaseOnEdit'+type+suffix
            const args='g: ^Game'+(payload?',\n    value: '+payload:'')
            handlers+='fun '+name+'('+args+') -> Unit {}\n'
            expected.push([name,signal,payload])
        }
    }
    put(panel,form)
    put(page,'// Defaults\n')
    put(src+'controller.lin',handlers)
    generate()
    const formPage=json(inventory).pages[0]
    assert.equal(formPage.layer,'Page')
    assert.deepEqual(formPage.nodes.flatMap(f=>f.connections.map(c=>[c.handler,c.signal,c.payload])),expected)
    assert.match(read(registry),/\.GameCallString\(PurchaseOnEditLineEditTextSubmitted\)/)
    assert.match(read(glue),/RangeApi.OnValueChanged/)
    assert.match(read(glue),/LineEditApi.OnTextChanged/)
    assert.equal(read(glue).match(/!BindSignal\(/g).length,expected.length)
    put(src+'controller.lin',handlers.replace('value: F64','value: I64'))
    generate(/value_changed expects F64/)
    put(src+'controller.lin',handlers.replace('value: String','value: Bool'))
    generate(/text_changed expects String/)
    remove(src+'controller.lin')
    remove(page)
    remove(panel)

    // The two blocks in the copied guide must form a working page as written.
    const guide=read(dir+'/'+base+'framework_rules.md').replaceAll('\r','')
    const sample=type=>guide.split('```'+type+'\n')[1].split('\n```')[0]+'\n'
    put(base+'godot/features/bag/ui_item_detail.tscn',sample('tscn'))
    put(base+'game/features/bag/ui_item_detail.lin',sample('lin'))
    generate()
    assert.match(read(api),/ItemDetailPage\(itemId: I64\)/)
    assert.match(read(registry),/ui_bag.ItemDetailOnBackPressed/)
    assert.match(read(output+'src/ui_bag/ui_item_detail.generated.lin'),/pub title: godot\.Label/)
}
