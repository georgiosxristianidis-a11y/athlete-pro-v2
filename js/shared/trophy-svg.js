// @ts-check
const M='b8bcc8,8a8e9b,5c606c,3b3e48,20222a|eceef3,cfd1d8,8c909c,565a66,2b2f3a|dce8f4,a8bdd4,6a7e96,405064,1e2936|ffffff,d9e0ec,949fb4,5c667a,343b48|ffe89e,ffb300,c27d00,7a4b00,2a1a00'.split('|').map((s)=>s.split(',').map((h)=>'#'+h));
const HL='M35 28Q20 31 20 37 21 49 28 52 36 56 43 56';
const CO='M32 22Q32 45 45 59 50 66 55 66H60';
const BASE='M38 86H82L86 94H34ZM44 81H76V86H44ZM55 62Q57 75 51 81H69Q63 75 65 62Z';
const E=(x,y,rx,ry,a='')=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"${a}/>`;
const P=(d,a='')=>`<path d="${d}"${a}/>`;
const PAW=[-1,1].map((s)=>E(3.8*s,-.9,.95,1.3,` transform="rotate(${24*s} ${3.8*s} -.9)"`)+E(1.45*s,-3.1,1,1.45,` transform="rotate(${8*s} ${1.45*s} -3.1)"`)).join('')+P('M0-.3Q2.7 0 2.9 2.4 3 4.2 1.6 4.1 .7 3.7 0 3.6-.7 3.7-1.6 4.1-3 4.2-2.9 2.4-2.7 0 0-.3Z');
const DK='#fff6,#fff9,#2236,#89a7,#0007,#0002'.split(',');
const LT='#234c,#234d,#5561,#7896,#1234,#2343'.split(',');
const TK='rim,paw-rim,slot-fill,slot-rim,shadow,spine'.split(',').map((k,i)=>`var(--tr-${k},${DK[i]})`);
const cl=(v,a,b)=>Math.max(a,Math.min(b,Math.round(+v||0)));
let seq=0;

/** @param {{tier?:number,paws?:number,variant?:'mini'|'hero',lightMode?:boolean,locked?:boolean,size?:number,className?:string}} [o] */
export function renderTrophySvg(o={}){
  const H=o.variant==='hero',K=!!o.locked,n=cl(o.paws,0,3),u=`tr${++seq}`,U=`url(#${u}`;
  const [c0,c1,c2,c3,w0]=M[cl(o.tier??1,1,5)-1],sz=+o.size||(H?240:40);
  const [rim,pR,sF,sR,sh,sp]=o.lightMode==null?TK:o.lightMode?LT:DK;
  const cls=(o.className||'').split(/\s+/).filter((v)=>/^[\w-]+$/.test(v)).join(' ');
  const gr=[['l',' y2="1"',[c0,c1]],['r',' y2="1"',[c1,c2,c3]],['h','',[c0,c1,c2,c3]]].map(([k,a,cs])=>`<linearGradient id="${u}${k}"${a}>${cs.map((c,i)=>`<stop offset="${i/(cs.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`).join('');
  const sides=['l','r'].map((g,f)=>`<g${f?' transform="matrix(-1 0 0 1 120 0)"':''}>`+P(HL,` stroke-width="${H?5.9:7}"`)+P(HL,` stroke="${U}${g})" stroke-width="${H?4.4:4.8}"`)+P(CO+'V22Z',` fill="${U}${g})" stroke="none"`)+P(CO)+'</g>').join('');
  const pips=(H?[45,60,75]:[42,60,78]).map((x,i)=>{
    const on=i<n&&!K,a=` fill="${on?U+'h)':sF}" stroke="${on?pR:sR}" stroke-width="${H?.48:1.4}"`;
    return H?`<use href="#${u}p" x="${x}" y="107"${a}/>`:P(`M${x} 99l6 7-6 7-6-7Z`,a);
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg"${cls?` class="${cls}"`:''} viewBox="0 0 120 120" width="${sz}" height="${sz}" fill="none" aria-hidden="true"><defs>${gr}${H?`<g id="${u}p">${PAW}</g>`:''}</defs><g stroke="${rim}" stroke-width="${H?.9:1.5}" stroke-linejoin="round" stroke-linecap="round"${K?' opacity=".34"':''}>${E(60,95.5,27,3.5,` stroke="none" fill="${sh}"`)}<g fill="${U}h)">${P(BASE)}<rect x="53" y="71" width="14" height="3.2" rx="1.5"/></g>${sides}${P('M60.3 25V64',` stroke="${sp}" stroke-width="${H?.5:.9}"`)}${E(60,22,27.5,3.1,` fill="${w0}" stroke="${U}h)" stroke-width="${H?1.2:1.6}"`)}${pips}</g></svg>`;
}
