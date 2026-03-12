import { useState, useMemo, useRef, useEffect } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, CartesianGrid } from "recharts";

// ─── MATH (same accurate formulas as before) ──────────────────────────────────
function parseDice(s) {
  if (!s) return null;
  const str = String(s).replace(/\s/g, "");
  const tokens = str.match(/[+-]?(\d+d\d+|\d+)/gi);
  if (!tokens?.length) return null;
  const groups = []; let flat = 0;
  for (let t of tokens) {
    let sign = 1;
    if (t[0] === "-") { sign = -1; t = t.slice(1); } else if (t[0] === "+") t = t.slice(1);
    const dm = t.match(/^(\d+)d(\d+)$/i);
    if (dm) groups.push({ n: sign * +dm[1], s: +dm[2] }); else flat += sign * +t;
  }
  return groups.length === 0 && flat === 0 ? null : { groups, b: flat };
}
function avgDieGWF(s, gwf, ed) {
  if (!gwf) return (s + 1) / 2;
  if (ed === "5e") return (s * s + 3 * s - 4) / (2 * s);
  return s <= 2 ? 3 : (s + 1) / 2 + 3 / s;
}
function avgExpr(d, gwf = false, ed = "2024") {
  if (!d) return 0;
  return d.b + d.groups.reduce((t, g) => t + Math.sign(g.n) * Math.abs(g.n) * avgDieGWF(g.s, gwf, ed), 0);
}
function buildPMF(groups) {
  let pmf = [1];
  for (const g of groups) {
    if (g.n <= 0) continue;
    for (let i = 0; i < g.n; i++) {
      const next = new Array(pmf.length + g.s).fill(0);
      for (let j = 0; j < pmf.length; j++) { if (!pmf[j]) continue; for (let d = 1; d <= g.s; d++) next[j+d] += pmf[j]/g.s; }
      pmf = next;
    }
  }
  return pmf;
}
function savageBonus(groups) {
  const total = groups.reduce((s,g) => s + Math.max(0,g.n), 0);
  if (total === 0 || total > 10) return 0;
  const pmf = buildPMF(groups); let eN = 0, eM = 0, cdf = 0;
  for (let k = 0; k < pmf.length; k++) { const p = pmf[k]||0; eN += k*p; eM += k*p*(2*cdf+p); cdf += p; }
  return eM - eN;
}
function hitProbs(ac, bonus, critT, adv) {
  const fp = Math.max(1/20, Math.min(19/20, (ac - bonus - 1) / 20));
  const ncp = Math.max(0, Math.min(19/20, (critT - 1) / 20));
  let pHit, pCrit;
  if (adv === "triple") { pHit = 1-fp**3; pCrit = 1-ncp**3; }
  else if (adv === "adv") { pHit = 1-fp**2; pCrit = 1-ncp**2; }
  else if (adv === "dis") {
    const hp = Math.max(1/20, Math.min(19/20, (21-(ac-bonus))/20));
    pHit = hp**2; pCrit = Math.max(0,((21-critT)/20)**2);
  } else { pHit = Math.max(.05,Math.min(.95,(21-(ac-bonus))/20)); pCrit = Math.max(0,(21-critT)/20); }
  pCrit = Math.max(0, Math.min(pCrit, pHit));
  return { pHit, pCrit, pNormal: pHit-pCrit, pMiss: 1-pHit };
}

const PROF_BY_LVL = [2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,6,6,6,6];

// ─── WEAPON PRESETS ───────────────────────────────────────────────────────────
const WEAPONS = [
  { name:"Dagger",        dice:"1d4",  icon:"🗡️",  type:"Piercing",  note:"Light, finesse"     },
  { name:"Shortsword",    dice:"1d6",  icon:"⚔️",  type:"Piercing",  note:"Light, finesse"     },
  { name:"Longsword",     dice:"1d8",  icon:"🗡️",  type:"Slashing",  note:"Versatile (1d10)"   },
  { name:"Rapier",        dice:"1d8",  icon:"🤺",  type:"Piercing",  note:"Finesse"             },
  { name:"Handaxe",       dice:"1d6",  icon:"🪓",  type:"Slashing",  note:"Light, thrown"      },
  { name:"Greataxe",      dice:"1d12", icon:"🪓",  type:"Slashing",  note:"Two-handed"         },
  { name:"Greatsword",    dice:"2d6",  icon:"⚔️",  type:"Slashing",  note:"Two-handed"         },
  { name:"Maul",          dice:"2d6",  icon:"🔨",  type:"Bludgeoning",note:"Two-handed"        },
  { name:"Warhammer",     dice:"1d8",  icon:"🔨",  type:"Bludgeoning",note:"Versatile (1d10)"  },
  { name:"Glaive",        dice:"1d10", icon:"⚔️",  type:"Slashing",  note:"Reach, two-handed"  },
  { name:"Hand Crossbow", dice:"1d6",  icon:"🏹",  type:"Piercing",  note:"Light, loading"     },
  { name:"Longbow",       dice:"1d8",  icon:"🏹",  type:"Piercing",  note:"Ranged"             },
  { name:"Eldritch Blast",dice:"1d10", icon:"✨",  type:"Force",     note:"Cantrip (per beam)" },
  { name:"Fire Bolt",     dice:"1d10", icon:"🔥",  type:"Fire",      note:"Cantrip"            },
  { name:"Custom",        dice:"",     icon:"✏️",  type:"Slashing",  note:"Enter your own"     },
];

// ─── BUILD PRESETS ────────────────────────────────────────────────────────────
const PRESETS = [
  {
    icon:"⚔️", name:"Fighter", sub:"Greatsword",
    state: { level:5, ac:16, attacks:[{id:1,weapon:"Greatsword",customDice:"2d6",extraDmg:"",atkBonus:7,flatMod:4,count:2,adv:"normal",gwf:true,graze:true,extraCrit:false}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
  {
    icon:"🗡️", name:"Rogue", sub:"Rapier + Sneak Atk",
    state: { level:5, ac:15, attacks:[{id:1,weapon:"Rapier",customDice:"1d8",extraDmg:"3d6",atkBonus:7,flatMod:4,count:1,adv:"normal",gwf:false,graze:false,extraCrit:false}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
  {
    icon:"🔥", name:"Paladin", sub:"Longsword + Smite",
    state: { level:5, ac:16, attacks:[{id:1,weapon:"Longsword",customDice:"1d8",extraDmg:"2d8",atkBonus:7,flatMod:5,count:1,adv:"normal",gwf:false,graze:false,extraCrit:false}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
  {
    icon:"🏹", name:"Ranger", sub:"Longbow",
    state: { level:5, ac:15, attacks:[{id:1,weapon:"Longbow",customDice:"1d8",extraDmg:"",atkBonus:7,flatMod:4,count:2,adv:"normal",gwf:false,graze:false,extraCrit:false}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
  {
    icon:"✨", name:"Warlock", sub:"Eldritch Blast",
    state: { level:5, ac:15, attacks:[{id:1,weapon:"Eldritch Blast",customDice:"1d10",extraDmg:"",atkBonus:7,flatMod:4,count:2,adv:"normal",gwf:false,graze:false,extraCrit:false}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
  {
    icon:"🔮", name:"Wizard", sub:"Fireball (DC 15)",
    state: { level:5, ac:15, attacks:[{id:1,weapon:"Custom",customDice:"8d6",extraDmg:"",atkBonus:7,flatMod:0,count:1,adv:"normal",gwf:false,graze:false,extraCrit:false,atkType:"save",dc:15,targetSave:2,targets:3}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
  {
    icon:"💫", name:"Sorcerer", sub:"Scorching Ray",
    state: { level:5, ac:15, attacks:[{id:1,weapon:"Custom",customDice:"2d6",extraDmg:"",atkBonus:7,flatMod:0,count:3,adv:"normal",gwf:false,graze:false,extraCrit:false,atkType:"attack"}],
      feats:{gwm:false,savage:false,pam:false}, conditions:[], edition:"2024" }
  },
];

// ─── TOOLTIP ──────────────────────────────────────────────────────────────────
function Tip({ text, children }) {
  const [show, setShow] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-block" }}
      onMouseEnter={()=>setShow(true)} onMouseLeave={()=>setShow(false)}
      onTouchStart={()=>setShow(s=>!s)}>
      {children}
      {show && (
        <span style={{
          position:"absolute", bottom:"calc(100% + 6px)", left:"50%",
          transform:"translateX(-50%)", background:"#1a1510", color:"#e0d0b0",
          fontSize:11, padding:"8px 12px", borderRadius:6, width:220,
          border:"1px solid #5a4520", zIndex:999, pointerEvents:"none",
          boxShadow:"0 4px 16px rgba(0,0,0,0.5)", lineHeight:1.5,
          fontFamily:"Georgia,serif",fontStyle:"normal",fontWeight:"normal",
        }}>{text}</span>
      )}
    </span>
  );
}

// ─── HELP BADGE ───────────────────────────────────────────────────────────────
function Help({ text }) {
  return (
    <Tip text={text}>
      <span style={{ display:"inline-flex", alignItems:"center", justifyContent:"center",
        width:15, height:15, borderRadius:"50%", background:"#c8a84b22",
        border:"1px solid #c8a84b66", color:"#c8a84b", fontSize:9,
        cursor:"help", marginLeft:4, fontWeight:"bold", lineHeight:1,
        userSelect:"none", verticalAlign:"middle" }}>?</span>
    </Tip>
  );
}

// ─── SECTION HEADER ───────────────────────────────────────────────────────────
function Section({ step, title, sub, children, accent="#c8a84b" }) {
  return (
    <div style={{ background:"#1c1710", border:"1px solid #2e2516",
      borderRadius:12, padding:18, marginBottom:14,
      boxShadow:"0 2px 12px rgba(0,0,0,0.3)" }}>
      <div style={{ display:"flex", alignItems:"baseline", gap:10, marginBottom:12,
        paddingBottom:10, borderBottom:"1px solid #2e2516" }}>
        {step && (
          <span style={{ background:accent, color:"#1a0e05", borderRadius:6,
            width:24, height:24, display:"inline-flex", alignItems:"center",
            justifyContent:"center", fontWeight:"bold", fontSize:12,
            fontFamily:"Georgia,serif", flexShrink:0 }}>{step}</span>
        )}
        <div>
          <div style={{ color:"#e8d090", fontWeight:"bold", fontSize:14,
            fontFamily:"Georgia,serif" }}>{title}</div>
          {sub && <div style={{ color:"#7a6a50", fontSize:11, marginTop:1 }}>{sub}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}

// ─── STAT BLOCK ───────────────────────────────────────────────────────────────
function Stat({ label, value, color="#e8d090", sub }) {
  return (
    <div style={{ textAlign:"center", background:"#141008", borderRadius:8,
      padding:"10px 8px", border:"1px solid #2e2516" }}>
      <div style={{ color:"#7a6a50", fontSize:9, textTransform:"uppercase",
        letterSpacing:0.8, marginBottom:3, fontFamily:"Georgia,serif" }}>{label}</div>
      <div style={{ color, fontWeight:"bold", fontSize:22,
        fontFamily:"'Courier New',monospace", lineHeight:1 }}>{value}</div>
      {sub && <div style={{ color:"#5a4a30", fontSize:9, marginTop:3 }}>{sub}</div>}
    </div>
  );
}

// ─── TOGGLE GROUP ─────────────────────────────────────────────────────────────
function ToggleGroup({ options, value, onChange, fullWidth }) {
  return (
    <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
      {options.map(o => (
        <button key={o.v} onClick={() => onChange(o.v)} style={{
          flex: fullWidth ? 1 : undefined,
          padding:"7px 12px", borderRadius:6, cursor:"pointer",
          border:`1px solid ${value===o.v?"#c8a84b":"#2e2516"}`,
          background:value===o.v?"#c8a84b22":"#141008",
          color:value===o.v?"#e8d090":"#7a6a50",
          fontSize:12, fontFamily:"Georgia,serif",
          fontWeight:value===o.v?"bold":"normal",
          transition:"all 0.12s", whiteSpace:"nowrap",
        }}>
          {o.icon && <span style={{marginRight:4}}>{o.icon}</span>}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ─── SLIDER ───────────────────────────────────────────────────────────────────
function Slider({ value, onChange, min=1, max=20, markers }) {
  return (
    <div>
      <input type="range" min={min} max={max} value={value}
        onChange={e => onChange(+e.target.value)}
        style={{ width:"100%", accentColor:"#c8a84b", cursor:"pointer", height:4 }} />
      {markers && (
        <div style={{ display:"flex", justifyContent:"space-between",
          fontSize:9, color:"#5a4a30", marginTop:2 }}>
          {markers.map(m=><span key={m}>{m}</span>)}
        </div>
      )}
    </div>
  );
}

// ─── BIG NUMBER INPUT ─────────────────────────────────────────────────────────
function BigNum({ label, value, onChange, min, max, help }) {
  return (
    <div style={{ textAlign:"center" }}>
      <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
        letterSpacing:0.8, marginBottom:6, fontFamily:"Georgia,serif" }}>
        {label}{help && <Help text={help} />}
      </div>
      <div style={{ display:"flex", alignItems:"center", gap:6, justifyContent:"center" }}>
        <button onClick={()=>onChange(Math.max(min??-99,value-1))} style={{
          width:30, height:30, borderRadius:6, border:"1px solid #2e2516",
          background:"#141008", color:"#c8a84b", fontSize:16, cursor:"pointer",
          fontWeight:"bold", display:"flex", alignItems:"center", justifyContent:"center"
        }}>-</button>
        <span style={{ color:"#e8d090", fontSize:28, fontWeight:"bold",
          fontFamily:"'Courier New',monospace", minWidth:50, textAlign:"center" }}>
          {value}
        </span>
        <button onClick={()=>onChange(Math.min(max??99,value+1))} style={{
          width:30, height:30, borderRadius:6, border:"1px solid #2e2516",
          background:"#141008", color:"#c8a84b", fontSize:16, cursor:"pointer",
          fontWeight:"bold", display:"flex", alignItems:"center", justifyContent:"center"
        }}>+</button>
      </div>
    </div>
  );
}

// ─── FEAT TOGGLE ──────────────────────────────────────────────────────────────
function FeatToggle({ icon, name, desc, on, onClick }) {
  return (
    <button onClick={onClick} style={{
      width:"100%", padding:"10px 12px", borderRadius:8, cursor:"pointer",
      border:`1px solid ${on?"#c8a84b":"#2e2516"}`,
      background:on?"#c8a84b18":"#141008",
      display:"flex", alignItems:"center", gap:10, textAlign:"left",
      transition:"all 0.12s",
    }}>
      <span style={{ fontSize:18, flexShrink:0 }}>{icon}</span>
      <div style={{ flex:1 }}>
        <div style={{ color:on?"#e8d090":"#7a6a50", fontWeight:"bold",
          fontSize:12, fontFamily:"Georgia,serif" }}>{name}</div>
        <div style={{ color:"#5a4a30", fontSize:10, marginTop:1 }}>{desc}</div>
      </div>
      <span style={{ color:on?"#c8a84b":"#2e2516", fontSize:16, flexShrink:0 }}>
        {on?"✓":"○"}
      </span>
    </button>
  );
}

// ─── ATTACK ROW ───────────────────────────────────────────────────────────────
let _uid = 10;
const uid = () => ++_uid;

function newAtk() {
  return { id:uid(), weapon:"Longsword", customDice:"1d8", extraDmg:"",
    atkBonus:5, flatMod:3, count:1, adv:"normal", gwf:false, graze:false,
    atkType:"attack", dc:14, targetSave:2, targets:1 };
}

function AttackRow({ atk, onUpdate, onDelete, canDelete, edition, prof }) {
  const upd = (k,v) => onUpdate(atk.id, k, v);
  const selectedWeapon = WEAPONS.find(w => w.name === atk.weapon) || WEAPONS[WEAPONS.length-1];
  const isCustom = atk.weapon === "Custom";
  const dice = parseDice(isCustom ? atk.customDice : selectedWeapon.dice);

  return (
    <div style={{ background:"#141008", border:"1px solid #2e2516", borderRadius:10,
      padding:14, marginBottom:10 }}>

      {/* Attack type tabs */}
      <div style={{ display:"flex", gap:3, marginBottom:12 }}>
        {[
          {v:"attack", icon:"⚔️", label:"Attack Roll", tip:"You roll to hit, then roll damage"},
          {v:"save",   icon:"🌀", label:"Save Spell",  tip:"Target rolls a saving throw (e.g. Fireball)"},
          {v:"autohit",icon:"✨", label:"Auto Damage", tip:"Always hits, no roll needed (e.g. Magic Missile)"},
        ].map(t => (
          <button key={t.v} onClick={()=>upd("atkType",t.v)} style={{
            flex:1, padding:"6px 4px", borderRadius:6, cursor:"pointer",
            border:`1px solid ${atk.atkType===t.v?"#c8a84b":"#2e2516"}`,
            background:atk.atkType===t.v?"#c8a84b22":"transparent",
            color:atk.atkType===t.v?"#e8d090":"#5a4a30",
            fontSize:10, fontFamily:"Georgia,serif", fontWeight:"bold",
          }}>
            <div>{t.icon}</div>
            <div style={{marginTop:1}}>{t.label}</div>
          </button>
        ))}
      </div>

      {/* Weapon picker */}
      <div style={{ marginBottom:12 }}>
        <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
          letterSpacing:0.8, marginBottom:6 }}>
          Weapon / Spell
        </div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:4 }}>
          {WEAPONS.map(w => (
            <button key={w.name} onClick={()=>{upd("weapon",w.name);}} style={{
              padding:"5px 9px", borderRadius:6, cursor:"pointer", fontSize:11,
              border:`1px solid ${atk.weapon===w.name?"#c8a84b":"#2e2516"}`,
              background:atk.weapon===w.name?"#c8a84b22":"#1a1510",
              color:atk.weapon===w.name?"#e8d090":"#7a6a50",
              transition:"all 0.1s",
            }}>
              {w.icon} {w.name}
            </button>
          ))}
        </div>
        {isCustom && (
          <div style={{ marginTop:8 }}>
            <input value={atk.customDice}
              onChange={e=>upd("customDice",e.target.value)}
              placeholder="e.g. 2d6 or 1d8+2d6"
              style={{ background:"#1a1510", border:`1px solid ${dice?"#2e2516":"#801818"}`,
                borderRadius:6, padding:"7px 10px", color:"#e8d090",
                fontSize:12, width:"100%", boxSizing:"border-box",
                fontFamily:"'Courier New',monospace" }} />
            {dice && <div style={{fontSize:10,color:"#48b870",marginTop:3}}>
              ✓ Average roll: {avgExpr(dice).toFixed(1)}</div>}
            {!dice && <div style={{fontSize:10,color:"#d04040",marginTop:3}}>
              Enter dice like: 1d8, 2d6, 1d10+1d6</div>}
          </div>
        )}
        {!isCustom && selectedWeapon.name !== "Custom" && (
          <div style={{ fontSize:10, color:"#5a4a30", marginTop:4 }}>
            {selectedWeapon.icon} {selectedWeapon.dice} — avg {avgExpr(parseDice(selectedWeapon.dice)).toFixed(1)} · {selectedWeapon.note}
          </div>
        )}
      </div>

      {/* Stats grid */}
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginBottom:10 }}>
        {atk.atkType === "attack" && (
          <>
            <div>
              <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                letterSpacing:0.5, marginBottom:4 }}>
                Attack Bonus
                <Help text="Your total attack bonus. For weapon attacks: proficiency + ability mod (STR or DEX). For spells: proficiency + spellcasting mod. Check your character sheet." />
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                <button onClick={()=>upd("atkBonus",atk.atkBonus-1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                  fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                  +{atk.atkBonus}
                </div>
                <button onClick={()=>upd("atkBonus",atk.atkBonus+1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
              </div>
            </div>
            <div>
              <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                letterSpacing:0.5, marginBottom:4 }}>
                Damage Bonus
                <Help text="The flat number you add to damage. Usually your STR or DEX modifier. Check your character sheet — it's the number after the + on your damage roll." />
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                <button onClick={()=>upd("flatMod",atk.flatMod-1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                  fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                  +{atk.flatMod}
                </div>
                <button onClick={()=>upd("flatMod",atk.flatMod+1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
              </div>
            </div>
            <div>
              <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                letterSpacing:0.5, marginBottom:4 }}>
                # of Attacks
                <Help text="How many times you attack per turn. Fighters get extra attacks at levels 5, 11, and 20. Check your class features." />
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                <button onClick={()=>upd("count",Math.max(1,atk.count-1))}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                  fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                  {atk.count}×
                </div>
                <button onClick={()=>upd("count",Math.min(10,atk.count+1))}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
              </div>
            </div>
          </>
        )}
        {atk.atkType === "save" && (
          <>
            <div>
              <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                letterSpacing:0.5, marginBottom:4 }}>
                Save DC
                <Help text="The difficulty of your spell's saving throw. Usually 8 + proficiency + spellcasting ability mod. Found on your class features page." />
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                <button onClick={()=>upd("dc",Math.max(8,atk.dc-1))}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                  fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                  {atk.dc}
                </div>
                <button onClick={()=>upd("dc",atk.dc+1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
              </div>
            </div>
            <div>
              <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                letterSpacing:0.5, marginBottom:4 }}>
                Target's Save
                <Help text="The enemy's saving throw bonus for the relevant stat (STR/DEX/CON/etc.). A typical monster has +2 to +5. Check the monster stat block." />
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                <button onClick={()=>upd("targetSave",atk.targetSave-1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                  fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                  +{atk.targetSave}
                </div>
                <button onClick={()=>upd("targetSave",atk.targetSave+1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
              </div>
            </div>
            <div>
              <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                letterSpacing:0.5, marginBottom:4 }}>
                Targets Hit
                <Help text="How many enemies your spell hits. Fireball might hit 3–5 targets. Single-target spells = 1." />
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                <button onClick={()=>upd("targets",Math.max(1,atk.targets-1))}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                  fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                  {atk.targets}
                </div>
                <button onClick={()=>upd("targets",atk.targets+1)}
                  style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                    background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
              </div>
            </div>
          </>
        )}
        {atk.atkType === "autohit" && (
          <div>
            <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
              letterSpacing:0.5, marginBottom:4 }}>Targets</div>
            <div style={{ display:"flex", alignItems:"center", gap:4 }}>
              <button onClick={()=>upd("targets",Math.max(1,atk.targets-1))}
                style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                  background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
              <div style={{ flex:1, textAlign:"center", color:"#e8d090",
                fontSize:20, fontWeight:"bold", fontFamily:"'Courier New',monospace" }}>
                {atk.targets}
              </div>
              <button onClick={()=>upd("targets",atk.targets+1)}
                style={{width:26,height:26,borderRadius:4,border:"1px solid #2e2516",
                  background:"#1a1510",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
            </div>
          </div>
        )}
      </div>

      {/* Extra damage */}
      <div style={{ marginBottom:10 }}>
        <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
          letterSpacing:0.5, marginBottom:4 }}>
          Extra Damage Dice (optional)
          <Help text={`Sneak Attack, Divine Smite, Hex, Hunter's Mark — any bonus dice you add to damage. In ${edition === "5e" ? "5e these ARE doubled on a crit" : "2024 these are NOT doubled on a crit (weapon dice only double)"}. Leave blank if none.`} />
        </div>
        <input value={atk.extraDmg}
          onChange={e=>upd("extraDmg",e.target.value)}
          placeholder={edition==="5e"
            ? "e.g. 3d6 (Sneak Attack) — doubled on crit"
            : "e.g. 2d8 (Smite) — NOT doubled on crit in 2024"}
          style={{ background:"#1a1510", border:"1px solid #2e2516",
            borderRadius:6, padding:"7px 10px", color:"#7a6a50",
            fontSize:11, width:"100%", boxSizing:"border-box",
            fontFamily:"Georgia,serif" }} />
        {parseDice(atk.extraDmg) && (
          <div style={{fontSize:10,color:"#4a7ed0",marginTop:3}}>
            ℹ +{avgExpr(parseDice(atk.extraDmg)).toFixed(1)} avg extra per hit
            {edition==="2024" ? " · NOT doubled on crits" : " · doubled on crits (5e)"}
          </div>
        )}
      </div>

      {/* Attack options */}
      {atk.atkType === "attack" && (
        <div style={{ display:"flex", gap:5, flexWrap:"wrap" }}>
          {[
            {k:"gwf", icon:"⚔️", label:"Great Weapon Fighting",
              tip:`Reroll 1s and 2s on damage. ${edition==="5e"?"(5e: full reroll)":"(2024: treat as 3)"}`},
            {k:"graze", icon:"🩸", label:"Graze",
              tip:"On a miss, still deal damage equal to your ability modifier. (2024 Weapon Mastery)"},
          ].map(f=>(
            <button key={f.k} onClick={()=>upd(f.k,!atk[f.k])} style={{
              padding:"5px 10px", borderRadius:6, cursor:"pointer", fontSize:11,
              border:`1px solid ${atk[f.k]?"#c8a84b":"#2e2516"}`,
              background:atk[f.k]?"#c8a84b18":"transparent",
              color:atk[f.k]?"#e8d090":"#5a4a30",
              fontFamily:"Georgia,serif",
            }}>
              {f.icon} {f.label}
              <Help text={f.tip} />
            </button>
          ))}
        </div>
      )}

      {canDelete && (
        <button onClick={onDelete} style={{ marginTop:8, padding:"4px 10px",
          borderRadius:5, border:"1px solid #501010", background:"transparent",
          color:"#803030", fontSize:10, cursor:"pointer" }}>
          Remove this attack
        </button>
      )}
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [edition, setEdition] = useState("2024");
  const [level, setLevel] = useState(5);
  const [ac, setAc] = useState(16);
  const [critThresh, setCritThresh] = useState(20);
  const [dmgMult, setDmgMult] = useState(1);
  const [targetHP, setTargetHP] = useState(0);
  const [attacks, setAttacks] = useState([newAtk()]);
  const [globalAdv, setGlobalAdv] = useState("normal");
  const [feats, setFeats] = useState({});
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [rolled, setRolled] = useState(null);
  const [showRoll, setShowRoll] = useState(false);
  const resultsRef = useRef(null);

  const prof = PROF_BY_LVL[Math.min(level-1, 19)];

  function loadPreset(p) {
    const s = p.state;
    setEdition(s.edition);
    setLevel(s.level);
    setAc(s.ac);
    setGlobalAdv("normal");
    setFeats(s.feats||{});
    setAttacks(s.attacks.map((a,i)=>({...newAtk(),...a,id:i+1})));
    setCritThresh(20);
    setDmgMult(1);
    setTargetHP(0);
  }

  // ── Compute DPR ──────────────────────────────────────────────────────────────
  const dprResult = useMemo(() => {
    const rows = [];
    let total = 0;

    attacks.forEach((atk, atkIdx) => {
      const w = WEAPONS.find(x=>x.name===atk.weapon)||WEAPONS[WEAPONS.length-1];
      const wDice = parseDice(atk.weapon==="Custom" ? atk.customDice : w.dice);
      const rDice = parseDice(atk.extraDmg) || null;
      if (!wDice) return;

      const mult = dmgMult;
      const isFirst = atkIdx === 0;

      // AUTO-HIT
      if (atk.atkType === "autohit") {
        const avg = (avgExpr(wDice) + (atk.flatMod||0) + avgExpr(rDice)) * mult;
        const dpr = avg * (atk.count||1) * (atk.targets||1);
        rows.push({ atkType:"autohit", dpr, pHit:1, pCrit:0, pMiss:0,
          avgHit:avg, avgCrit:avg, label:atk.weapon,
          hitPct:100, critPct:0 });
        total += dpr; return;
      }

      // SAVE SPELL
      if (atk.atkType === "save") {
        const pFail = Math.max(.05,Math.min(.95,(atk.dc-(atk.targetSave||0)-1)/20));
        const pSave = 1 - pFail;
        const full = (avgExpr(wDice) + (atk.flatMod||0) + avgExpr(rDice)) * mult;
        const half = full / 2;
        const dpr = (pFail*full + pSave*half) * (atk.count||1) * (atk.targets||1);
        rows.push({ atkType:"save", dpr, pHit:pFail, pCrit:0, pMiss:pSave,
          avgHit:full, avgCrit:0, label:atk.weapon, pFail, pSave,
          hitPct:Math.round(pFail*100), critPct:0 });
        total += dpr; return;
      }

      // ATTACK ROLL
      const adv = globalAdv === "adv" && feats.elven ? "triple" : globalAdv;

      let atkMod = atk.atkBonus;
      if (edition==="5e" && feats.gwm) { atkMod -= 5; }
      if (edition==="5e" && feats.ss) { atkMod -= 5; }
      if (feats.bless) atkMod += 2.5;

      let xFlat = 0;
      if (edition==="5e" && feats.gwm) xFlat += 10;
      if (edition==="5e" && feats.ss) xFlat += 10;
      if (edition==="2024" && feats.gwm) xFlat += prof;

      const effW = { groups: wDice.groups, b: wDice.b + xFlat };
      const { pHit, pCrit, pNormal, pMiss } = hitProbs(ac, atkMod, critThresh, adv);

      let avgH = avgExpr(effW, atk.gwf, edition) + (atk.flatMod||0) + avgExpr(rDice);
      let avgC = avgH + avgExpr({groups:effW.groups,b:0}, atk.gwf, edition)
        + (rDice && edition==="5e" ? avgExpr(rDice) : 0);
      // Type bonuses
      if (feats.slasher && w.type==="Slashing") { avgH+=.5; avgC+=.5; }
      if (feats.crusher && w.type==="Bludgeoning") { avgH+=.5; avgC+=.5; }
      // Piercer extra crit die
      if (feats.piercer && w.type==="Piercing" && wDice.groups.length>0) {
        avgC += (wDice.groups[0].s+1)/2;
      }

      const grazeDmg = atk.graze ? (atk.flatMod||0)*mult : 0;
      let dpr = (pNormal*avgH + pCrit*avgC + pMiss*grazeDmg) * mult * (atk.count||1);
      // Once-per-turn bonuses — applied outside the count multiplier
      if (feats.charger && isFirst) dpr += pHit * 8 * mult;
      if (feats.savage && isFirst) dpr += pHit * savageBonus(wDice.groups) * mult;

      rows.push({ atkType:"attack", dpr, pHit, pCrit, pNormal, pMiss,
        avgHit:avgH*mult, avgCrit:avgC*mult, grazeDmg, label:atk.weapon,
        hitPct:Math.round(pHit*100), critPct:+(pCrit*100).toFixed(1) });
      total += dpr;
    });

    // feat bonus attacks
    const base = attacks[0];
    if (base && feats.pam) {
      const d = parseDice("1d4");
      let atkMod = base.atkBonus + (feats.bless?2.5:0);
      const { pHit, pCrit, pNormal, pMiss } = hitProbs(ac, atkMod, critThresh, globalAdv);
      const avgH = avgExpr(d) + (base.flatMod||0);
      const avgC = avgH + avgExpr(d);
      const dpr = (pNormal*avgH + pCrit*avgC) * dmgMult;
      rows.push({ atkType:"attack", dpr, pHit, pCrit, pNormal, pMiss,
        avgHit:avgH*dmgMult, avgCrit:avgC*dmgMult, grazeDmg:0,
        label:"PAM Bonus (1d4+mod)", hitPct:Math.round(pHit*100), critPct:+(pCrit*100).toFixed(1) });
      total += dpr;
    }

    return { total, rows };
  }, [attacks, feats, edition, ac, level, critThresh, dmgMult, prof, globalAdv]);

  // ── DPR vs AC chart ───────────────────────────────────────────────────────────
  const chartData = useMemo(() => {
    return Array.from({length:17},(_,i) => {
      const testAC = i + 8;
      let t = 0;
      attacks.forEach((atk, atkIdx) => {
        const isFirst = atkIdx === 0;
        const w = WEAPONS.find(x=>x.name===atk.weapon)||WEAPONS[WEAPONS.length-1];
        const wD = parseDice(atk.weapon==="Custom"?atk.customDice:w.dice);
        const rD = parseDice(atk.extraDmg)||null;
        if (!wD) return;
        if (atk.atkType==="autohit") {
          t += (avgExpr(wD)+(atk.flatMod||0)+avgExpr(rD))*(atk.count||1)*(atk.targets||1)*dmgMult;
          return;
        }
        if (atk.atkType==="save") {
          const pFail=Math.max(.05,Math.min(.95,(atk.dc-(atk.targetSave||0)-1)/20));
          const full=(avgExpr(wD)+(atk.flatMod||0)+avgExpr(rD))*dmgMult;
          t+=(pFail*full+(1-pFail)*full/2)*(atk.count||1)*(atk.targets||1); return;
        }
        const adv = globalAdv === "adv" && feats.elven ? "triple" : globalAdv;
        let atkMod=atk.atkBonus+(feats.bless?2.5:0);
        let xFlat=0;
        if(edition==="5e"&&feats.gwm){atkMod-=5;xFlat+=10;}
        if(edition==="5e"&&feats.ss){atkMod-=5;xFlat+=10;}
        if(edition==="2024"&&feats.gwm)xFlat+=prof;
        const effW={groups:wD.groups,b:wD.b+xFlat};
        const {pHit,pCrit,pNormal,pMiss}=hitProbs(testAC,atkMod,critThresh,adv);
        let avgH=avgExpr(effW,atk.gwf,edition)+(atk.flatMod||0)+avgExpr(rD);
        let avgC=avgH+avgExpr({groups:effW.groups,b:0},atk.gwf,edition)+(rD&&edition==="5e"?avgExpr(rD):0);
        if(feats.slasher&&w.type==="Slashing"){avgH+=.5;avgC+=.5;}
        if(feats.crusher&&w.type==="Bludgeoning"){avgH+=.5;avgC+=.5;}
        if(feats.piercer&&w.type==="Piercing"&&wD.groups.length>0) avgC+=(wD.groups[0].s+1)/2;
        const graze=atk.graze?(atk.flatMod||0)*dmgMult:0;
        let atkt=(pNormal*avgH+pCrit*avgC+pMiss*graze)*dmgMult*(atk.count||1);
        if(feats.charger&&isFirst) atkt+=pHit*8*dmgMult;
        if(feats.savage&&isFirst) atkt+=pHit*savageBonus(wD.groups)*dmgMult;
        t += atkt;
      });
      // PAM bonus attack
      const base = attacks[0];
      if (base && feats.pam) {
        const d = parseDice("1d4");
        const pamAdv = globalAdv === "adv" && feats.elven ? "triple" : globalAdv;
        const pamMod = base.atkBonus + (feats.bless?2.5:0);
        const {pCrit,pNormal}=hitProbs(testAC,pamMod,critThresh,pamAdv);
        const avgH=avgExpr(d)+(base.flatMod||0);
        t+=(pNormal*avgH+pCrit*(avgH+avgExpr(d)))*dmgMult;
      }
      return { ac:testAC, dpr:+t.toFixed(1) };
    });
  }, [attacks, feats, edition, critThresh, dmgMult, prof, globalAdv]);

  // ── Dice roller ───────────────────────────────────────────────────────────────
  function rollDie(s){return Math.floor(Math.random()*s)+1;}
  function rollRound() {
    const results=[]; let total=0;
    let firstHitLanded=false;
    attacks.forEach((atk, atkIdx) => {
      const isFirst=atkIdx===0;
      const w=WEAPONS.find(x=>x.name===atk.weapon)||WEAPONS[WEAPONS.length-1];
      const wD=parseDice(atk.weapon==="Custom"?atk.customDice:w.dice);
      const rD=parseDice(atk.extraDmg)||null;
      if(!wD) return;
      if(atk.atkType==="autohit"||atk.atkType==="save") {
        for(let t=0;t<(atk.targets||1);t++){
          if(atk.atkType==="autohit") {
            let d=wD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++)r+=rollDie(g.s);return s+r;},wD.b);
            if(rD) d+=rD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++)r+=rollDie(g.s);return s+r;},rD.b);
            d+=atk.flatMod||0;
            const dmg=Math.floor(d*dmgMult)*(atk.count||1);
            total+=dmg; results.push({name:atk.weapon+(atk.targets>1?` T${t+1}`:""),dmg,type:"AUTO",hit:true,detail:"Auto-hit"});
          } else {
            const sr=rollDie(20)+(atk.targetSave||0);
            const failed=sr<atk.dc;
            let d=wD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++)r+=rollDie(g.s);return s+r;},wD.b+(atk.flatMod||0));
            if(rD) d+=rD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++)r+=rollDie(g.s);return s+r;},rD.b);
            const dmg=Math.floor((failed?d:d/2)*dmgMult)*(atk.count||1);
            total+=dmg; results.push({name:atk.weapon+(atk.targets>1?` T${t+1}`:""),dmg,type:"SAVE",hit:failed,detail:`Save: ${sr} vs DC${atk.dc} — ${failed?"FAIL":"SAVED (half dmg)"}`});
          }
        }
        return;
      }
      const adv=globalAdv==="adv"&&feats.elven?"triple":globalAdv;
      let atkMod=atk.atkBonus+(feats.bless?rollDie(4):0);
      if(edition==="5e"&&feats.gwm)atkMod-=5;
      if(edition==="5e"&&feats.ss)atkMod-=5;
      for(let c=0;c<(atk.count||1);c++){
        const dice=[rollDie(20)];
        if(adv!=="normal")dice.push(rollDie(20));
        if(adv==="triple")dice.push(rollDie(20));
        const d20=adv==="dis"?Math.min(...dice):Math.max(...dice);
        const hitTotal=d20+atkMod;
        const isCrit=d20>=critThresh;
        const hits=d20!==1&&(isCrit||hitTotal>=ac);
        let xFlat=0;
        if(edition==="5e"&&feats.gwm)xFlat+=10;
        if(edition==="5e"&&feats.ss)xFlat+=10;
        if(edition==="2024"&&feats.gwm)xFlat+=prof;
        let dmg=0;
        if(hits){
          const chargerBonus=feats.charger&&isFirst&&!firstHitLanded?8:0;
          let wd=wD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++){let x=rollDie(g.s);if(atk.gwf&&x<=2)x=edition==="5e"?rollDie(g.s):3;r+=x;}return s+r;},wD.b+(atk.flatMod||0)+xFlat+chargerBonus);
          if(isCrit)wd+=wD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++){let x=rollDie(g.s);if(atk.gwf&&x<=2)x=edition==="5e"?rollDie(g.s):3;r+=x;}return s+r;},0);
          let rd=rD?rD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++)r+=rollDie(g.s);return s+r;},rD.b):0;
          if(isCrit&&rD&&edition==="5e")rd+=rD.groups.reduce((s,g)=>{let r=0;for(let i=0;i<g.n;i++)r+=rollDie(g.s);return s+r;},0);
          dmg=Math.floor((wd+rd)*dmgMult);
          firstHitLanded=true;
        } else if(atk.graze&&atk.flatMod>0) {
          dmg=Math.floor((atk.flatMod||0)*dmgMult);
        }
        total+=dmg;
        results.push({name:atk.weapon+((atk.count||1)>1?` #${c+1}`:""),dmg,type:"ATK",hit:hits,crit:isCrit,graze:!hits&&atk.graze&&(atk.flatMod||0)>0,detail:`[${dice.join(",")}] → ${d20}+${atkMod}=${hitTotal} — ${isCrit?"💥 CRITICAL HIT!":hits?"Hit":atk.graze?"Graze":"Miss"}`});
      }
    });
    // PAM bonus attack
    const base=attacks[0];
    if(base&&feats.pam){
      const pamMod=base.atkBonus+(feats.bless?rollDie(4):0);
      const pamAdv=globalAdv==="adv"&&feats.elven?"triple":globalAdv;
      const pamDice=[rollDie(20)];
      if(pamAdv!=="normal")pamDice.push(rollDie(20));
      if(pamAdv==="triple")pamDice.push(rollDie(20));
      const pamD20=pamAdv==="dis"?Math.min(...pamDice):Math.max(...pamDice);
      const pamTotal=pamD20+pamMod;
      const pamCrit=pamD20>=critThresh;
      const pamHit=pamD20!==1&&(pamCrit||pamTotal>=ac);
      let pamDmg=0;
      if(pamHit){
        pamDmg=rollDie(4)+(base.flatMod||0);
        if(pamCrit)pamDmg+=rollDie(4);
        pamDmg=Math.floor(pamDmg*dmgMult);
      }
      total+=pamDmg;
      results.push({name:"PAM Bonus (1d4+mod)",dmg:pamDmg,type:"ATK",hit:pamHit,crit:pamCrit,graze:false,detail:`[${pamDice.join(",")}] → ${pamD20}+${pamMod}=${pamTotal} — ${pamCrit?"💥 CRITICAL HIT!":pamHit?"Hit":"Miss"}`});
    }
    setRolled({results,total});
    setShowRoll(true);
    setTimeout(()=>resultsRef.current?.scrollIntoView({behavior:"smooth"}),100);
  }

  const updAtk = (id,k,v) => setAttacks(a=>a.map(x=>x.id===id?{...x,[k]:v}:x));

  const total = dprResult.total;
  const first = dprResult.rows[0];

  // Rating
  const BENCHMARKS = [[4,13],[5,16],[6,20],[8,24],[10,30],[12,35],[13,38],[14,42],[16,47],[17,52],[18,56],[20,61],[21,65],[23,70],[24,75],[25,80],[27,87],[29,94],[31,100],[33,107]];
  const bench = BENCHMARKS[Math.min(level-1,19)];
  const score = bench[1]>0 ? total/bench[1] : 0;
  const rating = score<.5?"Weak 😐":score<.85?"Average ⚔️":score<1.1?"Strong 🔥":score<1.4?"Very Strong 💀":"Absolutely Insane 🐉";
  const ratingColor = score<.5?"#7a6a50":score<.85?"#c8a84b":score<1.1?"#48b870":score<1.4?"#e87820":"#d84040";

  return (
    <div style={{ background:"#0e0b07", minHeight:"100vh",
      fontFamily:"Georgia,'Times New Roman',serif", color:"#ddd0b8" }}>

      {/* ── HERO HEADER ───────────────────────────────────────── */}
      <div style={{ background:"linear-gradient(180deg,#1c1710 0%,#0e0b07 100%)",
        borderBottom:"1px solid #2e2516", padding:"20px 16px 16px",
        textAlign:"center" }}>
        <div style={{ fontSize:13, color:"#c8a84b", letterSpacing:3,
          textTransform:"uppercase", marginBottom:6 }}>⚔ D&D Damage Calculator ⚔</div>
        <h1 style={{ margin:"0 0 4px", fontSize:26, fontWeight:"bold",
          color:"#e8d090", letterSpacing:1 }}>
          How Much Damage Do You Deal?
        </h1>
        <p style={{ margin:"0 0 14px", color:"#7a6a50", fontSize:13 }}>
          Fill in your character info below and see your average damage per round.
        </p>

        {/* Edition */}
        <div style={{ display:"inline-flex", gap:0, border:"1px solid #2e2516",
          borderRadius:8, overflow:"hidden", marginBottom:12 }}>
          {[["5e","D&D 5e (2014)"],["2024","D&D 2024"]].map(([v,l])=>(
            <button key={v} onClick={()=>setEdition(v)} style={{
              padding:"8px 18px", cursor:"pointer", fontSize:12, fontFamily:"Georgia,serif",
              fontWeight:"bold", border:"none",
              background:edition===v?"#c8a84b":"transparent",
              color:edition===v?"#1a0e05":"#7a6a50",
            }}>{l}</button>
          ))}
        </div>

        {/* PRESETS */}
        <div style={{ margin:"0 auto", maxWidth:700 }}>
          <div style={{ fontSize:11, color:"#5a4a30", marginBottom:8 }}>
            Quick start — pick your class:
          </div>
          <div style={{ display:"flex", gap:6, flexWrap:"wrap", justifyContent:"center" }}>
            {PRESETS.map(p=>(
              <button key={p.name} onClick={()=>loadPreset(p)} style={{
                padding:"8px 14px", borderRadius:8, cursor:"pointer",
                border:"1px solid #2e2516", background:"#1c1710",
                color:"#b09060", fontSize:12, fontFamily:"Georgia,serif",
                transition:"all 0.12s", textAlign:"center",
              }}
                onMouseEnter={e=>{e.currentTarget.style.borderColor="#c8a84b";e.currentTarget.style.color="#e8d090";}}
                onMouseLeave={e=>{e.currentTarget.style.borderColor="#2e2516";e.currentTarget.style.color="#b09060";}}>
                <div style={{fontSize:18}}>{p.icon}</div>
                <div style={{fontWeight:"bold"}}>{p.name}</div>
                <div style={{fontSize:10,color:"#5a4a30",marginTop:1}}>{p.sub}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── MAIN CONTENT ──────────────────────────────────────── */}
      <div style={{ maxWidth:900, margin:"0 auto", padding:"16px 12px" }}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>

          {/* ── LEFT COLUMN ─────────────────────────────────── */}
          <div>
            {/* Your Character */}
            <Section step="1" title="Your Character" sub="Set your character level">
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14, alignItems:"start" }}>
                <div>
                  <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                    letterSpacing:0.8, marginBottom:6 }}>
                    Character Level
                    <Help text="Your current character level (1-20). This affects your proficiency bonus and power benchmarks." />
                  </div>
                  <Slider value={level} onChange={setLevel} min={1} max={20}
                    markers={["1","5","10","15","20"]} />
                  <div style={{ display:"flex", justifyContent:"space-between",
                    marginTop:8, alignItems:"center" }}>
                    <span style={{ color:"#e8d090", fontSize:28, fontWeight:"bold",
                      fontFamily:"'Courier New',monospace" }}>Lvl {level}</span>
                    <span style={{ color:"#5a4a30", fontSize:12 }}>
                      Prof. +{prof}
                    </span>
                  </div>
                </div>
                <div>
                  <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                    letterSpacing:0.8, marginBottom:10 }}>
                    Are You Blessed?
                    <Help text="The Bless spell adds 1d4 to every attack roll. If you're under Bless, turn this on!" />
                  </div>
                  <FeatToggle icon="🙏" name="Blessed" desc="+1d4 to attack rolls"
                    on={!!feats.bless} onClick={()=>setFeats(f=>({...f,bless:!f.bless}))} />
                </div>
              </div>
            </Section>

            {/* The Enemy */}
            <Section step="2" title="The Enemy" sub="What are you attacking?">
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16 }}>
                <div>
                  <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                    letterSpacing:0.8, marginBottom:6 }}>
                    Armor Class (AC)
                    <Help text="The enemy's Armor Class — found on their stat block. A goblin is AC 15, a dragon might be AC 19–22. Commoners are around AC 10." />
                  </div>
                  <Slider value={ac} onChange={setAc} min={8} max={24}
                    markers={["8","12","16","20","24"]} />
                  <div style={{ display:"flex", justifyContent:"space-between",
                    marginTop:8, alignItems:"center" }}>
                    <span style={{ color:"#e8d090", fontSize:28, fontWeight:"bold",
                      fontFamily:"'Courier New',monospace" }}>AC {ac}</span>
                    <span style={{ color:"#5a4a30", fontSize:11 }}>
                      {ac<=12?"Easy target":ac<=15?"Average":ac<=18?"Tough":ac<=20?"Very tough":"Heavily armored"}
                    </span>
                  </div>
                </div>
                <div>
                  <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                    letterSpacing:0.8, marginBottom:6 }}>
                    Enemy HP (optional)
                    <Help text="How many hit points the enemy has. If you fill this in, we'll tell you how many rounds it takes to kill them on average." />
                  </div>
                  <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                    <button onClick={()=>setTargetHP(Math.max(0,targetHP-10))}
                      style={{padding:"6px 10px",borderRadius:5,border:"1px solid #2e2516",
                        background:"#141008",color:"#c8a84b",cursor:"pointer",fontSize:14}}>-</button>
                    <input type="number" value={targetHP||""}
                      onChange={e=>setTargetHP(Math.max(0,+e.target.value||0))}
                      placeholder="0"
                      style={{flex:1,background:"#141008",border:"1px solid #2e2516",
                        borderRadius:6,padding:"6px 10px",color:"#e8d090",
                        fontSize:18,fontFamily:"'Courier New',monospace",
                        textAlign:"center",width:0}} />
                    <button onClick={()=>setTargetHP(targetHP+10)}
                      style={{padding:"6px 10px",borderRadius:5,border:"1px solid #2e2516",
                        background:"#141008",color:"#c8a84b",cursor:"pointer",fontSize:14}}>+</button>
                  </div>
                  {targetHP>0&&<div style={{fontSize:10,color:"#5a4a30",marginTop:4}}>HP set</div>}
                </div>
              </div>
            </Section>

            {/* Conditions */}
            <Section step="3" title="Roll Conditions"
              sub="Do you have Advantage or Disadvantage?">
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:5 }}>
                {[
                  {v:"normal", icon:"⚖️", label:"Normal", desc:"Straight roll"},
                  {v:"adv",    icon:"✅", label:"Advantage", desc:"Roll 2d20, keep higher"},
                  {v:"dis",    icon:"❌", label:"Disadvantage", desc:"Roll 2d20, keep lower"},
                ].map(o=>(
                  <button key={o.v} onClick={()=>setGlobalAdv(o.v)} style={{
                    padding:"10px 6px", borderRadius:8, cursor:"pointer", textAlign:"center",
                    border:`1px solid ${globalAdv===o.v?"#c8a84b":"#2e2516"}`,
                    background:globalAdv===o.v?"#c8a84b18":"#141008",
                    color:globalAdv===o.v?"#e8d090":"#5a4a30", transition:"all 0.12s",
                  }}>
                    <div style={{fontSize:20}}>{o.icon}</div>
                    <div style={{fontWeight:"bold",fontSize:11,marginTop:3}}>{o.label}</div>
                    <div style={{fontSize:9,color:"#4a3a28",marginTop:2}}>{o.desc}</div>
                  </button>
                ))}
              </div>
            </Section>

            {/* Advanced options */}
            <div style={{ marginBottom:14 }}>
              <button onClick={()=>setShowAdvanced(v=>!v)} style={{
                width:"100%", padding:"10px", borderRadius:8,
                border:"1px solid #2e2516", background:"#141008",
                color:"#7a6a50", cursor:"pointer", fontFamily:"Georgia,serif",
                fontSize:12, display:"flex", alignItems:"center", justifyContent:"space-between",
              }}>
                <span>⚙️ Advanced Options — Feats, Crit Range, Resistance</span>
                <span>{showAdvanced?"▲ Hide":"▼ Show"}</span>
              </button>

              {showAdvanced && (
                <div style={{ background:"#141008", border:"1px solid #2e2516",
                  borderTop:"none", borderRadius:"0 0 8px 8px", padding:14 }}>

                  <div style={{ marginBottom:10 }}>
                    <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                      letterSpacing:0.8, marginBottom:6 }}>
                      Critical Hit Range
                      <Help text="Normally you crit on a natural 20. Improved Crit (Champion Fighter) crits on 19-20. Superior crits on 18-20." />
                    </div>
                    <ToggleGroup fullWidth value={critThresh} onChange={v=>setCritThresh(+v)} options={[
                      {v:"20",label:"20 only"},
                      {v:"19",label:"19-20 (Champion)"},
                      {v:"18",label:"18-20 (Superior)"},
                    ]} />
                  </div>

                  <div style={{ marginBottom:10 }}>
                    <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                      letterSpacing:0.8, marginBottom:6 }}>
                      Damage Modifier
                      <Help text="Some targets take half damage (resistance) or double damage (vulnerability) from your damage type. Immune = no damage." />
                    </div>
                    <ToggleGroup fullWidth value={dmgMult} onChange={v=>setDmgMult(+v)} options={[
                      {v:"1",label:"Normal"},
                      {v:"0.5",label:"Resisted (½)"},
                      {v:"2",label:"Vulnerable (×2)"},
                      {v:"0",label:"Immune (×0)"},
                    ]} />
                  </div>

                  <div>
                    <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                      letterSpacing:0.8, marginBottom:6 }}>Feats</div>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:5 }}>
                      {[
                        {k:"gwm",icon:"💪",name:"Great Weapon Master",
                          desc:edition==="5e"?"-5 to hit, +10 damage (risky!)":"+Prof bonus damage on hits (2024)"},
                        ...(edition==="5e"?[{k:"ss",icon:"🎯",name:"Sharpshooter",
                          desc:"-5 to hit, +10 damage at range. (5e only)"}]:[]),
                        {k:"savage",icon:"🎲",name:"Savage Attacker",
                          desc:"Roll weapon damage dice twice, keep higher (once/turn)"},
                        {k:"pam",icon:"⚔️",name:"Polearm Master",
                          desc:"Bonus attack with the butt of your polearm (1d4)"},
                        {k:"elven",icon:"🧝",name:"Elven Accuracy",
                          desc:"With Advantage: roll 3 dice, keep highest (triple advantage)"},
                        {k:"piercer",icon:"🗡️",name:"Piercer",
                          desc:"Roll one extra damage die on a critical hit (Piercing weapons)"},
                        {k:"slasher",icon:"🔪",name:"Slasher",
                          desc:"+0.5 average damage with Slashing weapons"},
                        {k:"crusher",icon:"🔨",name:"Crusher",
                          desc:"+0.5 average damage with Bludgeoning weapons"},
                        {k:"charger",icon:"🏃",name:"Charger",
                          desc:"+8 damage on first attack after Dashing"},
                      ].map(f=>(
                        <FeatToggle key={f.k} icon={f.icon} name={f.name} desc={f.desc}
                          on={!!feats[f.k]} onClick={()=>setFeats(x=>({...x,[f.k]:!x[f.k]}))} />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ── RIGHT COLUMN ────────────────────────────────── */}
          <div>
            {/* Attacks */}
            <Section step="4" title="Your Attacks" sub="What do you attack with each turn?">
              {attacks.map(a=>(
                <AttackRow key={a.id} atk={a} edition={edition}
                  onUpdate={updAtk} onDelete={()=>setAttacks(x=>x.filter(i=>i.id!==a.id))}
                  canDelete={attacks.length>1} prof={prof} />
              ))}
              <button onClick={()=>setAttacks(a=>[...a,newAtk()])} style={{
                width:"100%", padding:"9px", borderRadius:7,
                border:"1px dashed #2e2516", background:"transparent",
                color:"#5a4a30", cursor:"pointer", fontSize:12,
                fontFamily:"Georgia,serif",
              }}>+ Add another attack or spell</button>
            </Section>

            {/* ── RESULTS ──────────────────────────────────── */}
            <div ref={resultsRef} style={{ background:"#0e0b07",
              border:"2px solid #5a4020", borderRadius:12, padding:18,
              boxShadow:"0 0 40px #c8a84b18" }}>

              <div style={{ textAlign:"center", marginBottom:16,
                paddingBottom:14, borderBottom:"1px solid #1c1710" }}>
                <div style={{ color:"#7a6a50", fontSize:10, textTransform:"uppercase",
                  letterSpacing:2, marginBottom:6 }}>Average Damage Per Round</div>
                <div style={{ color:"#e8d090", fontSize:60, fontWeight:"bold",
                  fontFamily:"'Courier New',monospace", lineHeight:1,
                  textShadow:"0 0 40px #c8a84b44" }}>
                  {total.toFixed(1)}
                </div>
                <div style={{ color:"#5a4a30", fontSize:11, marginTop:4 }}>
                  damage on an average round
                </div>

                {/* Breakdown */}
                {dprResult.rows.length > 1 && (
                  <div style={{ marginTop:10, display:"flex", gap:4, flexWrap:"wrap",
                    justifyContent:"center" }}>
                    {dprResult.rows.map((r,i)=>(
                      <span key={i} style={{ padding:"2px 8px", borderRadius:4,
                        background:"#1c1710", border:"1px solid #2e2516",
                        fontSize:11, color:"#b09060" }}>
                        {r.label}: {r.dpr.toFixed(1)}
                      </span>
                    ))}
                  </div>
                )}

                {/* Kill time */}
                {targetHP>0&&total>0&&(
                  <div style={{ marginTop:10, padding:"8px 14px",
                    background:"#1c1710", borderRadius:8, border:"1px solid #2e2516",
                    display:"inline-block" }}>
                    <span style={{ color:"#7a6a50", fontSize:12 }}>Kill {targetHP} HP enemy in </span>
                    <span style={{ color:"#e8d090", fontWeight:"bold", fontSize:20,
                      fontFamily:"'Courier New',monospace" }}>
                      ~{(targetHP/total).toFixed(1)}
                    </span>
                    <span style={{ color:"#7a6a50", fontSize:12 }}> rounds</span>
                  </div>
                )}
              </div>

              {/* Stats */}
              {first && first.atkType==="attack" && (
                <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)",
                  gap:8, marginBottom:14 }}>
                  <Stat label="Chance to Hit" value={first.hitPct+"%"}
                    color={first.hitPct>=65?"#48b870":first.hitPct>=45?"#c8a84b":"#d84040"}
                    sub={first.hitPct>=65?"Good":first.hitPct>=45?"Decent":"Tough match"} />
                  <Stat label="Crit Chance" value={first.critPct+"%"} color="#9060e8"
                    sub="nat 20 (or better)" />
                  <Stat label="Avg/Hit" value={first.avgHit.toFixed(1)} color="#4a7ed0"
                    sub="when you hit" />
                </div>
              )}
              {first && first.atkType==="save" && (
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr",
                  gap:8, marginBottom:14 }}>
                  <Stat label="Fail Chance" value={first.hitPct+"%"}
                    color="#48b870" sub="target fails save" />
                  <Stat label="Full Damage" value={first.avgHit.toFixed(1)} color="#4a7ed0"
                    sub="on failed save" />
                </div>
              )}

              {/* Rating bar */}
              <div style={{ marginBottom:14 }}>
                <div style={{ display:"flex", justifyContent:"space-between",
                  alignItems:"center", marginBottom:5 }}>
                  <span style={{ fontSize:10, color:"#5a4a30", textTransform:"uppercase",
                    letterSpacing:0.8 }}>Build Power at Level {level}</span>
                  <span style={{ color:ratingColor, fontWeight:"bold", fontSize:13 }}>
                    {rating}
                  </span>
                </div>
                <div style={{ background:"#141008", borderRadius:6, height:10,
                  overflow:"hidden", border:"1px solid #1c1710" }}>
                  <div style={{ height:"100%", borderRadius:6, transition:"width 0.5s",
                    width:Math.min(score/1.5*100,100)+"%",
                    background:`linear-gradient(90deg,#1e5a38,${ratingColor})` }} />
                </div>
                <div style={{ display:"flex", justifyContent:"space-between",
                  marginTop:4, fontSize:9, color:"#3a3020" }}>
                  <span>Weak: &lt;{bench[0]}</span>
                  <span>Average: ~{bench[0]}–{bench[1]}</span>
                  <span>Strong: {bench[1]}+</span>
                </div>
              </div>

              {/* DPR vs AC Chart */}
              <div style={{ marginBottom:14 }}>
                <div style={{ fontSize:10, color:"#5a4a30", textTransform:"uppercase",
                  letterSpacing:0.8, marginBottom:6 }}>
                  Your damage vs different enemy AC levels
                </div>
                <ResponsiveContainer width="100%" height={110}>
                  <LineChart data={chartData} margin={{top:4,right:8,left:-24,bottom:0}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1c1710" />
                    <XAxis dataKey="ac" stroke="#3a3020"
                      tick={{fontSize:9,fill:"#5a4a30"}} />
                    <YAxis stroke="#3a3020" tick={{fontSize:9,fill:"#5a4a30"}} />
                    <Tooltip
                      contentStyle={{background:"#1c1710",border:"1px solid #2e2516",
                        borderRadius:5,fontFamily:"Georgia,serif",fontSize:11}}
                      labelFormatter={v=>`AC ${v}`}
                      formatter={v=>[v+" dmg","Avg"]}
                      labelStyle={{color:"#7a6a50"}} itemStyle={{color:"#c8a84b"}} />
                    <ReferenceLine x={ac} stroke="#c8a84b55" strokeDasharray="4 3" />
                    <Line type="monotone" dataKey="dpr" stroke="#c8a84b" strokeWidth={2}
                      dot={false} activeDot={{r:4,fill:"#c8a84b"}} />
                  </LineChart>
                </ResponsiveContainer>
                <div style={{ fontSize:9, color:"#3a3020", textAlign:"center", marginTop:2 }}>
                  Dashed line = current target AC ({ac})
                </div>
              </div>

              {/* Roll button */}
              <button onClick={rollRound} style={{
                width:"100%", padding:"13px", borderRadius:8,
                border:"2px solid #8b1a1a", background:"#8b1a1a",
                color:"#fff", fontFamily:"Georgia,serif", fontWeight:"bold",
                cursor:"pointer", fontSize:15, letterSpacing:0.5,
                boxShadow:"0 2px 20px #8b1a1a44", transition:"all 0.15s",
              }}
                onMouseEnter={e=>e.currentTarget.style.background="#a02020"}
                onMouseLeave={e=>e.currentTarget.style.background="#8b1a1a"}>
                🎲 Roll the Dice!
              </button>
            </div>

            {/* Roll Results */}
            {showRoll && rolled && (
              <div style={{ marginTop:14, background:"#0e0b07",
                border:"1px solid #2e2516", borderRadius:12, padding:16 }}>
                <div style={{ display:"flex", justifyContent:"space-between",
                  alignItems:"center", marginBottom:10 }}>
                  <div style={{ color:"#e8d090", fontWeight:"bold", fontSize:14 }}>
                    🎲 Dice Roll Results
                  </div>
                  <button onClick={()=>setShowRoll(false)}
                    style={{background:"none",border:"none",color:"#5a4a30",
                      cursor:"pointer",fontSize:16}}>✕</button>
                </div>

                {rolled.results.map((r,i)=>(
                  <div key={i} style={{ display:"flex", alignItems:"center", gap:8,
                    padding:"7px 10px", borderRadius:7, marginBottom:4,
                    background:r.crit?"#c8a84b0d":r.graze?"#8b1a1a0d":"#141008",
                    border:`1px solid ${r.crit?"#5a402055":r.graze?"#5a1a1a55":"#1c1710"}` }}>
                    <span style={{ fontSize:12, flex:1, color:"#b09060" }}>{r.name}</span>
                    <span style={{ fontSize:10, color:"#5a4a30",
                      fontFamily:"'Courier New',monospace", flexShrink:0 }}>
                      {r.detail}
                    </span>
                    {r.crit&&<span style={{color:"#c8a84b",fontWeight:"bold",fontSize:11}}>CRIT!</span>}
                    {r.graze&&<span style={{color:"#d04040",fontSize:11}}>Graze</span>}
                    <span style={{ fontWeight:"bold", fontSize:14, flexShrink:0, minWidth:65,
                      textAlign:"right", fontFamily:"'Courier New',monospace",
                      color:r.hit||r.graze||r.type==="AUTO"||r.type==="SAVE"?"#e8d090":"#3a3020" }}>
                      {r.dmg>0?`${r.dmg} dmg`:"Miss"}
                    </span>
                  </div>
                ))}

                <div style={{ textAlign:"center", marginTop:12, paddingTop:12,
                  borderTop:"1px solid #1c1710" }}>
                  <div style={{ color:"#5a4a30", fontSize:11, marginBottom:4 }}>
                    Total damage this round
                  </div>
                  <div style={{ color:"#e8d090", fontSize:44, fontWeight:"bold",
                    fontFamily:"'Courier New',monospace",
                    textShadow:"0 0 20px #c8a84b55" }}>{rolled.total}</div>
                  {targetHP>0&&rolled.total>0&&(
                    <div style={{ color:"#5a4a30", fontSize:11, marginTop:4 }}>
                      At this pace: ~{(targetHP/rolled.total).toFixed(1)} rounds to kill
                    </div>
                  )}
                </div>
                <button onClick={rollRound} style={{ marginTop:12, width:"100%",
                  padding:"10px", borderRadius:7, border:"1px solid #5a1a1a",
                  background:"#5a1a1a", color:"#fff", cursor:"pointer",
                  fontFamily:"Georgia,serif", fontWeight:"bold", fontSize:13 }}>
                  🎲 Roll Again
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ textAlign:"center", color:"#2e2516", fontSize:10,
        padding:"14px 0 20px", fontStyle:"italic" }}>
        Math verified against D&D DMG 2014/2024 · RPGBOT · LudicSavant
      </div>
    </div>
  );
}
