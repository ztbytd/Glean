import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';

const platform=vi.hoisted(()=>({databases:new Map<string,Map<string,any>>(),settings:{} as Record<string,any>,ports:[] as any[],sent:[] as any[]}));
vi.mock('@shared/storage',()=>({
  openDB:vi.fn(async(name:string)=>{if(!platform.databases.has(name))platform.databases.set(name,new Map());return {name,close(){},objectStoreNames:{contains:()=>true}};}),
  dbGet:vi.fn(async(db:any,_store:string,key:string)=>structuredClone(platform.databases.get(db.name)?.get(key))),
  dbPut:vi.fn(async(db:any,_store:string,value:any)=>{const key=value.key??value.id;platform.databases.get(db.name)!.set(key,structuredClone(value));}),
  dbDelete:vi.fn(async(db:any,_store:string,key:string)=>{platform.databases.get(db.name)?.delete(key);}),
  dbGetAll:vi.fn(async(db:any)=>structuredClone([...platform.databases.get(db.name)!.values()])),
  dbClear:vi.fn(async(db:any)=>{platform.databases.get(db.name)?.clear();})
}));
import {handleTranslatePort,handleMessage} from '@background/router';
import {Popup} from '@content/popup/Popup';

function event(){
  const listeners=new Set<(...args:any[])=>any>();
  return {addListener(fn:(...args:any[])=>any){listeners.add(fn);},removeListener(fn:(...args:any[])=>any){listeners.delete(fn);},emit(...args:any[]){for(const fn of [...listeners])void fn(...args);}};
}
function connect(){
  const client:any={name:'glean-translate',onMessage:event(),onDisconnect:event()};
  const server:any={name:'glean-translate',sender:{tab:{id:404}},onMessage:event(),onDisconnect:event()};
  let disconnected=false;
  client.postMessage=(message:any)=>{if(disconnected)throw new Error('Port closed');platform.sent.push(structuredClone(message));queueMicrotask(()=>{if(!disconnected)server.onMessage.emit(message);});};
  server.postMessage=(message:any)=>{if(disconnected)throw new Error('Port closed');queueMicrotask(()=>{if(!disconnected)client.onMessage.emit(message);});};
  client.disconnect=server.disconnect=()=>{if(disconnected)return;disconnected=true;client.onDisconnect.emit();server.onDisconnect.emit();};
  platform.ports.push(client);handleTranslatePort(server);return client;
}
function completion(text:string){
  const payload=`data: ${JSON.stringify({choices:[{delta:{content:text},finish_reason:null}]})}\n\ndata: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})}\n\ndata: [DONE]\n\n`;
  return new Response(payload,{status:200,headers:{'content-type':'text/event-stream'}});
}
function rootOf(popup:Popup):ShadowRoot{
  // The production host deliberately uses a closed root; assertions still inspect its real DOM.
  return (popup as unknown as {shadow:ShadowRoot}).shadow;
}
beforeEach(()=>{
  document.body.innerHTML='';platform.settings={
    'glean-config':{providers:[{id:'fixture',name:'Fixture',baseURL:'https://model.test/v1',apiKey:'fixture-key',model:'fixture',enabled:true,createdAt:0}],activeProviderId:'fixture',targetLang:'zh-CN',maxTextLength:5000,theme:'light',enableAnimation:false,enableCache:true,cacheTTLHours:24}
  };
  for(const db of platform.databases.values())db.clear();platform.ports=[];platform.sent=[];
  vi.stubGlobal('chrome',{runtime:{id:'glean-fixture',connect,sendMessage:vi.fn((message:any)=>handleMessage(message,{tab:{id:404}} as any))},storage:{local:{get:vi.fn(async(key:string)=>structuredClone({[key]:platform.settings[key]})),set:vi.fn(async(value:any)=>{Object.assign(platform.settings,structuredClone(value));})},onChanged:event()}});
  vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>setTimeout(()=>fn(0),0));
  vi.stubGlobal('cancelAnimationFrame',(timer:number)=>clearTimeout(timer));
  vi.stubGlobal('matchMedia',vi.fn(()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()})));
  window.matchMedia=globalThis.matchMedia;
});
afterEach(()=>{for(const port of platform.ports)port.disconnect();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('popup → router → AI → cache recovery',()=>{
  it('空译文明确失败，重译请求服务，成功缓存可读且再次重译能绕过它',async()=>{
    const fetchMock=vi.fn().mockResolvedValueOnce(new Response('data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})).mockResolvedValueOnce(completion('银行')).mockResolvedValueOnce(completion('钱庄'));
    vi.stubGlobal('fetch',fetchMock);
    const popup=new Popup();popup.setConfig({enableAnimation:false,theme:'light',targetLang:'zh-CN'});
    popup.show('bank',new DOMRect(20,50,40,20),'I went to the bank.');
    const root=rootOf(popup);
    await vi.waitFor(()=>expect(root.querySelector('.glean-error')).not.toBeNull());
    expect(root.querySelector('.glean-content')?.textContent).not.toContain('暂无解读');
    const retry=root.querySelector<HTMLButtonElement>('[data-action="retry"]')!;
    expect(retry.disabled).toBe(false);retry.click();
    await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('银行'));
    expect(fetchMock).toHaveBeenCalledTimes(2);expect(platform.sent.at(-1).payload.bypassCache).toBe(true);
    popup.forceHide();popup.show('bank',new DOMRect(20,50,40,20),'I went to the bank.');
    await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('银行'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    retry.click();await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('钱庄'));
    expect(fetchMock).toHaveBeenCalledTimes(3);popup.forceHide();
  });

  it('同词不同上下文和更换模型分别请求，不复用错误词义',async()=>{
    const fetchMock=vi.fn().mockResolvedValueOnce(completion('银行')).mockResolvedValueOnce(completion('河岸')).mockResolvedValueOnce(completion('岸边'));
    vi.stubGlobal('fetch',fetchMock);
    const popup=new Popup();popup.setConfig({enableAnimation:false,theme:'light'});
    popup.show('bank',new DOMRect(20,50,40,20),'I went to the bank.');const root=rootOf(popup);
    await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('银行'));
    popup.show('bank',new DOMRect(20,50,40,20),'We sat on the river bank.');
    await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('河岸'));
    platform.settings['glean-config'].providers[0].model='another-model';
    popup.show('bank',new DOMRect(20,50,40,20),'We sat on the river bank.');
    await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('岸边'));
    expect(fetchMock).toHaveBeenCalledTimes(3);popup.forceHide();
  });

  it('划词和段落缓存独立，流内错误不污染之后的成功请求',async()=>{
    const fetchMock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({choices:[{message:{content:'银行'}}]}),{headers:{'content-type':'application/json'}})).mockResolvedValueOnce(new Response('data: {"error":{"message":"fixture failure"}}\n\n',{headers:{'content-type':'text/event-stream'}})).mockResolvedValueOnce(completion('银行机构'));
    vi.stubGlobal('fetch',fetchMock);
    const paragraph=await handleMessage({type:'TRANSLATE_PARAGRAPH',payload:{text:'bank',to:'zh-CN',sessionId:'fixture-page',requestId:'fixture-page:0'}} as any,{tab:{id:404}} as any);
    expect(paragraph.success).toBe(true);
    const popup=new Popup();popup.setConfig({enableAnimation:false,theme:'light'});popup.show('bank',new DOMRect(20,50,40,20));const root=rootOf(popup);
    await vi.waitFor(()=>expect(root.querySelector('.glean-error')).not.toBeNull());
    root.querySelector<HTMLButtonElement>('[data-action="retry"]')!.click();
    await vi.waitFor(()=>expect(root.querySelector('.glean-translation')?.textContent).toContain('银行机构'));
    expect(fetchMock).toHaveBeenCalledTimes(3);popup.forceHide();
  });
});
