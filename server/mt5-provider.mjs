import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';

// Independent watchdogs: historical IPC cannot restart the live worker.
export function startMT5(store,broadcast,{
 spawnProcess=spawn,
 python=process.env.MT5_PYTHON || (existsSync('.venv/Scripts/python.exe')?resolve('.venv/Scripts/python.exe'):'python'),
 liveTimeout=30000, historyTimeout=180000
}={}){
 const state={source:'mt5',error:'Waiting for MT5 live bridge',historyBridgeError:null,connected:false,historyConnected:false,loading:true,lastPoll:null,lastHeartbeat:null,pendingFrames:[]};
 let stopped=false,pending=new Set();
 const lanes={live:{},history:{}};
 const emit=()=>{if(!stopped)broadcast({type:'status',status:{...state},quote:store.latest()});};
 function fail(role,message){if(role==='live'){state.connected=false;state.error=message;}else{state.historyConnected=false;state.historyBridgeError=message;state.loading=true;}emit();}
 function launch(role){
  if(stopped)return;
  const lane=lanes[role];lane.bound=false;lane.lastMessage=Date.now();lane.killing=false;
  const p=spawnProcess(python,['-u',resolve('bridge/mt5_bridge.py'),role],{stdio:['ignore','pipe','pipe'],windowsHide:true,env:{...process.env,PYTHONUNBUFFERED:'1'}});lane.child=p;
  let stderr='';p.stderr.on('data',d=>{stderr=(stderr+d).slice(-2000);});
  const lines=createInterface({input:p.stdout});
  lines.on('line',line=>{
   if(stopped||p!==lane.child||lane.killing)return;
   lane.lastMessage=Date.now();
   try{
    const m=JSON.parse(line);
    if(m.type==='hello'){
     store.bind(m.feed);lane.bound=true;
     if(role==='live')Object.assign(state,{symbol:m.symbol,broker:m.broker,basis:m.basis,contractSize:m.contractSize,point:m.point,digits:m.digits,volumeMin:m.volumeMin,volumeStep:m.volumeStep,maxBars:m.maxBars,offsetMinutes:m.offsetMinutes,connected:true,error:null,lastHeartbeat:Date.now()});
     else Object.assign(state,{historyConnected:true,historyBridgeError:null,loading:true});
     emit();
    }else if(m.type==='health'){
     if(!lane.bound&&m.connected)return;
     if(role==='live')Object.assign(state,{connected:!!m.connected,error:m.error||null,lastHeartbeat:Date.now()});
     else Object.assign(state,{historyConnected:!!m.connected,historyBridgeError:m.error||null,loading:!m.connected||!!m.loading,pendingFrames:m.pendingFrames||[]});
     if(!m.connected)lane.bound=false;emit();
    }else if(lane.bound&&role==='live'&&m.type==='quote'){
     store.ingest(m.quote);state.lastPoll=m.quote.receivedAt;state.clockDeltaMs=(m.quote.time_msc??m.quote.time*1000)-m.quote.receivedAt;
     broadcast({type:'quote',quote:store.latest(),status:{...state}});
    }else if(lane.bound&&role==='history'&&m.type==='bars'){
     store.saveBars(m.frame,m.rows);pending.add(m.frame);state.historyBridgeError=null;
    }else if(role==='history'&&m.type==='progress'){
     state.importingFrame=m.frame;state.importingCount=m.count;
    }
   }catch(e){fail(role,e.message);if(!lane.bound){lane.killing=true;p.kill();}}
  });
  p.on('error',e=>fail(role,'Cannot start MT5 Python: '+e.message));
  p.on('close',()=>{lines.close();if(p!==lane.child)return;lane.child=null;if(stopped)return;fail(role,stderr?`MT5 ${role} bridge exited: ${stderr.trim().slice(-400)}`:`MT5 ${role} bridge exited; reconnecting`);lane.timer=setTimeout(()=>launch(role),5000);});
 }
 const flush=setInterval(()=>{
  if(pending.size){const frames=[...pending];pending.clear();broadcast({type:'history',frames,status:{...state}});}
  for(const [role,lane] of Object.entries(lanes))if(lane.child&&!lane.killing&&Date.now()-lane.lastMessage>(role==='live'?liveTimeout:historyTimeout)){
   lane.killing=true;fail(role,`MT5 ${role} worker timed out; reconnecting`);lane.child.kill();
  }
 },250);
 launch('live');launch('history');
 return {state,stop(){stopped=true;clearInterval(flush);for(const lane of Object.values(lanes)){clearTimeout(lane.timer);lane.child?.kill();}}};
}
