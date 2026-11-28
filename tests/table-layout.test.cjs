const {test}=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../web/static/js/utils/tableLayout.js');
const columns=[{key:'name',hideable:false,sort:true},{key:'state',sort:true},{key:'priority',hidden:true,sort:true},{key:'select',pinned:true}];

test('table columns preserve identity, pin selection and hide secondary data by default',async()=>{
 const {resolveColumns}=await load();const result=resolveColumns(columns);
 assert.deepEqual(result.visible.map(c=>c.key),['select','name','state']);
 assert.equal(result.isVisible(columns[0]),true);
});
test('persisted order survives new columns and discards removed or duplicate keys',async()=>{
 const {resolveColumns}=await load();const result=resolveColumns(columns,{order:['priority','state','state','removed'],vis:{name:false,state:false,priority:true}});
 assert.deepEqual(result.ordered.map(c=>c.key),['priority','state','name']);
 assert.deepEqual(result.visible.map(c=>c.key),['select','priority','name']);
});
test('dragging and arrow reordering place a column before or after its destination',async()=>{
 const {moveColumn}=await load();const original=['name','state','priority'];
 assert.deepEqual(moveColumn(original,'name','priority','after'),['state','priority','name']);
 assert.deepEqual(moveColumn(original,'priority','name','before'),['priority','name','state']);
 assert.deepEqual(moveColumn(original,'name','missing','before'),original);assert.deepEqual(original,['name','state','priority']);
});
test('layout loading ignores corrupt preferences and clamps invalid stored widths out',async()=>{
 const {cleanLayout,resolveColumns}=await load();
 for(const value of [null,[],true,42,'bad'])assert.deepEqual(cleanLayout(value),{});
 const clean=cleanLayout({order:'invalid',widths:{name:300,state:-1,priority:Infinity,x:'100'},vis:{name:false,state:'no'}});
 assert.deepEqual(clean.widths,{name:300});assert.deepEqual(clean.vis,{name:false});assert.deepEqual(clean.order,[]);
 assert.doesNotThrow(()=>resolveColumns(columns,{order:{bad:true},widths:null}));
});
test('table layout persists and reset clears only the intended table',async()=>{
 const {loadTableLayout,saveTableLayout,TL_PREFIX}=await load();const store=new Map();global.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 try{saveTableLayout('intents',{order:['state','name'],widths:{name:320},vis:{priority:true}});saveTableLayout('other',{widths:{x:180}});assert.equal(loadTableLayout('intents').widths.name,320);saveTableLayout('intents',{});assert.equal(store.has(TL_PREFIX+'intents'),false);assert.equal(store.has(TL_PREFIX+'other'),true);store.set(TL_PREFIX+'intents','broken');assert.deepEqual(loadTableLayout('intents'),{});}finally{delete global.localStorage;}
});
test('blocked browser storage does not disable table preferences',async()=>{
 const {loadTableLayout,saveTableLayout}=await load();global.localStorage={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('full');},removeItem:()=>{throw Error('blocked');}};
 try{assert.deepEqual(loadTableLayout('intents'),{});assert.doesNotThrow(()=>saveTableLayout('intents',{order:['name']}));}finally{delete global.localStorage;}
});
test('sorting supports Portuguese, natural numbers and computed values without mutating rows',async()=>{
 const {sortRows}=await load();const rows=[{name:'item 10',state:2},{name:'Item 2',state:1},{name:'Árvore',state:3}];
 assert.deepEqual(sortRows(rows,columns,{key:'name',dir:'asc'}).map(r=>r.name),['Árvore','Item 2','item 10']);
 assert.deepEqual(sortRows(rows,columns,{key:'state',dir:'desc'}).map(r=>r.state),[3,2,1]);
 assert.equal(rows[0].name,'item 10');assert.equal(sortRows(rows,columns,{key:'missing'}),rows);
 assert.equal(sortRows(rows,[{key:'computed',sort:r=>-r.state}],{key:'computed',dir:'asc'})[0].state,3);
});
test('URL sorting preserves filters and supports independent prefixes',async()=>{
 const {sortFromSearch,searchWithSort}=await load();assert.deepEqual(sortFromSearch('?sort=name&dir=desc'),{key:'name',dir:'desc'});
 const query=searchWithSort('?q=agenda&aba=modelos',{key:'state',dir:'desc'});const params=new URLSearchParams(query);
 assert.equal(params.get('q'),'agenda');assert.equal(params.get('aba'),'modelos');assert.equal(params.get('sort'),'state');
 assert.deepEqual(sortFromSearch('?tasks_sort=priority&tasks_dir=desc','tasks'),{key:'priority',dir:'desc'});
 assert.equal(new URLSearchParams(searchWithSort(query,{key:null})).has('sort'),false);
});
