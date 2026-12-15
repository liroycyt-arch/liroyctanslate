// LC Translate+ - ExtendScript host (Liroy C)
function J(v){var t=typeof v;if(v===null||v===undefined)return 'null';if(t==='number')return isFinite(v)?String(v):'null';if(t==='boolean')return String(v);
if(t==='string')return '"'+v.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\t/g,'\\t').replace(/[\u0000-\u001f\u2028\u2029]/g,function(c){return '\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4)})+'"';
if(v instanceof Array){var a=[];for(var i=0;i<v.length;i++)a.push(J(v[i]));return '['+a.join(',')+']'}
var o=[];for(var k in v)o.push(J(k)+':'+J(v[k]));return '{'+o.join(',')+'}'}
function P(s){return s?eval('('+s+')'):{}}
function comp(){var c=app.project.activeItem;return(c&&c instanceof CompItem)?c:null}
function isText(L){return L instanceof TextLayer}
function hostInfo(){
  try{var c=comp();if(!c)return J({ok:false,err:'no_comp'});
  var t=[],a=[];
  for(var i=1;i<=c.numLayers;i++){var L=c.layer(i);
    if(isText(L)){var txt='',size=0;try{var d=L.property('Source Text').value;txt=d.text;size=d.fontSize}catch(e){}
      t.push({i:i,name:L.name,'in':L.inPoint,out:L.outPoint,text:txt,size:size,sel:L.selected})}
    else if(L instanceof AVLayer&&L.hasAudio){var f=null;try{if(L.source&&L.source.mainSource&&L.source.mainSource.file)f=L.source.mainSource.file.fsName}catch(e){}
      a.push({i:i,name:L.name,'in':L.inPoint,out:L.outPoint,start:L.startTime,stretch:L.stretch,file:f,sel:L.selected})}}
  return J({ok:true,name:c.name,dur:c.duration,w:c.width,h:c.height,fps:c.frameRate,text:t,audio:a})
  }catch(e){return J({ok:false,err:String(e)})}}
function rebreak(t,n){t=t.replace(/[\r\n]+/g,' ');var w=t.split(' ');if(n<2||w.length<n)return t;var tg=t.length/n,out=[],cur='';
  for(var i=0;i<w.length;i++){var nx=cur?cur+' '+w[i]:w[i];if(cur&&nx.length>tg&&out.length<n-1){out.push(cur);cur=w[i]}else cur=nx}
  out.push(cur);return out.join('\n')}
function hostApply(s){
  try{var o=P(s),c=comp();if(!c)return J({ok:false,err:'no_comp'});
  var res=[],prev=[];app.beginUndoGroup('LC Translate+');
  for(var n=0;n<o.items.length;n++){var it=o.items[n],r={i:it.i,ok:false};
    try{var L=c.layer(it.i);
      if(!L||!isText(L)||L.name!==it.name){r.err='layer_mismatch';res.push(r);continue}
      var p=L.property('Source Text'),td=p.value,oldT=td.text,oldS=td.fontSize,txt=it.text;
      if(it.breaks&&oldT.indexOf('\r')>-1)txt=rebreak(txt,oldT.split('\r').length);
      txt=txt.replace(/\n/g,'\r');td.text=txt;
      if(it.fit&&oldT.length>0&&txt.length>oldT.length)td.fontSize=Math.max(oldS*0.6,oldS*oldT.length/txt.length);
      if(typeof it.size==='number')td.fontSize=it.size;
      if(p.numKeys>0){for(var k=1;k<=p.numKeys;k++)p.setValueAtKey(k,td)}else p.setValue(td);
      prev.push({i:it.i,name:it.name,text:oldT,size:oldS});r.ok=true
    }catch(e){r.err=String(e)}
    res.push(r)}
  app.endUndoGroup();return J({ok:true,res:res,prev:prev})
  }catch(e){try{app.endUndoGroup()}catch(x){}return J({ok:false,err:String(e)})}}
function hostSelect(s){var o=P(s),c=comp();if(!c)return J({ok:false,err:'no_comp'});var n=0;
  for(var i=1;i<=c.numLayers;i++){var L=c.layer(i);L.selected=false}
  for(i=1;i<=c.numLayers;i++){L=c.layer(i);if((o.kind==='text'&&isText(L))||(o.kind==='audio'&&!isText(L)&&L instanceof AVLayer&&L.hasAudio)){L.selected=true;n++}}
  return J({ok:true,n:n})}
function hostUtils(s){var o=P(s),c=comp();if(!c)return J({ok:false,err:'no_comp'});var out=[],T=[];
  for(var i=1;i<=c.numLayers;i++){var L=c.layer(i);if(isText(L)){var tx='';try{tx=L.property('Source Text').value.text}catch(e){}T.push({i:i,name:L.name,'in':L.inPoint,out:L.outPoint,t:tx})}}
  if(o.kind==='empty'){for(var a=0;a<T.length;a++)if(T[a].t.replace(/\s/g,'')==='')out.push({i:T[a].i,name:T[a].name,msg:'טקסט ריק'})}
  if(o.kind==='dups'){var seen={};for(a=0;a<T.length;a++){var k=T[a].t.replace(/\s+/g,' ').toLowerCase();if(!k)continue;if(seen[k]!==undefined)out.push({i:T[a].i,name:T[a].name,msg:'כפילות של שכבה '+seen[k]});else seen[k]=T[a].i}}
  if(o.kind==='overlap'){T.sort(function(x,y){return x['in']-y['in']});for(a=1;a<T.length;a++)for(var b=a-1;b>=0&&b>=a-6;b--)if(T[b].out>T[a]['in']+0.001){out.push({i:T[a].i,name:T[a].name,msg:'חופפת לשכבה '+T[b].i});break}}
  if(o.kind==='select'){for(i=1;i<=c.numLayers;i++)c.layer(i).selected=false;for(a=0;a<out.length;a++)c.layer(out[a].i).selected=true}
  return J({ok:true,list:out})}
function hostSelectIdx(s){var o=P(s),c=comp();if(!c)return J({ok:false});for(var i=1;i<=c.numLayers;i++)c.layer(i).selected=false;for(i=0;i<o.list.length;i++)c.layer(o.list[i]).selected=true;return J({ok:true})}
function hostSetRes(s){try{var o=P(s),c=comp();if(!c)return J({ok:false,err:'no_comp'});
  var w=Math.round(o.w),h=Math.round(o.h);if(!(w>=4&&h>=4&&w<=30000&&h<=30000))return J({ok:false,err:'bad_size'});
  app.beginUndoGroup('LC Translate+ resolution');c.width=w;c.height=h;app.endUndoGroup();return J({ok:true})}catch(e){try{app.endUndoGroup()}catch(x){}return J({ok:false,err:String(e)})}}
function hostRQ(s){try{var o=P(s),rq=app.project.renderQueue,c=comp();
  if((o.mode==='add'||o.mode==='ame')){if(!c)return J({ok:false,err:'no_comp'});rq.items.add(c)}
  if(o.mode==='ame'){rq.queueInAME(false)}
  if(o.mode==='open'||o.mode==='add'){rq.showWindow(true)}
  var names={},st=[];names[RQItemStatus.WILL_CONTINUE]='ימשיך';names[RQItemStatus.NEEDS_OUTPUT]='דרוש פלט';names[RQItemStatus.UNQUEUED]='לא בתור';names[RQItemStatus.QUEUED]='בתור';names[RQItemStatus.RENDERING]='מרנדר';names[RQItemStatus.USER_STOPPED]='נעצר';names[RQItemStatus.ERR_STOPPED]='נעצר בשגיאה';names[RQItemStatus.DONE]='הושלם';
  for(var i=1;i<=rq.numItems;i++){var it=rq.item(i);st.push({name:it.comp.name,st:names[it.status]||''})}
  return J({ok:true,items:st})}catch(e){return J({ok:false,err:String(e)})}}
