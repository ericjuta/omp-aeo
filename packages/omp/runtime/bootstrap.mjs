import { mkdir, copyFile, readFile, symlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const plan = JSON.parse(await readFile('/config-src/launch.json','utf8'));
for (const dir of ['/trial/home','/trial/subject','/trial/session','/trial/agent','/trial/config']) await mkdir(dir,{recursive:true});
for (const [source,destination] of [['omp.yml','/trial/config/omp.yml'],['subject.txt','/trial/config/subject.txt'],['models.yml','/trial/agent/models.yml']]) await copyFile('/config-src/'+source,destination);
if (plan.operatorSkill) {
  await mkdir('/trial/agent/skills/aeo-wizard',{recursive:true});
  await copyFile('/operator-skill/SKILL.md','/trial/agent/skills/aeo-wizard/SKILL.md');
  await symlink('/operator-skill/references','/trial/agent/skills/aeo-wizard/references');
}
const hash = createHash('sha256').update(await readFile('/opt/omp')).digest('hex');
if (hash !== plan.executableSha256) throw new Error('Executable pin mismatch');
const relay = Bun.serve({hostname:'127.0.0.1',port:18489,idleTimeout:255,async fetch(req) {
  const u=new URL(req.url);
  if(req.method!=='POST'||u.pathname!=='/v1/chat/completions'||u.search) return new Response('Endpoint forbidden',{status:403});
  return fetch('http://bridge/v1/chat/completions',{unix:'/bridge/inference.sock',method:'POST',body:await req.arrayBuffer(),headers:{'content-type':'application/json'},signal:req.signal});
}});
const child = Bun.spawn(['/opt/omp',...plan.args],{cwd:'/trial/subject',env:plan.environment,stdin:'inherit',stdout:'inherit',stderr:'inherit'});
for(const sig of ['SIGTERM','SIGINT']) process.on(sig,()=>child.kill(sig));
const status = await child.exited;
relay.stop(true);
process.exit(status);
