/* Motion layer. Honest product ticker, reveal, caret, click feedback. */
(function(){
 var phrases=["Order read back before cooking", "Press 1 or say yes", "Callback when the order is unclear"];
 var reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
 function ready(fn){document.readyState==="loading"?document.addEventListener("DOMContentLoaded",fn):fn();}
 ready(function(){
  if(!document.querySelector(".motion-ticker")){
   var t=document.createElement("div");t.className="motion-ticker";t.setAttribute("aria-label",phrases.join(". "));
   var track=document.createElement("div");track.className="motion-ticker-track";
   for(var r=0;r<2;r++){phrases.concat(phrases).forEach(function(p){var s=document.createElement("span");if(r)s.setAttribute("aria-hidden","true");var i=document.createElement("i");i.setAttribute("aria-hidden","true");s.appendChild(i);s.appendChild(document.createTextNode(p));track.appendChild(s);});}
   t.appendChild(track);
   var footer=document.querySelector("footer");
   if(footer&&footer.parentNode)footer.parentNode.insertBefore(t,footer);else document.body.appendChild(t);
  }
  var h=document.querySelector("h1");
  if(h&&!h.querySelector(".motion-caret")){var c=document.createElement("span");c.className="motion-caret";c.setAttribute("aria-hidden","true");h.appendChild(c);}
  var targets=document.querySelectorAll("main section, main article, .card, [class*='panel']");
  if(reduced||!("IntersectionObserver" in window)){targets.forEach(function(el){el.classList.add("motion-in");});}
  else{
   var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add("motion-in");io.unobserve(e.target);}});},{threshold:0,rootMargin:"0px 0px -40px 0px"});
   targets.forEach(function(el,i){var r=el.getBoundingClientRect();if(r.top<window.innerHeight&&r.bottom>0){el.classList.add("motion-in");return;}el.classList.add("motion-reveal");el.style.transitionDelay=Math.min(i%4*70,210)+"ms";io.observe(el);});
  }
  document.addEventListener("click",function(ev){
   var b=ev.target.closest("button,a");if(!b||reduced)return;
   var rect=b.getBoundingClientRect(),d=Math.max(rect.width,rect.height);
   if(getComputedStyle(b).position==="static")b.style.position="relative";
   b.style.overflow=b.style.overflow||"hidden";
   var rip=document.createElement("span");rip.className="motion-ripple";
   rip.style.width=rip.style.height=d+"px";rip.style.left=(ev.clientX-rect.left-d/2)+"px";rip.style.top=(ev.clientY-rect.top-d/2)+"px";
   b.appendChild(rip);setTimeout(function(){rip.remove();},600);
  });
  if(!reduced&&window.matchMedia("(pointer:fine)").matches){
   var hero=document.querySelector("main section, header + section, section");
   if(hero){hero.addEventListener("mousemove",function(ev){var r=hero.getBoundingClientRect();var x=(ev.clientX-r.left)/r.width-.5,y=(ev.clientY-r.top)/r.height-.5;hero.style.setProperty("--motion-x",(x*10)+"px");hero.style.setProperty("--motion-y",(y*8)+"px");});}
  }
 });
})();
