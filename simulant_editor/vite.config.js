import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(__dirname, 'src/data');
const GAME_HTML_PATH = path.resolve(__dirname, 'Simulant alpha.html');
const ALLOWED_FILES = new Set(['weapons.json', 'enemies.json', 'player.json', 'maps.json', 'audio.json', 'animations.json']);

function buildGamePlaytestHtml(reqUrl) {
  let html = fs.readFileSync(GAME_HTML_PATH, 'utf8');
  let weapons = [];
  let enemies = [];
  let player = null;
  let map = null;
  let audio = [];
  try {
    weapons = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'weapons.json'), 'utf8'));
  } catch {
    weapons = [];
  }
  try {
    enemies = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'enemies.json'), 'utf8'));
  } catch {
    enemies = [];
  }
  try {
    const pList = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'player.json'), 'utf8'));
    player = Array.isArray(pList) ? pList[0] : pList;
  } catch {
    player = null;
  }
  try {
    const mList = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps.json'), 'utf8'));
    map = Array.isArray(mList) ? mList[0] : mList;
  } catch {
    map = null;
  }
  try {
    audio = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'audio.json'), 'utf8'));
  } catch {
    audio = [];
  }

  const url = new URL(reqUrl, 'http://localhost');
  const activeWeapon = url.searchParams.get('weapon') || '';
  const activeMap = url.searchParams.get('map') || 'the_spire';
  const isTestArena = activeMap === 'test_arena';
  const weaponsMap = Object.fromEntries(weapons.map((w) => [w.id, w]));
  const enemiesMap = Object.fromEntries(enemies.map((e) => [e.id, e]));

  // 1. Inject studio data into <head>
  const dataTag = `<script>window.__STUDIO_WEAPONS__=${JSON.stringify(weaponsMap)};window.__STUDIO_ENEMIES__=${JSON.stringify(enemiesMap)};window.__STUDIO_PLAYER__=${JSON.stringify(player)};window.__STUDIO_MAP__=${JSON.stringify(map)};window.__STUDIO_AUDIO__=${JSON.stringify(audio)};window.__STUDIO_ACTIVE_WEAPON__=${JSON.stringify(activeWeapon)};window.__STUDIO_MAP_MODE__=${JSON.stringify(activeMap)};window.__STUDIO_NO_AGGRO__=${isTestArena ? 'true' : 'false'};</script>`;
  html = html.replace('</head>', `${dataTag}</head>`);

  // 2. Patch ly BEFORE uy=Object.keys(ly) so brand-new weapons (like TILIDA) appear in the Loadout menu!
  const uyAnchor = ',uy=Object.keys(ly)';
  if (html.includes(uyAnchor)) {
    const lyRegisterPatch = `,__studioReg=(function(){const sw=window.__STUDIO_WEAPONS__||{};const slotNames={1:'primary',2:'secondary',3:'heavy'};const templates={primary:'joyeuse',secondary:'hauteclere',heavy:'almace'};for(const [id,w] of Object.entries(sw)){const slot=slotNames[w.slot]||(ly[id]?.slot)||'primary';const tpl=ly[id]||ly[templates[slot]]||ly.joyeuse;const entry=ly[id]||(ly[id]=JSON.parse(JSON.stringify(tpl)));if(w.name)entry.name=w.name;if(w.type)entry.type=w.type;if(w.blurb)entry.blurb=w.blurb;entry.slot=slot;if(w.stats){if(w.stats.damage!=null)entry.damage=Number(w.stats.damage);if(w.stats.magazineSize!=null){entry.magazine=Number(w.stats.magazineSize);entry.reserve=Math.max(entry.magazine*4,entry.reserve||entry.magazine*4);}if(w.stats.reloadTime!=null)entry.reload=Number(w.stats.reloadTime);if(w.stats.fireRate>0)entry.interval=1/Number(w.stats.fireRate);if(w.stats.spread!=null)entry.spread=Number(w.stats.spread);if(w.stats.recoil!=null)entry.kick=Number(w.stats.recoil);const pt=w.stats.projectileType;if(pt==='hitscan'){entry.pellets=1;entry.burst=1;delete entry.shell;delete entry.pierce;delete entry.charge;}else if(pt==='burst'){entry.pellets=1;entry.burst=3;entry.burstGap=0.065;delete entry.shell;}else if(pt==='pellets'){entry.pellets=9;entry.burst=1;delete entry.shell;}else if(pt==='rail'){entry.pellets=1;entry.burst=1;entry.pierce=true;entry.charge=0.25;delete entry.shell;}else if(pt==='grenade'){entry.pellets=1;entry.burst=1;entry.shell={speed:30,gravity:16,radius:4.5,fuse:1.6,bounces:true};}else if(pt==='rocket'){entry.pellets=1;entry.burst=1;entry.shell={speed:42,gravity:0,radius:6,fuse:5,bounces:false};}}if(w.scope){entry.scope=!!w.scope.enabled;if(w.scope.enabled&&w.scope.zoom>0){entry.zoom=Number(w.scope.zoom);entry.aimSpread=0;}entry.studioScope=w.scope;}}return true;})()${uyAnchor}`;
    html = html.replace(uyAnchor, lyRegisterPatch);
  }

  // 3. Patch default loadout (py) so activeWeapon is pre-equipped in its slot
  const pyAnchor = 'py={primary:`joyeuse`,secondary:`durendal`,heavy:`almace`}';
  if (html.includes(pyAnchor)) {
    const pyPatch = `py=(function(){const _p={primary:'joyeuse',secondary:'durendal',heavy:'almace'};const aw=window.__STUDIO_ACTIVE_WEAPON__;if(aw&&ly[aw]){_p[ly[aw].slot]=aw;}return _p;})()`;
    html = html.replace(pyAnchor, pyPatch);
  }

  // 3b. Patch E2 ("The Spire" map OR "Enemy Test Arena" when ?map=test_arena)
  const e2EndAnchor = 'pickups:[]},e4=E2,';
  if (html.includes(e2EndAnchor)) {
    const e2Patch = `pickups:[]},__studioMap=(function(){if(window.__STUDIO_MAP_MODE__==='test_arena'){const AX=500,AY=40,AZ=500;E2.spawn={x:AX,y:AY,z:AZ+16,yaw:0};E2.platforms=[{id:'test_arena',x0:AX-37,x1:AX+37,z0:AZ-37,z1:AZ+37,top:AY},...(E2.platforms||[])];if(Array.isArray(E2.checkpoints)&&E2.checkpoints[0]){E2.checkpoints[0]={...E2.checkpoints[0],x:AX,y:AY,z:AZ+16,yaw:0};}E2.blocks=[...(E2.blocks||[]),{id:'arena_floor',x:AX,y:AY-1,z:AZ,w:76,h:2,d:76,role:'base',solid:true},{id:'wall_n',x:AX,y:AY+3,z:AZ-38,w:76,h:6,d:2,role:'deep',solid:true},{id:'wall_s',x:AX,y:AY+3,z:AZ+38,w:76,h:6,d:2,role:'deep',solid:true},{id:'wall_w',x:AX-38,y:AY+3,z:AZ,w:2,h:6,d:76,role:'deep',solid:true},{id:'wall_e',x:AX+38,y:AY+3,z:AZ,w:2,h:6,d:76,role:'deep',solid:true},{id:'cover_l',x:AX-12,y:AY+1.2,z:AZ+4,w:4.5,h:2.4,d:1.2,role:'mid',solid:true},{id:'cover_r',x:AX+12,y:AY+1.2,z:AZ+4,w:4.5,h:2.4,d:1.2,role:'mid',solid:true},{id:'trim_n',x:AX,y:AY+6.15,z:AZ-38,w:24,h:0.3,d:2.1,role:'green',solid:false}];return E2;}const sm=window.__STUDIO_MAP__;if(!sm)return E2;if(sm.spawn&&Array.isArray(sm.spawn.pos)){E2.spawn={x:sm.spawn.pos[0]||0,y:sm.spawn.pos[1]||0,z:sm.spawn.pos[2]||212,yaw:sm.spawn.yaw||0};}if(Array.isArray(sm.checkpoints)&&sm.checkpoints.length){E2.checkpoints=sm.checkpoints.map(cp=>({id:cp.id||'cp',x:cp.pos?.[0]||0,y:cp.pos?.[1]||0,z:cp.pos?.[2]||0,yaw:cp.yaw||0}));}if(Array.isArray(sm.gates)&&sm.gates.length){E2.gates=sm.gates.map(g=>({id:g.id||'gate',kind:g.kind||'door',x:g.pos?.[0]||0,y:g.pos?.[1]||2,z:g.pos?.[2]||0,w:g.scale?.[0]||5,h:g.scale?.[1]||4,d:g.scale?.[2]||0.4,closed:g.trigger||'until the fight is won'}));}if(Array.isArray(sm.platforms)&&sm.platforms.length){const t2r={static:'base',floating:'mid',moving:'green',glass:'glass'};E2.blocks=sm.platforms.filter(p=>p.visible!==false).map((p,idx)=>({id:p.name||('block_'+idx),x:p.pos?.[0]||0,y:p.pos?.[1]||0,z:p.pos?.[2]||0,w:Math.max(0.2,p.scale?.[0]||4),h:Math.max(0.1,p.scale?.[1]||1),d:Math.max(0.2,p.scale?.[2]||4),role:p.role||t2r[p.type]||'base',solid:p.solid!==false}));}if(Array.isArray(sm.trees)){E2.trees=sm.trees.filter(t=>t.visible!==false).map(t=>({x:t.pos?.[0]||0,y:t.pos?.[1]||0,z:t.pos?.[2]||0,height:(t.height||6)*(t.scale?.[1]??1),trunk:(t.trunk||3.3)*(t.scale?.[1]??1),crownWidth:(t.crownWidth||4.2)*(((t.scale?.[0]??1)+(t.scale?.[2]??1))/2),crown:t.crown||'discs'}));}if(Array.isArray(sm.formations)){for(const fm of sm.formations){if(fm.visible===false)continue;const fx=fm.pos?.[0]||0,fy=fm.pos?.[1]||0,fz=fm.pos?.[2]||0,sx=fm.scale?.[0]??1,sy=fm.scale?.[1]??1,sz=fm.scale?.[2]??1;const addB=(dx,dy,dz,w,h,d,role)=>E2.blocks.push({id:fm.name||'formation',x:fx+dx*sx,y:fy+dy*sy,z:fz+dz*sz,w:Math.max(0.2,w*sx),h:Math.max(0.1,h*sy),d:Math.max(0.2,d*sz),role,solid:true});if(fm.preset==='pillar'){addB(0,0.4,0,2.4,0.8,2.4,'deep');addB(0,4.4,0,1.5,7.2,1.5,'base');addB(0,8.2,0,2.1,0.45,2.1,'green');addB(0,8.8,0,2.5,0.75,2.5,'mid');}else if(fm.preset==='cover'){addB(0,0.9,0,4.6,1.8,0.7,'mid');addB(2.0,0.7,1.2,0.7,1.4,2.2,'deep');addB(0,1.85,0,4.7,0.14,0.76,'green');}else{addB(0,1.0,0,2.8,2.0,2.4,'deep');addB(1.5,0.7,0.6,1.9,1.4,1.7,'mid');addB(-1.3,0.6,-0.4,1.7,1.2,1.5,'deep');}}}return E2;})(),e4=E2,`;
    html = html.replace(e2EndAnchor, e2Patch);
  }

  // 4. Register new weapons into rw (3D rig/muzzle/hands/counter metadata) + apply edited ammoCounter
  const rwEndAnchor = '}};function iw(';
  if (html.includes(rwEndAnchor)) {
    const rwPatch = `}};for(const [id,w] of Object.entries(window.__STUDIO_WEAPONS__||{})){if(!rw[id]){const tpl=w.slot===2?rw.hauteclere:(w.slot===3?rw.almace:rw.colada);rw[id]={...tpl};}if(Array.isArray(w.muzzleOffset)){rw[id]={...rw[id],muzzle:[w.muzzleOffset[0]||0,w.muzzleOffset[1]||0,-(w.muzzleOffset[2]||-0.6)]};}if(w.ammoCounter){const ac=w.ammoCounter,at=ac.at||[0,0.05,0.03];rw[id]={...rw[id],counter:{at:[at[0]||0,at[1]||0.05,-(at[2]||0)],width:ac.width??0.088,nose:ac.nose??0.12,visible:ac.visible!==false}};}}function iw(`;
    html = html.replace(rwEndAnchor, rwPatch);
  }

  // 5. Register new weapons into hw (side ammo counter placement) + apply edited sideDisplay
  const hwEndAnchor = 'plate:!0}};function gw(';
  if (html.includes(hwEndAnchor)) {
    const hwPatch = `plate:!0}};for(const [id,w] of Object.entries(window.__STUDIO_WEAPONS__||{})){if(!hw[id]){hw[id]={...(w.slot===3?hw.almace:hw.joyeuse)};}if(w.sideDisplay){const sd=w.sideDisplay,at=sd.at||[-0.02,-0.014,-0.06];hw[id]={...hw[id],at:[at[0]||0,at[1]||0,-(at[2]||0)],width:sd.width??0.13,lean:sd.lean??0,plate:!!sd.plate,visible:sd.visible!==false};}}function gw(`;
    html = html.replace(hwEndAnchor, hwPatch);
  }

  // 5b. Apply Player Wrist HUD position/rotation/scale/visibility & Player Arm 3D parts from player.json
  const armMountAnchor = 'e.name=`armMount`,e.position.set(0,.037,.13),e.rotation.x=-.05,o.add(e)}return i}';
  if (html.includes(armMountAnchor)) {
    const armPatch = `e.name='armMount';const _ph=window.__STUDIO_PLAYER__?.hud;if(_ph){const wp=_ph.wristPos||[-0.04,0.007,0.18],wr=_ph.wristRot||[-0.05,0,0];e.position.set((wp[0]||0)+0.04,(wp[1]||0)+0.03,(wp[2]||0)-0.05);e.rotation.set(wr[0]||0,wr[1]||0,wr[2]||0);e.scale.setScalar(Math.max(0.2,_ph.wristScale??1));e.visible=_ph.visible!==false;}else{e.position.set(0,.037,.13);e.rotation.x=-.05;}o.add(e)}(function(){const sp=window.__STUDIO_PLAYER__;if(!sp||!Array.isArray(sp.parts)||!sp.parts.length)return;const mirror=e>0?-1:1;for(let k=i.children.length-1;k>=0;k--){if(i.children[k]!==o)i.remove(i.children[k]);}for(let k=o.children.length-1;k>=0;k--){if(o.children[k].name!=='armMount')o.remove(o.children[k]);}const hg=new mi();i.add(hg);for(const pt of sp.parts){if(pt.visible===false)continue;let g;if(pt.type==='tube'){const seg=Math.max(3,Math.round(pt.segments??6));g=new sl(pt.radiusTop??pt.radiusBottom??.03,pt.radiusBottom??.03,pt.height??.14,seg);g.rotateY(Math.PI/seg);}else if(pt.type==='sphere'){g=new Sd(.5,16,12);}else if(pt.type==='cylinder'){g=new sl(.5,.5,1,16);}else if(pt.type==='cone'){g=new sl(0,.5,1,16);}else{g=new al(1,1,1);}const isGlow=pt.emissive&&pt.emissive!=='#000000';const mat=isGlow?t.glow.clone():t.shell.clone();mat.color=new B(pt.color||'#f5f9f7');if(pt.opacity!=null&&pt.opacity<1){mat.transparent=true;mat.opacity=pt.opacity;}const m=new H(g,mat);const p=pt.pos||[0,0,0],r0=pt.rot||[0,0,0],sc=pt.scale||[1,1,1];const isArm=/arm|wrist/i.test(pt.name||'')||(pt.type==='tube'&&(p[2]||0)>0.02);if(isArm){m.position.set(((p[0]||0)+0.04)*mirror,(p[1]||0)+0.03,(p[2]||0)-0.05);m.rotation.set(r0[0]||0,(r0[1]||0)*mirror,(r0[2]||0)*mirror);m.scale.set(Math.max(.002,sc[0]??1),Math.max(.002,sc[1]??1),Math.max(.002,sc[2]??1));if(!isGlow){m.add(new Tc(new ml(g,26),n));}o.add(m);}else{m.position.set((p[0]||0)*mirror,p[1]||0,p[2]||0);m.rotation.set(r0[0]||0,(r0[1]||0)*mirror,(r0[2]||0)*mirror);m.scale.set(Math.max(.002,sc[0]??1),Math.max(.002,sc[1]??1),Math.max(.002,sc[2]??1));if(!isGlow){m.add(new Tc(new ml(g,26),n));}hg.add(m);}}})();return i}`;
    html = html.replace(armMountAnchor, armPatch);
  }

  // 5c. Apply custom Wrist HUD inner layout (health, shield, dash, grenade, melee, panel BG) inside Ev.paint()
  const evPaintAnchor = 'if(vv(e,[18,40,46,v-62],o,b,c),vv(e,[76,40,26,v-62],n?1:s,n?t.threat:i?`#ffffff`:wv,l),p){let t=m||g?`#ffffff`:y;vv(e,[114,40,26,v-122],m?f:d,t),e.fillStyle=e.strokeStyle=t,e.globalAlpha=m||h?1:.4,_v(e,Cv,127,v-46,24),e.lineWidth=6,m||h?e.fill():e.stroke(),e.globalAlpha=1}let x=(t,n,r)=>{let i=p?222:206,a=p?58:66,o=r>=1,s=()=>{for(let r of Sv[t])_v(e,r,i,n,a),e.fill()};e.fillStyle=y,e.globalAlpha=o?1:.28,s(),!o&&r>0&&(e.save(),e.beginPath(),e.rect(i-a*1.2,n+a-2*a*r,a*2.4,2*a*r),e.clip(),e.globalAlpha=.6,s(),e.restore()),e.globalAlpha=1},[S,C,w,T]=u;x(`dash`,112,Math.max(S,C)),[S,C].forEach((t,n)=>vv(e,[(p?166:146)+n*60,190,52,14],t>=1?1:t,y)),x(`grenade`,312,w),x(`melee`,486,T)';
  if (html.includes(evPaintAnchor)) {
    const evLayoutPatch = `const _L=window.__STUDIO_PLAYER__?.hud?.layout;if(_L&&this.root.children[0]){this.root.children[0].visible=_L.showPanel!==false;}const _hb=_L?.health||{visible:true,x:18,y:40,w:46,h:v-62,color:b};const _sb=_L?.shield||{visible:true,x:76,y:40,w:26,h:v-62,color:wv};const _db=_L?.dash||{visible:true,x:p?222:206,y:112,size:p?58:66,color:y};const _gb=_L?.grenade||{visible:true,x:p?222:206,y:312,size:p?58:66,color:y};const _mb=_L?.melee||{visible:true,x:p?222:206,y:486,size:p?58:66,color:y};if(_hb.visible!==false)vv(e,[_hb.x,_hb.y,_hb.w,_hb.h],o,r?b:(_hb.color||b),c);if(_sb.visible!==false)vv(e,[_sb.x,_sb.y,_sb.w,_sb.h],n?1:s,n?t.threat:i?'#ffffff':(_sb.color||wv),l);if(p){const _ub=_L?.ultimate||{visible:true,x:114,y:40,w:26,h:v-122,color:y};if(_ub.visible!==false){let t=m||g?'#ffffff':(_ub.color||y);vv(e,[_ub.x,_ub.y,_ub.w,_ub.h],m?f:d,t),e.fillStyle=e.strokeStyle=t,e.globalAlpha=m||h?1:.4,_v(e,Cv,_ub.x+_ub.w/2,_ub.y+_ub.h+34,24),e.lineWidth=6,m||h?e.fill():e.stroke(),e.globalAlpha=1}}let x=(t,cfg,r0)=>{if(!cfg||cfg.visible===false)return;let i0=cfg.x,n0=cfg.y,a0=cfg.size||66,col=cfg.color||y,o0=r0>=1,s0=()=>{for(let r of Sv[t])_v(e,r,i0,n0,a0),e.fill()};e.fillStyle=col,e.globalAlpha=o0?1:.28,s0(),!o0&&r0>0&&(e.save(),e.beginPath(),e.rect(i0-a0*1.2,n0+a0-2*a0*r0,a0*2.4,2*a0*r0),e.clip(),e.globalAlpha=.6,s0(),e.restore()),e.globalAlpha=1},[S,C,w,T]=u;x('dash',_db,Math.max(S,C));if(_db.visible!==false)[S,C].forEach((t,n)=>vv(e,[_db.x-60+n*60,_db.y+Math.round((_db.size||66)*1.18),52,14],t>=1?1:t,_db.color||y));x('grenade',_gb,w);x('melee',_mb,T)`;
    html = html.replace(evPaintAnchor, evLayoutPatch);
  }

  // 6. Patch weapon 3D mesh builder pw() to render user-edited parts[] + honor counter/sideDisplay visibility
  const pwReturnAnchor = 'return{root:o,parts:a,old:s,side:c,coils:v}}function mw(';
  if (html.includes(pwReturnAnchor)) {
    const meshPatch = `
;(function(){
  const sw=(window.__STUDIO_WEAPONS__||{})[e];
  if(!sw)return;
  if(sw.sideDisplay&&sw.sideDisplay.visible===false){c.visible=false;}
  if(sw.ammoCounter&&(sw.ammoCounter.visible===false||sw.ammoCounter.background===false)){for(const ch of o.children){if(ch!==c&&!Object.values(a).includes(ch)&&ch!==s&&!v.includes(ch))ch.visible=false;}}
  if(!Array.isArray(sw.parts)||!sw.parts.length)return;
  for(const grp of Object.values(a)){while(grp.children.length)grp.remove(grp.children[0]);}
  for(const cl of v){cl.visible=false;}
  const mkBlock=(bottom,top)=>{
    const r=Math.min(bottom.length,top.length),all=[...bottom,...top],pos=[];
    const ctr=[0,1,2].map(k=>all.reduce((acc,p)=>acc+p[k],0)/all.length);
    const tri=(p0,p1,p2)=>{
      const ab=[p1[0]-p0[0],p1[1]-p0[1],p1[2]-p0[2]],ac=[p2[0]-p0[0],p2[1]-p0[1],p2[2]-p0[2]];
      const dot=(ab[1]*ac[2]-ab[2]*ac[1])*(p0[0]-ctr[0])+(ab[2]*ac[0]-ab[0]*ac[2])*(p0[1]-ctr[1])+(ab[0]*ac[1]-ab[1]*ac[0])*(p0[2]-ctr[2]);
      for(const [x,y,z0] of (dot>0?[p0,p2,p1]:[p0,p1,p2]))pos.push(x,y,-z0);
    };
    for(let idx=0;idx<r;idx++){const nx=(idx+1)%r;tri(bottom[idx],bottom[nx],top[nx]);tri(bottom[idx],top[nx],top[idx]);if(idx>0&&nx>0){tri(top[0],top[idx],top[nx]);tri(bottom[0],bottom[idx],bottom[nx]);}}
    const g=new bo();g.setAttribute('position',new V(pos,3));g.computeVertexNormals();return g;
  };
  for(const pt of sw.parts){
    if(pt.visible===false)continue;
    let g;
    if(pt.type==='plate'){
      const pts=pt.points&&pt.points.length>=3?pt.points:[[-.08,-.04],[.08,-.04],[.06,.04],[-.06,.04]];
      const dp=Math.max(.002,pt.depth??.03),bv=Math.min(pt.bevel??.004,dp*.3);
      g=new hd(new du(pts.map(([z0,y0])=>new R(z0,y0))),{depth:Math.max(.001,dp-2*bv),bevelEnabled:bv>0,bevelThickness:bv,bevelSize:bv,bevelOffset:-bv,bevelSegments:1});
      g.translate(0,0,-(dp-2*bv)/2);g.rotateY(Math.PI/2);
    }else if(pt.type==='block'){
      g=mkBlock(pt.bottom||[[-.04,-.02,.08],[.04,-.02,.08],[.02,-.02,-.08],[-.02,-.02,-.08]],pt.top||[[-.03,.02,.07],[.03,.02,.07],[.015,.02,-.07],[-.015,.02,-.07]]);
    }else if(pt.type==='dart'){
      const L=pt.length??.28,W=pt.width??.08,H0=pt.height??.035,hL=L/2,hW=W/2;
      g=mkBlock([[-.004,0,hL],[-hW,0,-hL*.2],[-hW*.45,0,-hL],[hW*.45,0,-hL],[hW,0,-hL*.2],[.004,0,hL]],[[-.002,H0*.35,hL-.015],[-hW*.4,H0,-hL*.2],[-hW*.28,H0,-hL+.01],[hW*.28,H0,-hL+.01],[hW*.4,H0,-hL*.2],[.002,H0*.35,hL-.015]]);
    }else if(pt.type==='bar'){
      const fa=pt.from||[0,0,.08],fb=pt.to||[0,0,-.08];
      const va=new z(fa[0],fa[1],fa[2]),vb=new z(fb[0],fb[1],fb[2]),df=vb.clone().sub(va);
      g=new al(pt.width??pt.thick??.012,pt.thick??.012,Math.max(.002,df.length()));
      const dir=df.normalize(),upRef=Math.abs(dir.z)>.2?new z(0,1,0):new z(0,0,1),rt=upRef.cross(dir).normalize();
      g.applyMatrix4(new dr().makeBasis(rt,dir.clone().cross(rt),dir));
    }else if(pt.type==='tube'){
      const seg=Math.max(3,Math.round(pt.segments??8));
      g=new sl(pt.radiusTop??pt.radiusBottom??.03,pt.radiusBottom??.03,pt.height??.14,seg);g.rotateY(Math.PI/seg);
    }else if(pt.type==='sphere'){
      g=new Sd(.5,16,12);
    }else if(pt.type==='cylinder'){
      g=new sl(.5,.5,1,16);
    }else if(pt.type==='cone'){
      g=new sl(0,.5,1,16);
    }else{
      g=new al(1,1,1);
    }
    const isGlow=pt.emissive&&pt.emissive!=='#000000';
    const mat=isGlow?t.glow.clone():t.shell.clone();
    mat.color=new B(pt.color||'#f5f9f7');
    if(pt.opacity!=null&&pt.opacity<1){mat.transparent=true;mat.opacity=pt.opacity;}
    const m=new H(g,mat);
    const p=pt.pos||[0,0,0],r0=pt.rot||[0,0,0],sc=pt.scale||[1,1,1];
    const grp=(pt.group&&a[pt.group])?a[pt.group]:a.body;
    m.position.set((p[0]||0)-grp.position.x,(p[1]||0)-grp.position.y,(p[2]||0)-grp.position.z);
    m.rotation.set(r0[0]||0,r0[1]||0,r0[2]||0);
    m.scale.set(Math.max(.002,sc[0]??1),Math.max(.002,sc[1]??1),Math.max(.002,sc[2]??1));
    if(!isGlow){m.add(new Tc(new ml(g,pt.type==='block'||pt.type==='dart'?12:26),n));}
    grp.add(m);
  }
  if(typeof s!=='undefined'&&s&&a.mag){
    while(s.children.length)s.remove(s.children[0]);
    for(const ch of a.mag.children)s.add(ch.clone());
    s.position.copy(a.mag.position);
    s.visible=false;
  }
})();
` + pwReturnAnchor;
    html = html.replace(pwReturnAnchor, meshPatch);
  }

  // 6b. Dynamic rectangular / circular translucent ADS scope overlay in oe()
  const scopeHudAnchor = '$(`scope`).hidden=!r,r&&ie(`scopeAmmo`,';
  if (html.includes(scopeHudAnchor)) {
    const scopePatch = `$(` + '`scope`' + `).hidden=!r;if(r){const _sc=e.now.studioScope;const _el=$(` + '`scope`' + `);const _op=_sc&&_sc.bgOpacity!=null?_sc.bgOpacity:1;if(_sc&&_sc.shape==='rect'){const _w=_sc.width||64,_h=_sc.height||34;let _vf=_el.querySelector('.studio-visor-frame');if(!_vf){_vf=document.createElement('div');_vf.className='studio-visor-frame';_vf.style.cssText='position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);pointer-events:none;border:2px solid var(--core);border-radius:4px;';_el.appendChild(_vf);}_vf.style.display='block';_vf.style.width=_w+'vw';_vf.style.height=_h+'vh';_vf.style.boxShadow='0 0 0 200vmax rgba(10,18,17,'+_op+'), inset 0 0 24px rgba(107,235,255,0.12)';_el.style.background='linear-gradient(var(--core), var(--core)) center / 1px '+_h+'vh no-repeat, linear-gradient(var(--core), var(--core)) center / '+_w+'vw 1px no-repeat';const _svg=_el.querySelector('svg');if(_svg)_svg.style.display='none';}else{const _vf=_el.querySelector('.studio-visor-frame');if(_vf)_vf.style.display='none';const _svg=_el.querySelector('svg');if(_svg)_svg.style.display='';_el.style.background='linear-gradient(var(--core), var(--core)) center / 1px 76vh no-repeat, linear-gradient(var(--core), var(--core)) center / 76vh 1px no-repeat, radial-gradient(circle at center, transparent 37.6vh, rgba(10,18,17,'+_op+') 38vh)';}}r&&ie(` + '`scopeAmmo`' + `,`;
    html = html.replace(scopeHudAnchor, scopePatch);
  }

  // 6c. Hook n9.play(e, t) so edited multi-layer sounds from audio.json play LIVE in-game!
  const n9PlayAnchor = 'play(e,t={}){let{ctx:n}=this;if(!n||n instanceof AudioContext&&n.state!==`running`)return 0;';
  if (html.includes(n9PlayAnchor)) {
    const audioHook = `${n9PlayAnchor}(function(_id,_opts,_ctx,_dest,_hear){const list=window.__STUDIO_AUDIO__;if(!Array.isArray(list)||!list.length)return false;const find=()=>{const byId=list.find(s=>s.id===_id);if(byId)return byId;const byWep=list.find(s=>s.category==='weapon'&&s.subcategory==='fire'&&s.weaponId===_id);if(byWep)return byWep;if(_id.includes('_')){const wId=_id.split('_')[0];const byRel=list.find(s=>s.category==='weapon'&&s.subcategory==='reload'&&s.weaponId===wId);if(byRel)return byRel;}const alias={dash:'player_dash',shieldBreak:'player_shield_break',awake:'enemy_spawn',hit:'enemy_hit',sniperAim:'enemy_ability_charge',droneShot:'enemy_shoot_drone',stepGrass:'walk_grass',stepStone:'walk_stone',stepGlass:'walk_glass'};if(alias[_id])return list.find(s=>s.id===alias[_id]);return null;};const snd=find();if(!snd||!Array.isArray(snd.layers)||!snd.layers.length)return false;const {near=1,pan=0}=_hear||{};const gScale=near*(_opts.gain??1);if(gScale<0.02)return true;const tStart=_ctx.currentTime+(_opts.delay??0);const mGain=_ctx.createGain();mGain.gain.setValueAtTime(Math.max(0.01,Math.min(2,(snd.masterGain??0.8)*gScale)),tStart);const shaper=_ctx.createWaveShaper();const dk=Math.max(0,Number(snd.drive)||0)*35;const curve=new Float32Array(256);for(let k=0;k<256;k++){const x=(k*2)/256-1;curve[k]=dk>0.01?((3+dk)*x*20*(Math.PI/180))/(Math.PI+dk*Math.abs(x)):x;}shaper.curve=curve;shaper.connect(mGain);mGain.connect(_dest);const hasSolo=snd.layers.some(l=>l.solo&&!l.muted);for(const l of snd.layers){if(l.muted||(hasSolo&&!l.solo))continue;const t0=tStart+Math.max(0,Number(l.delay)||0),atk=Math.max(0.001,Number(l.attack)||0.003),dec=Math.max(0.01,Number(l.decay)||0.16),tEnd=t0+atk+dec;const env=_ctx.createGain();env.gain.setValueAtTime(0.0001,t0);env.gain.linearRampToValueAtTime(Math.max(0.001,Math.min(1.5,Number(l.gain)??0.5)),t0+atk);env.gain.exponentialRampToValueAtTime(0.0001,tEnd);const flt=_ctx.createBiquadFilter();flt.type=['lowpass','highpass','bandpass'].includes(l.filterType)?l.filterType:'lowpass';flt.frequency.setValueAtTime(Math.max(30,Math.min(18000,Number(l.filterFreq)||3200)),t0);flt.Q.value=Math.max(0.2,Math.min(18,Number(l.filterQ)||1.2));flt.connect(env);const totalPan=Math.max(-1,Math.min(1,(Number(l.pan)||0)+pan));if(typeof _ctx.createStereoPanner==='function'&&Math.abs(totalPan)>0.02){const pn=_ctx.createStereoPanner();pn.pan.setValueAtTime(totalPan,t0);env.connect(pn);pn.connect(shaper);}else{env.connect(shaper);}if(l.kind==='noise'){const len=Math.max(256,Math.floor(_ctx.sampleRate*(atk+dec+0.05)));const buf=_ctx.createBuffer(1,len,_ctx.sampleRate);const d=buf.getChannelData(0);let b0=0,b1=0,b2=0,last=0;for(let k=0;k<len;k++){const w=Math.random()*2-1;if(l.noiseType==='pink'){b0=0.99765*b0+w*0.099046;b1=0.963*b1+w*0.2965164;b2=0.57*b2+w*1.0526913;d[k]=Math.max(-1,Math.min(1,(b0+b1+b2+w*0.1848)*0.22));}else if(l.noiseType==='brown'){last=(last+0.03*w)/1.03;d[k]=Math.max(-1,Math.min(1,last*3.2));}else{d[k]=w;}}const src=_ctx.createBufferSource();src.buffer=buf;src.connect(flt);src.start(t0);src.stop(tEnd+0.03);}else{const osc=_ctx.createOscillator();osc.type=['sine','square','sawtooth','triangle'].includes(l.wave)?l.wave:'sawtooth';const fs=Math.max(20,Math.min(18000,Number(l.freqStart)||440)),fe=Math.max(20,Math.min(18000,Number(l.freqEnd)||fs));osc.frequency.setValueAtTime(fs,t0);osc.frequency.exponentialRampToValueAtTime(fe,tEnd);if(l.detune)osc.detune.setValueAtTime(Number(l.detune),t0);osc.connect(flt);osc.start(t0);osc.stop(tEnd+0.03);}}return true;})(e,t,n,this.master,this.hear(t))&&(()=>{return true;})()&&(this.last.set(e,{time:n.currentTime,take:0}));if((window.__STUDIO_AUDIO__||[]).some(s=>s.id===e||(s.category==='weapon'&&s.subcategory==='fire'&&s.weaponId===e)||(e.includes('_')&&s.category==='weapon'&&s.subcategory==='reload'&&s.weaponId===e.split('_')[0])||({dash:'player_dash',shieldBreak:'player_shield_break',awake:'enemy_spawn',hit:'enemy_hit',sniperAim:'enemy_ability_charge',droneShot:'enemy_shoot_drone',stepGrass:'walk_grass',stepStone:'walk_stone',stepGlass:'walk_glass'}[e]===s.id)))return 1;`;
    html = html.replace(n9PlayAnchor, audioHook);
  }

  // 6d. Unified Single-Source-of-Truth Enemy Sync at S4 (BEFORE fx, t3/d3 debris, o8 wrecks, and hitboxes!):
  // Updates deletions, pos/rot/scale edits, AND newly added Studio shapes directly in S4 so alive models,
  // bone-attached hitboxes, AND death fall-apart debris ALL match enemies.json identically!
  const s4EndAnchor = ',C4=Object.fromEntries(Object.entries(b4).map(';
  if (html.includes(s4EndAnchor)) {
    const unifiedS4Patch = `,__studioS4=(function(){
  const _map={drone:'drone',trooper:'vector',rusher:'rusher',brute:'axiom',lurker:'secant',sniper:'tangent',torus:'torusBoss',giant:'axiom'};
  const _all=window.__STUDIO_ENEMIES__||{};
  const _R2D=180/Math.PI,_D2R=Math.PI/180;
  const _recompute=(e)=>{
    const [t,n,r]=e.shape==='cyl'?[2*Math.max(e.size[0],e.size[1]),e.size[2],2*Math.max(e.size[0],e.size[1])]:e.size;
    const bx=new da(new z(-t/2,-n/2,-r/2),new z(t/2,n/2,r/2));
    const a=e.rot.map(v=>v*_D2R);
    const o=new dr().compose(new z(...e.pos),new hn().setFromEuler(new xr(a[0],a[1],a[2])),new z(1,1,1));
    bx.applyMatrix4(o);
    return {...e,toLocal:o.invert(),bounds:{minX:bx.min.x,minY:bx.min.y,minZ:bx.min.z,maxX:bx.max.x,maxY:bx.max.y,maxZ:bx.max.z}};
  };
  for(const [k,arr] of Object.entries(S4)){
    const _se=_all[_map[k]||k];
    if(!_se||!Array.isArray(_se.parts)||!_se.parts.length)continue;
    const _sc=k==='giant'?1.55:1;
    const _byName=new Map();
    for(const sp of _se.parts){if(sp.visible!==false)_byName.set(sp.name,sp);}
    const _matched=new Set();
    const _kept=[];
    for(const p of arr){
      const sfx=p.side>0?' (R)':(p.side<0?' (L)':'');
      const sp=_byName.get(p.id+sfx)||_byName.get(p.id)||_byName.get(p.id+'_L');
      if(!sp)continue;
      _matched.add(sp.name);
      const np={...p};
      if(Array.isArray(sp.pos))np.pos=[(sp.pos[0]||0)*_sc,(sp.pos[1]||0)*_sc,(sp.pos[2]||0)*_sc];
      if(Array.isArray(sp.rot))np.rot=[(sp.rot[0]||0)*_R2D,(sp.rot[1]||0)*_R2D,(sp.rot[2]||0)*_R2D];
      const sc=sp.scale||[1,1,1];
      if(np.shape==='slab'){
        if(Math.abs(sc[0]-1)>0.005||Math.abs(sc[1]-1)>0.005||Math.abs(sc[2]-1)>0.005){
          np.size=[np.size[0]*sc[0],np.size[1]*sc[1],np.size[2]*sc[2]];
          if(Array.isArray(np.bottom))np.bottom=np.bottom.map(([x0,z0])=>[x0*sc[0],z0*sc[2]]);
          if(Array.isArray(np.top))np.top=np.top.map(([x0,z0])=>[x0*sc[0],z0*sc[2]]);
        }
      }else if(np.shape==='ball'){
        const d=Math.max(0.02,((sc[0]||0.2)+(sc[1]||0.2)+(sc[2]||0.2))/3)*_sc;
        np.size=[d,d,d];
      }else if(np.shape==='box'){
        np.size=[Math.max(0.01,sc[0]||0.1)*_sc,Math.max(0.01,sc[1]||0.1)*_sc,Math.max(0.01,sc[2]||0.1)*_sc];
      }else if(np.shape==='cyl'){
        const rt=(sp.radiusTop??(np.size[0]/_sc))*Math.max(0.01,sc[0]||1)*_sc;
        const rb=(sp.radiusBottom??(np.size[1]/_sc))*Math.max(0.01,sc[0]||1)*_sc;
        const hh=(sp.height??(np.size[2]/_sc))*Math.max(0.01,sc[1]||1)*_sc;
        np.size=[rt,rb,hh,np.size[3]||8];
      }
      _kept.push(_recompute(np));
    }
    // Add any newly created custom Studio shapes directly into S4 so they animate AND shatter on death!
    for(const sp of _se.parts){
      if(sp.visible===false||_matched.has(sp.name))continue;
      if(!/^(Box|Sphere|Cylinder|Cone|Rounded|Torus|Plate|Dart|Bar|Tube|Capsule|Octahedron)\\s+\\d+/i.test(sp.name||''))continue;
      const sc=sp.scale||[0.3,0.3,0.3];
      const isGlow=!!(sp.emissive&&sp.emissive!=='#000000');
      const shape=sp.type==='sphere'?'ball':(sp.type==='cylinder'||sp.type==='cone'||sp.type==='tube'?'cyl':'box');
      const size=shape==='ball'?[sc[0]*_sc,sc[0]*_sc,sc[0]*_sc]:shape==='cyl'?[(sp.radiusTop??sc[0]*0.5)*_sc,(sp.radiusBottom??sc[0]*0.5)*_sc,(sp.height??sc[1])*_sc,12]:[sc[0]*_sc,sc[1]*_sc,sc[2]*_sc];
      const entry=_recompute({
        id:sp.name,side:1,bone:sp.bone||'torso',shape,size,
        pos:[(sp.pos?.[0]||0)*_sc,(sp.pos?.[1]||0)*_sc,(sp.pos?.[2]||0)*_sc],
        rot:[(sp.rot?.[0]||0)*_R2D,(sp.rot?.[1]||0)*_R2D,(sp.rot?.[2]||0)*_R2D],
        color:isGlow?'glow':'shell'
      });
      _kept.push(entry);
    }
    if(_kept.length>0)S4[k]=_kept;
  }
  return true;
})()` + s4EndAnchor;
    html = html.replace(s4EndAnchor, unifiedS4Patch);
  }

  // 6e. Expose World instance (window.__STUDIO_WORLD__) + support Aggro ON/OFF toggle for Enemy Test Arena!
  const worldCtorAnchor = 'constructor(e,t=`mission`,n=Math.random,r=py){this.map=e,';
  if (html.includes(worldCtorAnchor)) {
    html = html.replace(worldCtorAnchor, 'constructor(e,t=`mission`,n=Math.random,r=py){window.__STUDIO_WORLD__=this,this.map=e,');
  }
  const enemyStepAnchor = 'let n=t.playerChest(),r=wy(n,this.eye(.7)),i=Math.hypot(r.x,r.z);';
  if (html.includes(enemyStepAnchor)) {
    const noAggroPatch = `${enemyStepAnchor}if(window.__STUDIO_NO_AGGRO__){this.sees=false;this.vel.x=0;this.vel.z=0;if(this.state==='arrive'){this.comeIn(e,t,r);if(this.time>=this.appear)this.enter('move');}else{this.state='move';this.settle(e);this.turnTo(Math.atan2(r.x,r.z),e);this.move(e);}return;}`;
    html = html.replace(enemyStepAnchor, noAggroPatch);
  }

  // 7a. Inject Map Selector into <main id="menu"> so "Enemy Test Arena" is selectable right from the game menu!
  const menuPlayAnchor = '<button id="play">Play</button>';
  if (html.includes(menuPlayAnchor)) {
    const qsBase = activeWeapon ? `&weapon=${encodeURIComponent(activeWeapon)}` : '';
    const mapPickerHtml = `<div id="studio-map-picker" style="display:flex;gap:8px;justify-content:center;margin:6px 0 14px;font:600 12px/1 system-ui,sans-serif;">
      <a href="/__editor/play?map=the_spire${qsBase}" style="padding:7px 14px;border-radius:6px;text-decoration:none;border:1px solid ${!isTestArena ? '#00e07a' : 'rgba(255,255,255,0.22)'};background:${!isTestArena ? 'rgba(0,224,122,0.18)' : 'rgba(18,26,24,0.65)'};color:${!isTestArena ? '#57f2af' : '#d0dcd8'};">The Spire</a>
      <a href="/__editor/play?map=test_arena${qsBase}" style="padding:7px 14px;border-radius:6px;text-decoration:none;border:1px solid ${isTestArena ? '#00e07a' : 'rgba(255,255,255,0.22)'};background:${isTestArena ? 'rgba(0,224,122,0.18)' : 'rgba(18,26,24,0.65)'};color:${isTestArena ? '#57f2af' : '#d0dcd8'};">Enemy Test Arena</a>
    </div>` + menuPlayAnchor;
    html = html.replace(menuPlayAnchor, mapPickerHtml);
  }

  // 7b. Add "Back to Simulant Studio" button + Crosshair overrides + Enemy Test Arena Spawner HUD
  const arenaHudHtml = isTestArena ? `<div id="studio-arena-hud" style="position:fixed;bottom:12px;left:12px;z-index:99998;background:rgba(255,255,255,0.92);color:#18222f;border:1px solid #c8d1dc;border-radius:8px;padding:8px 10px;font:600 11.5px/1.3 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,0.18);display:flex;flex-direction:column;gap:6px;max-width:460px;">
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
      <span style="font-weight:800;color:#0f172a;letter-spacing:.04em;">TEST ARENA</span>
      <button id="sa-aggro" style="cursor:pointer;padding:3px 9px;border-radius:5px;border:1px solid #16a34a;background:#dcfce7;color:#166534;font-weight:700;">Aggro: OFF (H)</button>
      <button id="sa-all" style="cursor:pointer;padding:3px 9px;border-radius:5px;border:1px solid #2563eb;background:#eff6ff;color:#1d4ed8;font-weight:700;">Spawn All 7 (J)</button>
      <button id="sa-clear" style="cursor:pointer;padding:3px 9px;border-radius:5px;border:1px solid #dc2626;background:#fef2f2;color:#b91c1c;font-weight:700;">Clear (K)</button>
    </div>
    <div style="display:flex;gap:4px;flex-wrap:wrap;">
      <button class="sa-sp" data-kind="drone" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">1 Drone</button>
      <button class="sa-sp" data-kind="trooper" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">2 Soldier</button>
      <button class="sa-sp" data-kind="rusher" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">3 Spider</button>
      <button class="sa-sp" data-kind="brute" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">4 Knight</button>
      <button class="sa-sp" data-kind="lurker" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">5 Lurker</button>
      <button class="sa-sp" data-kind="sniper" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">6 Stalker</button>
      <button class="sa-sp" data-kind="torus" style="cursor:pointer;padding:3px 7px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;color:#1e293b;">7 Sentry</button>
    </div>
    <div style="font-size:10.5px;color:#64748b;font-weight:500;">Hotkeys: <b>H</b> Aggro • <b>J</b> Spawn All • <b>K</b> Clear • <b>Alt+1..7</b> Spawn Enemy</div>
  </div>
  <script>(function(){
    const KINDS=['drone','trooper','rusher','brute','lurker','sniper','torus'];
    const spawnOne=(kind,dist=10,lateral=0)=>{
      const w=window.__STUDIO_WORLD__;
      if(!w||typeof w.place!=='function')return;
      const p=w.player.pos,yaw=w.player.yaw||0;
      const fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
      const x=Math.max(468,Math.min(532,p.x+fx*dist+rx*lateral));
      const z=Math.max(468,Math.min(532,p.z+fz*dist+rz*lateral));
      const y=kind==='drone'?43.2:40;
      w.place(kind,{x,y,z});
    };
    const spawnAll=()=>{
      KINDS.forEach((k,i)=>spawnOne(k,12,(i-3)*3.6));
    };
    const clearAll=()=>{
      const w=window.__STUDIO_WORLD__;
      if(!w||!Array.isArray(w.enemies))return;
      w.enemies.length=0;
      if(w.wrecks&&typeof w.wrecks.clear==='function')w.wrecks.clear();
    };
    const aggroBtn=document.getElementById('sa-aggro');
    const syncAggro=()=>{
      const off=!!window.__STUDIO_NO_AGGRO__;
      if(!aggroBtn)return;
      aggroBtn.textContent=off?'Aggro: OFF (H)':'Aggro: ON (H)';
      aggroBtn.style.background=off?'#dcfce7':'#fee2e2';
      aggroBtn.style.borderColor=off?'#16a34a':'#dc2626';
      aggroBtn.style.color=off?'#166534':'#991b1b';
    };
    const toggleAggro=()=>{window.__STUDIO_NO_AGGRO__=!window.__STUDIO_NO_AGGRO__;syncAggro();};
    const hud=document.getElementById('studio-arena-hud');
    if(hud){hud.style.display='none';hud.addEventListener('mousedown',e=>e.stopPropagation());hud.addEventListener('click',e=>e.stopPropagation());setInterval(()=>{const gh=document.getElementById('hud');hud.style.display=(gh&&!gh.hidden)?'flex':'none';},250);}
    aggroBtn?.addEventListener('click',toggleAggro);
    document.getElementById('sa-all')?.addEventListener('click',spawnAll);
    document.getElementById('sa-clear')?.addEventListener('click',clearAll);
    document.querySelectorAll('.sa-sp').forEach(b=>b.addEventListener('click',()=>spawnOne(b.dataset.kind,10,0)));
    window.addEventListener('keydown',e=>{
      if(e.repeat)return;
      if(e.code==='KeyH')toggleAggro();
      else if(e.code==='KeyJ')spawnAll();
      else if(e.code==='KeyK')clearAll();
      else if(e.altKey&&/^Digit[1-7]$/.test(e.code)){e.preventDefault();spawnOne(KINDS[Number(e.code[5])-1],10,0);}
      else if(/^Numpad[1-7]$/.test(e.code)){spawnOne(KINDS[Number(e.code[6])-1],10,0);}
    });
    syncAggro();
  })();</script>` : '';

  const backBtn = `${arenaHudHtml}<a href="/src/editor/editor.html" style="position:fixed;top:12px;right:12px;z-index:99999;background:rgba(255,255,255,0.92);color:#18222f;border:1px solid #c8d1dc;padding:6px 12px;border-radius:6px;font:600 12px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 12px rgba(0,0,0,0.18);">← Back to Simulant Studio</a><script>(function(){const h=window.__STUDIO_PLAYER__?.hud;const ch=document.getElementById('crosshair');if(h&&ch){if(h.crosshairVisible===false)ch.style.display='none';if(h.crosshairColor)ch.style.color=h.crosshairColor;if(h.crosshairScale&&h.crosshairScale!==1)ch.style.transform='translate(-50%,-50%) scale('+h.crosshairScale+')';}})();</script>`;
  html = html.replace('</body>', `${backBtn}</body>`);

  return html;
}

function simulantEditorPlugin() {
  return {
    name: 'simulant-studio-middleware',
    configureServer(server) {
      server.middlewares.use('/__editor/play', (req, res, next) => {
        if (req.method !== 'GET') return next();
        try {
          const html = buildGamePlaytestHtml(req.url || '/__editor/play');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain');
          res.end(`Playtest launch failed: ${err.message}`);
        }
      });

      server.middlewares.use('/__editor/save', (req, res, next) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(body);
            const writes = [];
            if (payload.files && typeof payload.files === 'object') {
              for (const [file, data] of Object.entries(payload.files)) {
                if (!ALLOWED_FILES.has(file)) {
                  throw new Error(`Disallowed target file: ${file}`);
                }
                writes.push([file, data]);
              }
            } else if (payload.file && ALLOWED_FILES.has(payload.file)) {
              writes.push([payload.file, payload.data]);
            } else {
              throw new Error('Invalid save payload');
            }

            fs.mkdirSync(DATA_DIR, { recursive: true });
            for (const [file, data] of writes) {
              const target = path.join(DATA_DIR, file);
              fs.writeFileSync(target, JSON.stringify(data, null, 2) + '\n', 'utf8');
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, saved: writes.map(([f]) => f) }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [simulantEditorPlugin()],
  server: {
    port: 5173,
    strictPort: false,
    watch: {
      ignored: ['**/src/data/*.json'],
    },
  },
  build: {
    rollupOptions: {
      input: {
        editor: path.resolve(__dirname, 'src/editor/editor.html'),
      },
    },
  },
});
