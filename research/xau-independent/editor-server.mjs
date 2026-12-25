import {createServer} from 'node:http';
import {existsSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {catalog,feedbackStore,at} from './feedback.mjs';
export const port=47831;
export function editorServer(batch,store) {
  const server=createServer(async(req,res)=>{
    const host='127.0.0.1:'+server.address().port;
    const send=(status,object,type='application/json')=>{
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});
      res.end(type==='application/json'?JSON.stringify(object):object);
    };
    try {
      if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))return send(403,{error:'Local access only.'});
      if(req.method==='GET'){
        if(req.url==='/') return send(200,readFileSync(at('zone-editor.html')),'text/html');
        if(req.url==='/reviews')return send(200,store.all());
        if(req.url==='/health')return send(200,{app:'tickspire-zone-editor',batch:batch.digest});
      }
      if(req.method==='POST'&&req.url==='/reviews'){
        if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'||
           req.headers['x-zone-batch']!==batch.digest)return send(403,{error:'Reload this review page.'});
        const parts=[];
        let size=0;
        for await(const chunk of req){
          if((size+=chunk.length)>32768)return send(413,{error:'Review too large.'});
          parts.push(chunk);
        }
        let row;
        try{row=JSON.parse(Buffer.concat(parts).toString());}catch{return send(400,{error:'Invalid JSON.'});}
        return send(200,store.save(row));
      }
      send(404,{error:'Unknown route.'});
    } catch(e) { send(e.status??500,{error:e.status?e.message:'Could not save to the local review file.'}); }
  });
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const batch=catalog(),store=feedbackStore(batch);
  const server=editorServer(batch,store);
  server.on('error',e=>{console.error(e.message);process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>{
    console.log('Tickspire review on http://127.0.0.1:'+port);
    // Older bookmarks point at the initial preview. Use the same in-memory
    // revision guard on both ports so an existing tab cannot fork the store.
    if(existsSync(at('private/preview-import.json'))){
      const legacy=editorServer(batch,store);
      legacy.on('error',e=>console.warn('Preview alias unavailable',e.code));
      legacy.listen(port+1,'127.0.0.1');
    }
  });
}
