// Keep this contract in sync with game_services/data/tables.lin. A linked
// dataset must be complete even during a resource-only release.
import assert from 'node:assert/strict'

const record=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const field=v=>typeof v==='string' && /^[a-zA-Z_][a-zA-Z0-9_]{0,95}$/.test(v)
const key=v=>typeof v==='string' ? v.length>0 : Number.isSafeInteger(v)

export function validateConfig(document) {
    assert(record(document),'Expected a JSON configuration object')
    if (!Object.hasOwn(document,'table_version')) return
    const {table_version:version,tables}=document
    assert(Number.isInteger(version) && version>=1 && version<=2147483647,'Invalid table_version')
    assert(record(tables) && Object.keys(tables).length>0 && Object.keys(tables).length<=32,'Expected 1 to 32 tables')
    const indices=new Map()
    let total=0
    for (const [name,table] of Object.entries(tables)) {
        assert(field(name) && record(table) && field(table.key) && Array.isArray(table.rows),'Invalid table '+name)
        total+=table.rows.length
        assert(total<=10000,'Expected at most 10000 rows')
        const ids=new Set()
        indices.set(name,ids)
        for (const [n,row] of table.rows.entries()) {
            const at=name+'.rows['+n+'].'+table.key
            assert(record(row) && Object.hasOwn(row,table.key) && key(row[table.key]),'Invalid primary key '+at)
            assert(!ids.has(row[table.key]),'Duplicate primary key '+at)
            ids.add(row[table.key])
        }
    }
    for (const [name,table] of Object.entries(tables)) {
        const {rows,references={}}=table
        assert(record(references) && Object.keys(references).length<=8,'Invalid references for '+name)
        for(const [column,target] of Object.entries(references)) {
            const ids=indices.get(target)
            assert(field(column) && ids,'Unknown reference '+name+'.'+column)
            for (const [n,row] of rows.entries()) {
                assert(Object.hasOwn(row,column) && ids.has(row[column]),'Missing foreign key '+name+'.rows['+n+'].'+column+' -> '+target)
            }
        }
    }
}
