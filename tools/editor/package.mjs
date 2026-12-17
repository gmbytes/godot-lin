// A small declarative VS Code extension, built from the same adapter that CI tests.
import fs from 'node:fs'
import {writeZip} from '../shared/archive.mjs'
import {inside,root} from '../shared/host.mjs'

const type='godot-lin', name='lin-debug', publisher='gmbytes', version='0.1.0', engines={vscode:'^1.85.0'}
const label='Godot + Lin'
const launch={
    required:['cwd'],
    properties:{
        cwd:{type:'string',description:'Godot + Lin repository root',default:'${workspaceFolder}'},
        game:{type:'string',description:'Game ID in games or examples'},
        headless:{type:'boolean',default:false},
        stopOnEntry:{type:'boolean',description:'Pause before the first simulation step',default:true}
    }
}
const manifest={name,publisher,displayName:'Godot + Lin Debugger',description:'Inspect Lin game state at simulation tick boundaries',
    version,engines,categories:['Debuggers'],license:'Apache-2.0',extensionKind:['workspace'],
    capabilities:{untrustedWorkspaces:{supported:false}},
    contributes:{debuggers:[{type,label,languages:['lin'],runtime:'node',program:'./adapter.mjs',
        configurationAttributes:{launch}}],breakpoints:[{language:'lin'}]}}
const xml=`<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata>
    <Identity Language="en-US" Id="${name}" Version="${version}" Publisher="${publisher}" />
    <DisplayName>${manifest.displayName}</DisplayName>
    <Description xml:space="preserve">${manifest.description}</Description>
    <Categories>Debuggers</Categories>
    <Properties>
        <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${engines.vscode}" />
        <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
        <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
    </Properties>
</Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/>
<Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
</Assets>
</PackageManifest>`
const mime=`<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="json" ContentType="application/json" />
    <Default Extension="mjs" ContentType="text/javascript" />
    <Default Extension="txt" ContentType="text/plain" />
    <Default Extension="vsixmanifest" ContentType="text/xml" />
</Types>`
const dest=inside(root+'/bin',root+'/bin/editor/lin_debug.vsix')
fs.mkdirSync(root+'/bin/editor',{recursive:true})
writeZip(dest,[
    ['extension.vsixmanifest',Buffer.from(xml)],
    ['[Content_Types].xml',Buffer.from(mime)],
    ['extension/package.json',Buffer.from(JSON.stringify(manifest,null,2))],
    ['extension/LICENSE.txt',fs.readFileSync(root+'/LICENSE')],
    ...['adapter','protocol'].map(item=>['extension/'+item+'.mjs',fs.readFileSync(import.meta.dirname+'/'+item+'.mjs')])
])
console.log('VS Code debugger',dest)
