// Theme engine shared by portal, popup and settings. No remote code or CSS.
// Themes come only from the packaged themes/<id>/ folders (loaded through the
// service worker). The GCC theme baked into default-theme.js is used until they
// load, and whenever the folder is missing or a pack is corrupt.
(() => {
 'use strict';
 const baked = window.GCCX_DEFAULT_THEME;
 const manifest = {defaultTheme: baked.id};
 let builtins = [baked];
 const root = document.documentElement;
 const ownUI = /-extension:$/.test(location.protocol) && /\/(popup|options)\//.test(location.pathname);
 const media = matchMedia('(prefers-color-scheme: dark)');
 const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
 const keys = new Set(Object.keys(baked.light));
 let applied = new Set(), last = {}, stamp = '';
 const aliases = {'--bg':'--x-bg','--surface':'--x-surface','--ink':'--x-ink','--muted':'--x-muted','--faint':'--x-faint','--rule':'--x-rule','--rule-soft':'--x-rule','--accent':'--x-accent','--accent-hover':'--x-accent-hover','--on-accent':'--x-accent-ink','--soft':'--x-accent-soft','--bad':'--x-bad','--sans':'--x-sans','--display':'--x-display','--radius':'--x-radius-control','--speed':'--x-speed'};
 function validHolidayDate(value) {
  if(typeof value!=='string' || !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value))return false;
  return +value.slice(3)<=[31,29,31,30,31,30,31,31,30,31,30,31][+value.slice(0,2)-1];
 }
 function activeHoliday(holiday, date = new Date()) {
  if (!holiday || !validHolidayDate(holiday.start) || !validHolidayDate(holiday.end)) return false;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'2-digit',day:'2-digit'}).formatToParts(date).map(p=>[p.type,p.value]));
  const today=parts.month+'-'+parts.day;
  return holiday.start<=holiday.end ? today>=holiday.start && today<=holiday.end : today>=holiday.start || today<=holiday.end;
 }
 function fallbackTheme() { return builtins.find(t=>t.type==='default') || baked; }
 // Only default and custom themes can be picked; holiday themes appear by date.
 function pickable() { return builtins.filter(t=>t.type==='default'||t.type==='custom'); }
 // Demo page only: preview any theme (holiday ones too) in this tab, ignoring dates.
 const isDemo = /-extension:$/.test(location.protocol) && /\/demo\//.test(location.pathname);
 function previewId(){try{return isDemo ? sessionStorage.getItem('gccx-preview-theme') : null;}catch(_){return null;}}
 function choose(settings={}, date=new Date()) {
  const pid=previewId(), preview=pid && builtins.find(t=>t.id===pid);
  if(preview)return {theme:preview, selected:preview, holiday:preview.type==='holiday'};
  const selected=pickable().find(t=>t.id===settings.designTheme) || fallbackTheme();
  const holiday=settings.holidayThemes!==false ? builtins.filter(t=>t.type==='holiday' && activeHoliday(t.holiday,date)).sort((a,b)=>(b.holiday.priority||0)-(a.holiday.priority||0)||a.id.localeCompare(b.id))[0] : null;
  return {theme:holiday || selected, selected, holiday:!!holiday};
 }
 // Throws unless the artwork is none, a small header GIF, or a static SVG of simple shapes.
 function checkArt(key,value) {
  if(value==='none')return;
  const gif=/^url\("data:image\/gif;base64,([A-Za-z0-9+/]+={0,2})"\)$/.exec(value);
  if(gif) {
   if(key!=='--x-header-art')throw new Error('GIFs are supported only for header artwork; static fallbacks must be SVG.');
   let bytes;try{bytes=atob(gif[1]);}catch(_){throw new Error('Invalid GIF encoding.');}
   const width=bytes.charCodeAt(6)+(bytes.charCodeAt(7)<<8),height=bytes.charCodeAt(8)+(bytes.charCodeAt(9)<<8);
   if(bytes.length<14 || bytes.length>131072 || !/^GIF8[79]a$/.test(bytes.slice(0,6)) || bytes.charCodeAt(bytes.length-1)!==0x3b || !width || !height || width>2048 || height>256)throw new Error('Use a valid header GIF under 128 KB and at most 2048 x 256 pixels.');
   return;
  }
  const match=/^url\("data:image\/svg\+xml,([^"\n]+)"\)$/.exec(value);
  if(!match)throw new Error('Artwork must be a self-contained SVG, a supported header GIF data URL, or none. Use themes/build.cjs to package local SVGs.');
  let svg;try{svg=decodeURIComponent(match[1]);}catch(_){throw new Error('Invalid SVG encoding.');}
  if(/<\s*(script|foreignObject|style)|<!|\bon\w+\s*=|\b(?:href|src)\s*=|url\(/i.test(svg))throw new Error('SVG artwork must contain no scripts, links, styles or external resources.');
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  const tags=new Set(['svg','g','rect','path','polygon','polyline','circle','ellipse','line','title','desc']);
  if(doc.querySelector('parsererror') || doc.documentElement.localName!=='svg' || [...doc.querySelectorAll('*')].some(n=>!tags.has(n.localName)))throw new Error('Use a static SVG made of simple shapes.');
 }
 // Checking every pack's artwork took ~50 ms on each page, though a page shows one theme.
 // So the artwork of a pack is checked the first time it is applied in a mode; a pack that
 // fails is dropped and the next choice is used.
 const artChecked=new WeakMap();
 function artReady(theme,mode) {
  if(theme===baked)return true;
  const modes=artChecked.get(theme)||new Set();
  if(modes.has(mode))return true;
  try{for(const [key,value] of Object.entries(theme[mode]||{}))if(key.endsWith('-art'))checkArt(key,value);}
  catch(e){console.warn('[themes] skipped '+theme.id+': '+e.message);return false;}
  modes.add(mode);artChecked.set(theme,modes);
  return true;
 }
 function validate(input, lateArt=false) {
  if (!input || input.schemaVersion!==1 || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(input.id||'') || typeof input.name!=='string' || !input.name.trim() || input.name.length>80) throw new Error('Use a version 1 theme with an id and a name of up to 80 characters.');
  const theme={schemaVersion:1,id:input.id,name:input.name.trim(),description:String(input.description||'').slice(0,300)};
  for (const mode of ['light','dark']) {
   if (!input[mode] || typeof input[mode]!=='object' || Array.isArray(input[mode])) throw new Error('Include both light and dark token objects.');
   theme[mode]={};
   for (const [key,value] of Object.entries(input[mode])) {
    if(!keys.has(key))throw new Error('Unknown theme token: '+key);
    if(typeof value!=='string' || value.length>200000)throw new Error('Invalid token value: '+key);
    if(key.endsWith('-art')) {
     // With lateArt (the packs, on every page) only the form is checked here; the artwork
     // itself is checked by artReady() for the one theme a page shows, as it is applied.
     if(lateArt){if(value!=='none' && !/^url\("data:image\/(gif;base64|svg\+xml),/.test(value))throw new Error('Unsupported artwork in '+key);}
     else checkArt(key,value);
     theme[mode][key]=value;continue;
    }
    // Only known tokens, supported CSS values and references to known tokens.
    if(/url\(|expression|[;{}<>\\]/i.test(value))throw new Error('Unsupported CSS in '+key);
    const refs=[...value.matchAll(/var\((--[\w-]+)\)/g)];
    if(refs.some(m=>!keys.has(m[1])))throw new Error('Unknown token reference in '+key);
    let property='color';
    if(/sans|display|serif/.test(key))property='font-family';
    else if(/radius/.test(key))property='border-radius';
    else if(/shadow/.test(key))property='box-shadow';
    else if(key==='--x-speed')property='transition-duration';
    else if(key==='--x-ease')property='transition-timing-function';
    else if(key==='--x-art-rendering')property='image-rendering';
    else if(key==='--x-header-art-position-narrow')property='background-position';
    if(!CSS.supports(property,value))throw new Error('Unsupported '+property+' value for '+key);
    if(['--x-search-bg','--x-search-hover-bg'].includes(key) && !/^#[0-9a-f]{6}$/i.test(value))throw new Error('Search backgrounds must use opaque #RRGGBB colors.');
    theme[mode][key]=value;
   }
  }
  if(!['default','custom','holiday'].includes(input.type))throw new Error('Theme type must be default, custom or holiday.');
  theme.type=input.type;
  if(input.type==='holiday') {
   const valid=validHolidayDate;
   if(!input.holiday||!valid(input.holiday.start)||!valid(input.holiday.end))throw new Error('Holiday themes need start and end dates as MM-DD.');
   theme.holiday={start:input.holiday.start,end:input.holiday.end,priority:Math.max(-100,Math.min(100,Number(input.holiday.priority)||0))};
  }
  return theme;
 }
 // Light or dark for these settings; 'auto' follows the system.
 function modeOf(s){return s.theme==='dark'||(s.theme!=='light'&&media.matches)?'dark':'light';}
 function apply(settings=last) {
  last=settings;
  if(early){ // the theme saved on the last visit is showing until the packs load
   // The mode changed meanwhile (system dark at sunset, or Light/Dark set in the popup): show the
   // baked-in GCC colours in the right mode until then, not the saved theme in the wrong one.
   const m=modeOf(settings);
   if(m!==earlyMode){earlyMode=m;paint(baked.id,m,settings.animateThemes!==false&&!reducedMotion.matches,baked[m]);}
   return;
  }
  const mode=modeOf(settings);
  const result=choose(settings);
  if(!artReady(result.theme,mode)){builtins=builtins.filter(t=>t!==result.theme);api.builtins=builtins;return apply(settings);}
  const allowMotion=settings.animateThemes!==false && !reducedMotion.matches;
  const nextStamp=JSON.stringify([!ownUI && settings.enabled===false,mode,result.theme,allowMotion]);
  if(stamp===nextStamp)return;
  stamp=nextStamp;
  for(const key of applied)root.style.removeProperty(key);
  applied=new Set();
  if(!ownUI && settings.enabled===false){delete root.dataset.gccxTheme;delete root.dataset.gccxMotion;root.removeAttribute('data-gccx-animated-art');root.removeAttribute('data-gccx-page-snow');root.style.removeProperty('color-scheme');return;}
  // Tokens a pack leaves out inherit the baked-in GCC theme.
  const values={...baked[mode],...result.theme[mode]};
  paint(result.theme.id,mode,allowMotion,values);
  if(!ownUI && packsLoaded)remember(result.theme.id,mode,allowMotion,values,settings.designTheme);
  window.dispatchEvent(new CustomEvent('gccx-theme-changed',{detail:{id:result.theme.id,mode,holiday:result.holiday}}));
 }
 function paint(id,mode,allowMotion,input){
  const values={...input};
  const hasAnimation=/^url\("data:image\/gif;base64,/.test(values['--x-header-art']||'');
  root.toggleAttribute('data-gccx-animated-art',hasAnimation);
  // Falling page snow is drawn only for themes that set it (see theme.css).
  root.toggleAttribute('data-gccx-page-snow',values['--x-page-snow-near-art']!=='none'||values['--x-page-snow-far-art']!=='none');
  root.dataset.gccxMotion=allowMotion?'animated':'static';
  if(hasAnimation && !allowMotion)values['--x-header-art']=values['--x-header-still-art']||'none';
  for(const [key,value]of Object.entries(values))if(keys.has(key)){root.style.setProperty(key,value);applied.add(key);}
  if(ownUI)for(const [alias,key]of Object.entries(aliases)){root.style.setProperty(alias,`var(${key})`);applied.add(alias);}
  root.style.colorScheme=mode;
  root.dataset.gccxTheme=id;
  root.dataset.gccxThemeMode=mode;
 }
 // The theme last shown on myGCC, kept in the page's localStorage so the next page can
 // paint it before the packs load. Rewritten only when the theme, mode, motion, chosen design
 // or extension version changes.
 const SAVED='gccx-theme-last', SAVED_KEY='gccx-theme-last-key';
 function remember(id,mode,allowMotion,values,design){
  try{
   design=design||null;
   const key=[id,mode,allowMotion,design||'',chrome.runtime.getManifest().version].join('|');
   if(localStorage.getItem(SAVED_KEY)===key)return;
   localStorage.setItem(SAVED,JSON.stringify({id,mode,allowMotion,design,values}));
   localStorage.setItem(SAVED_KEY,key);
  }catch(_){}
 }
 // Load the packs from the themes/ folder. Invalid packs are skipped; if no valid
 // default pack is found the baked-in GCC theme stays in use.
 // On portal pages a holiday theme must not flash GCC first: paint the theme saved on
 // the last visit until the packs load. With nothing saved (first visit), hold the
 // first paint instead (max 400 ms). The saved theme is used only while it still fits: the same
 // light or dark mode now, and the same chosen design. Skipped when the extension is off.
 let hold=null, early=false, earlyMode=null, packsLoaded=false;
 try{const s0=JSON.parse(localStorage.getItem('gccx-settings')||'{}');if(!ownUI && s0.enabled!==false){
  let saved=null;try{saved=JSON.parse(localStorage.getItem(SAVED)||'null');}catch(_){}
  const mode0=modeOf(s0);
  if(saved && saved.values && typeof saved.values==='object' && typeof saved.id==='string' && saved.mode===mode0 && (saved.design||null)===(s0.designTheme||null)){
   paint(saved.id,mode0,!!saved.allowMotion,saved.values);early=true;earlyMode=mode0;
  }else{
   hold=document.createElement('style');hold.textContent='html{visibility:hidden!important}';
   (document.head||root).appendChild(hold);setTimeout(()=>hold&&hold.remove(),400);
  }
 }}catch(_){}
 const release=()=>{early=false;if(hold){hold.remove();hold=null;}};
 // A reply can go missing (the background worker restarted mid-request) or arrive with errors
 // (a pack file could not be read). Then the page keeps the theme it painted from the last visit
 // and asks again, at most twice. A reply that is not complete is never saved as the last theme:
 // before, one bad reply showed GCC on that page and, saved, at the start of the next page too.
 // A complete reply on the first try (the usual case) takes the same path as before, no waiting.
 const RETRY_MS=[250,1000];
 function finish(res,complete){
  const loaded=[];
  for(const pack of (res&&res.packs)||[]){try{loaded.push(validate(pack,true));}catch(e){console.warn('[themes] skipped '+(pack&&pack.id)+': '+e.message);}}
  if(!loaded.length && !complete && early){if(hold){hold.remove();hold=null;}return;} // keep the saved theme showing
  if(loaded.length)builtins=loaded;
  if(!builtins.some(t=>t.type==='default'))builtins=[baked,...builtins];
  api.builtins=builtins;
  packsLoaded=complete;release();
  stamp='';apply();
 }
 const ready=new Promise(resolve=>{
  const ask=attempt=>{
   try{chrome.runtime.sendMessage({type:'gccx-themes'},res=>{
    const failed=!!chrome.runtime.lastError || !res || !Array.isArray(res.packs);
    const complete=!failed && !(Array.isArray(res.errors) && res.errors.length);
    if(!complete && attempt<RETRY_MS.length){setTimeout(()=>ask(attempt+1),RETRY_MS[attempt]);return;}
    finish(failed?null:res,complete);
    window.dispatchEvent(new CustomEvent('gccx-themes-loaded'));
    resolve(builtins);
   });}catch(_){release();stamp='';apply();resolve(builtins);}
  };
  ask(0);
 });
 const api={choose,apply,validate,activeHoliday,pickable,manifest,builtins,ready};
 window.GCCXThemes=api;
 api.previewId=previewId;
 api.preview=id=>{if(!isDemo)return;try{id?sessionStorage.setItem('gccx-preview-theme',id):sessionStorage.removeItem('gccx-preview-theme');}catch(_){}stamp='';apply();};
 try{apply(JSON.parse(localStorage.getItem('gccx-settings')||'{}'));}catch(_){apply({});}
 chrome.storage.local.get('settings',r=>apply(r.settings||{}));
 chrome.storage.onChanged.addListener(ch=>{if(ch.settings)apply(ch.settings.newValue||{});});
 media.addEventListener('change',()=>apply());
 reducedMotion.addEventListener('change',()=>apply());
 // Re-evaluate at least once per minute so date/holiday changes don't require a reload.
 setInterval(()=>{if(!document.hidden)apply();},60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)apply();});
})();
