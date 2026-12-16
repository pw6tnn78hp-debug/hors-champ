const cacheName='hc-preview-5.3';
const assets=['./','index.html','app.js','appearance.js','manifest.json','icon.png?v=41'];
self.addEventListener('install',event=>event.waitUntil(
  caches.open(cacheName).then(cache=>cache.addAll(assets))
));
self.addEventListener('activate',event=>event.waitUntil(
  caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('hc-preview-')&&k!==cacheName).map(k=>caches.delete(k))))
));
self.addEventListener('fetch',event=>{
  const req=event.request, url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==location.origin)return;
  if(![...assets,'events.json'].some(file=>new URL(file,self.registration.scope).href===url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    try {
      const r=await fetch(req);
      if(r.ok && !r.redirected && (!url.pathname.endsWith('.json') || r.headers.get('Content-Type')?.includes('json'))){
        try {await cache.put(req,r.clone())} catch {}
        return r;
      }
      return (await cache.match(req))||r;
    } catch {return (await cache.match(req))||Response.error()}
  })());
});
