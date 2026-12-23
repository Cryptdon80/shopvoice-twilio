/* Sleek 3D layer: tilt, parallax, reveal. No layout work per frame. */
(function(){
  var reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine=window.matchMedia("(pointer:fine)").matches;
  var hero=document.querySelector(".hero,main section,main")||document.body;
  if(hero&&hero!==document.body){
    hero.classList.add("sleek-hero");
    ["sleek-orb sleek-orb-a","sleek-orb sleek-orb-b"].forEach(function(c){var s=document.createElement("span");s.className=c;s.setAttribute("aria-hidden","true");hero.appendChild(s);});
    var sig=document.createElement("div");sig.className="sleek-signature";sig.setAttribute("aria-hidden","true");sig.innerHTML="<i></i><i></i><i></i><b></b>";hero.appendChild(sig);
  }
  var sel=".hero-visual,.hero-card,.stat-card,.showcase-card,.minicard,.pinnedCard,.deal-dashboard,.dashboard,.callcard,.dash-card,.receipt,.coach-card,.float-cards>*,.hero .card,.hero .panel,.score-card,.voice-orb,.heroOrb";
  var cards=[].slice.call(document.querySelectorAll(sel)).slice(0,14);
  cards.forEach(function(el,i){el.classList.add("sleek-tilt");if(i<3&&!reduced)el.classList.add("sleek-float");});
  if(reduced)return;
  if(fine){
    cards.forEach(function(el){
      var raf=0;
      el.addEventListener("pointermove",function(e){
        if(raf)return;raf=requestAnimationFrame(function(){raf=0;
          var r=el.getBoundingClientRect();if(!r.width)return;
          var x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
          el.classList.add("sleek-live");
          el.style.transform="perspective(1000px) rotateX("+((0.5-y)*7).toFixed(2)+"deg) rotateY("+((x-0.5)*9).toFixed(2)+"deg) translateY(-4px)";
          el.style.setProperty("--mx",(x*100)+"%");el.style.setProperty("--my",(y*100)+"%");
        });
      },{passive:true});
      el.addEventListener("pointerleave",function(){el.classList.remove("sleek-live");el.style.transform="";});
    });
    var orbs=document.querySelectorAll(".sleek-orb"),tick=false;
    window.addEventListener("pointermove",function(e){
      if(tick)return;tick=true;requestAnimationFrame(function(){tick=false;
        var dx=(e.clientX/window.innerWidth-0.5),dy=(e.clientY/window.innerHeight-0.5);
        orbs.forEach(function(o,i){var d=(i+1)*14;o.style.setProperty("--px",(dx*d)+"px");o.style.setProperty("--py",(dy*d)+"px");});
      });
    },{passive:true});
  }
  var reveal=[].slice.call(document.querySelectorAll("main section,section")).slice(0,18);
  if("IntersectionObserver" in window){
    reveal.forEach(function(el){el.classList.add("sleek-reveal");});
    var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){en.target.classList.add("sleek-in");io.unobserve(en.target);}});},{threshold:0.08});
    reveal.forEach(function(el){io.observe(el);});
    setTimeout(function(){reveal.forEach(function(el){el.classList.add("sleek-in");});},1600);
  }
})();
