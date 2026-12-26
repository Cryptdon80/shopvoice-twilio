(function(){
 var btn=document.createElement("button");btn.className="theme-switch";btn.type="button";btn.setAttribute("aria-label","Switch colour theme");
 btn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
 var burger=document.querySelector("#burger");
 if(burger){burger.parentNode.insertBefore(btn,burger);}
 function set(t){document.documentElement.dataset.theme=t;try{localStorage.setItem("sv-theme",t)}catch(e){}btn.setAttribute("aria-pressed",String(t==="dark"));}
 var saved="light";try{saved=localStorage.getItem("sv-theme")||"light"}catch(e){}
 set(saved);btn.addEventListener("click",function(){set(document.documentElement.dataset.theme==="dark"?"light":"dark")});
 var states=[
  {heard:"Heard: two jollof, one cold zobo",line:"2 x Jollof rice and chicken",amt:"\u20A67,000",total:"\u20A67,800",confirm:"Waiting for Press 1 or Yes",state:"Held for confirmation",cls:""},
  {heard:"Correction heard: no be two, na three jollof",line:"3 x Jollof rice and chicken",amt:"\u20A610,500",total:"Repricing",confirm:"First yes void. Ticket held",state:"Held, correction reset",cls:""},
  {heard:"New readback: three jollof, one cold zobo",line:"3 x Jollof rice and chicken",amt:"\u20A610,500",total:"\u20A611,300",confirm:"Waiting for Press 1 or Yes",state:"Held for new confirmation",cls:""},
  {heard:"Caller confirmed the new total",line:"3 x Jollof rice and chicken",amt:"\u20A610,500",total:"\u20A611,300",confirm:"Press 1 received",state:"New ticket for kitchen",cls:"new"}];
 var cur=0;
 function render(i){cur=i;var s=states[i];if(!document.querySelector("#eliteTotal"))return;
  document.querySelector("#eliteHeard").textContent=s.heard;
  document.querySelector("#eliteLine1").textContent=s.line;
  document.querySelector("#eliteAmt1").textContent=s.amt;
  document.querySelector("#eliteTotal").textContent=s.total;
  document.querySelector("#eliteConfirm").textContent=s.confirm;
  var st=document.querySelector("#eliteTicketState");st.textContent=s.state;st.className=s.cls;
  document.querySelectorAll(".elite-step").forEach(function(el,j){el.classList.toggle("active",j===i)});}
 document.querySelectorAll(".elite-step").forEach(function(el){el.addEventListener("click",function(){render(+el.dataset.step)})});
 var next=document.querySelector("#eliteNext");
 if(next)next.addEventListener("click",function(){render((cur+1)%4)});
 render(0);
})();
