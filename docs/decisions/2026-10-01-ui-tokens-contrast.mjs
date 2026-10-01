const L={canvas:'#FAFBFA',panel:'#F1F5F4',raised:'#FFFFFF',border:'#DCE5E3',text:'#10201D',muted:'#4B5E5A',accent:'#0F766E',accentText:'#0F766E',accentSoft:'#CCFBF1',onAccent:'#FFFFFF',grid:'#EBF0EF',strong:'#68807B',danger:'#B91C1C',warning:'#B45309',warningText:'#92400E',success:'#15803D',ring:'#0F766E'};
const D={canvas:'#0C1413',panel:'#121C1B',raised:'#18241F',border:'#2A3A37',text:'#E6EFEC',muted:'#9DB0AB',accent:'#0F766E',accentText:'#5EEAD4',accentSoft:'#12423D',onAccent:'#FFFFFF',grid:'#17221F',strong:'#6A8480',danger:'#F87171',warning:'#FBBF24',warningText:'#FBBF24',success:'#4ADE80',ring:'#5EEAD4'};
const lin=c=>{c/=255;return c<=.03928?c/12.92:((c+.055)/1.055)**2.4};
const lum=h=>{const n=parseInt(h.slice(1),16);return .2126*lin(n>>16)+.7152*lin(n>>8&255)+.0722*lin(n&255)};
const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
const mix=(f,b,a)=>{const x=parseInt(f.slice(1),16),y=parseInt(b.slice(1),16);const ch=sh=>Math.round(a*(x>>sh&255)+(1-a)*(y>>sh&255));return '#'+[16,8,0].map(sh=>ch(sh).toString(16).padStart(2,'0')).join('').toUpperCase()};
const pairs=(T)=>{const p=[];
for(const s of ['canvas','panel','raised']){p.push(['text',`text on ${s}`,T.text,T[s],4.5]);p.push(['text',`text-muted on ${s}`,T.muted,T[s],4.5]);p.push(['text',`accent-text on ${s}`,T.accentText,T[s],4.5]);
for(const k of ['danger','warning','success'])p.push(['text',`${k} on ${s}`,T[k],T[s],4.5]);
p.push(['text',`warning-text on ${s}`,T.warningText,T[s],4.5]);
for(const a of [10,15])p.push(['text',`danger on danger/${a} tint over ${s}`,T.danger,mix(T.danger,T[s],a/100),4.5]);
for(const a of [10,15])p.push(['text',`warning-text on warning/${a} tint over ${s}`,T.warningText,mix(T.warning,T[s],a/100),4.5]);
for(const a of [10,15])p.push(['info',`raw warning on warning/${a} tint over ${s} (informational)`,T.warning,mix(T.warning,T[s],a/100),0]);
p.push(['ui',`ring on ${s}`,T.ring,T[s],3]);p.push(['ui',`accent-text as outline/active indicator on ${s}`,T.accentText,T[s],3]);p.push(['ui',`border-strong (input boundary) on ${s}`,T.strong,T[s],3]);}
p.push(['text','on-accent (white) on accent fill',T.onAccent,T.accent,4.5]);
p.push(['text','accent-text on accent-soft',T.accentText,T.accentSoft,4.5]);p.push(['text','text on accent-soft',T.text,T.accentSoft,4.5]);
p.push(['ui','accent-soft fill vs raised (informational)',T.accentSoft,T.raised,0]);
p.push(['ui','border on canvas (decorative; inputs use ring/accent)',T.border,T.canvas,0]);
p.push(['ui','grid on canvas (decorative)',T.grid,T.canvas,0]);
return p};
let out='';let fail=0;
for(const [n,T] of [['Light',L],['Dark',D]]){out+=`\n### ${n}\n\n| Pair | Foreground | Background | Ratio | Required | Result |\n|---|---|---|---|---|---|\n`;
for(const [k,name,f,b,req] of pairs(T)){const r=cr(f,b);const ok=req===0?'n/a':r>=req?'PASS':'FAIL';if(ok==='FAIL')fail++;out+=`| ${name} | ${f} | ${b} | ${r.toFixed(2)} | ${req||'-'} | ${ok} |\n`}}
console.log(out);console.log('FAILS',fail);
