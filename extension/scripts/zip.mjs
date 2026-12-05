import {readFile,stat,mkdir,rename,rm,readdir} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,dirname,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import archiver from 'archiver';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dist=join(root,'dist');
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const manifest=JSON.parse(await readFile(join(dist,'manifest.json'),'utf8'));
if(pkg.version!==manifest.version)throw new Error('构建版本与项目版本不一致，请先构建。');
const targets=[manifest.background?.service_worker,manifest.options_ui?.page,
  ...Object.values(manifest.icons||{}),...Object.values(manifest.action?.default_icon||{}),...(manifest.content_scripts||[]).flatMap(item=>[...(item.js||[]),...(item.css||[])])].filter(Boolean);
for(const target of targets){
  const full=resolve(dist,target),inside=relative(dist,full);
  if(inside.startsWith('..')||inside.includes(':')||!(await stat(full)).isFile())throw new Error('构建文件缺失或路径错误：'+target);
}
async function verifyTree(path){
  for(const entry of await readdir(path,{withFileTypes:true})){
    if(entry.isSymbolicLink()||!entry.isDirectory()&&!entry.isFile())throw new Error('构建目录含非普通文件');
    if(entry.isDirectory())await verifyTree(join(path,entry.name));
    else if(/\.(?:js|html|json)$/.test(entry.name)){
      const text=await readFile(join(path,entry.name),'utf8');
      if(text.includes('/@vite/client')||text.includes('http://localhost:5173'))throw new Error('构建目录含开发服务器引用');
    }
  }
}
await verifyTree(dist);
const destination=join(root,`glean-translate-v${pkg.version}.zip`),temporary=destination+'.partial';
await mkdir(dirname(destination),{recursive:true});
try{
  const output=createWriteStream(temporary),archive=archiver('zip',{zlib:{level:9}});
  const closed=new Promise((resolve,reject)=>{output.once('close',resolve);output.once('error',reject);archive.once('error',reject);archive.once('warning',reject);});
  archive.pipe(output);archive.directory(dist,false);await archive.finalize();await closed;
  await rename(temporary,destination);
  console.log(`已生成 ${destination}（${(await stat(destination)).size} 字节）`);
}catch(error){await rm(temporary,{force:true});throw error;}
