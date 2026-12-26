/* Phone and ticket slabs. The four states, totals and the one jollof
   delta are the same numbers as the correction reset flow below. */
(function(root){
"use strict";
var STATES=[
 {key:"held",total:"\u20A67,800",stamp:"HELD",line:"2 x Jollof + chicken",amt:"\u20A67,000",note:"Read back \u20A67,800. Nothing cooks until Press 1 or Yes."},
 {key:"void",total:"Repricing",stamp:"YES VOID",line:"3 x Jollof + chicken",amt:"\u20A610,500",note:"Correction adds one jollof: +\u20A63,500. The first yes is void, ticket held."},
 {key:"held",total:"\u20A611,300",stamp:"HELD",line:"3 x Jollof + chicken",amt:"\u20A610,500",note:"New readback \u20A611,300. Waiting for a fresh Press 1 or Yes."},
 {key:"released",total:"\u20A611,300",stamp:"RELEASED",line:"3 x Jollof + chicken",amt:"\u20A610,500",note:"Press 1 received on the new total. Only now the kitchen sees it."}];
function delta(){return 11300-7800}
var api={STATES:STATES,delta:delta};
root.ShopTicket3D=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
if(typeof document==="undefined")return;

  function lowPower(){try{return matchMedia("(prefers-reduced-motion: reduce)").matches||(navigator.connection&&navigator.connection.saveData)||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=2)||(navigator.deviceMemory&&navigator.deviceMemory<=2)}catch(e){return false}}
  function armStage(stage,scene){
    if(!stage)return false;
    if(lowPower()){stage.classList.add("p3-static");return false}
    if("IntersectionObserver" in window)new IntersectionObserver(function(es){es.forEach(function(e){stage.classList.toggle("p3-paused",!e.isIntersecting)})},{threshold:.25}).observe(stage);
    document.addEventListener("visibilitychange",function(){stage.classList.toggle("p3-paused",document.hidden)});
    if(scene&&matchMedia("(pointer: fine)").matches){
      var raf=0;
      stage.addEventListener("pointermove",function(e){if(raf)return;raf=requestAnimationFrame(function(){raf=0;var r=stage.getBoundingClientRect();var x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;scene.style.setProperty("--p3ry",(x*7).toFixed(2)+"deg");scene.style.setProperty("--p3rx",(-y*5).toFixed(2)+"deg")})});
      stage.addEventListener("pointerleave",function(){scene.style.setProperty("--p3ry","0deg");scene.style.setProperty("--p3rx","0deg")});
    }
    return true;
  }

var stage=document.getElementById("p3Stage"),scene=document.getElementById("p3Scene");
armStage(stage,scene);
var total=document.getElementById("p3Total"),stamp=document.getElementById("p3Stamp"),
    line=document.getElementById("p3Line"),amt=document.getElementById("p3Amt"),note=document.getElementById("p3Note");
function render(i){var s=STATES[Math.max(0,Math.min(3,i))];stage.dataset.state=s.key;
  total.textContent=s.total;stamp.textContent=s.stamp;line.textContent=s.line;amt.textContent=s.amt;note.textContent=s.note;}
document.querySelectorAll(".elite-step").forEach(function(el){
  el.addEventListener("click",function(){render(+el.dataset.step)})});
var next=document.getElementById("eliteNext"),cur=0;
if(next)next.addEventListener("click",function(){cur=(cur+1)%4;render(cur)});
document.querySelectorAll(".elite-step").forEach(function(el){
  el.addEventListener("click",function(){cur=+el.dataset.step})});
render(0);
})(typeof window!=="undefined"?window:globalThis);
