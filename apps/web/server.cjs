// Optional Plesk Node.js application startup file (application root apps/web).
const http=require('node:http');
const next=require('next');
const app=next({dev:false,dir:__dirname});
const handler=app.getRequestHandler();
app.prepare().then(()=>http.createServer((req,res)=>handler(req,res)).listen(process.env.PORT||3000,process.env.BIND_HOST||'127.0.0.1')).catch(err=>{console.error(err);process.exit(1)});
