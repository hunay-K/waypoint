const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
http.createServer((req,res)=>{
 if(!['/','/WAYPOINT.html'].includes(req.url)){res.writeHead(404);return res.end()}
 fs.readFile(path.join(__dirname,'WAYPOINT.html'),(err,data)=>{
 if(err){res.writeHead(500);return res.end('Run node build.cjs')}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(data)
 })
}).listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
