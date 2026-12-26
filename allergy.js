/* Allergy cycle hard rules plus static demo fallback, 26 Dec 2026.
   The cycle demo first tries the Fly API through ShopVoiceApi, which
   knows the split deploy base. If the API cannot answer, the same hard
   rules compute in the browser and the result is labelled static demo
   fallback. Nothing in fallback is sent to a real kitchen. */
(function (root) {
  "use strict";
  var ALLERGENS = ["groundnut","peanut","shellfish","prawn","shrimp","crab","egg","milk","dairy","soya","soy","wheat","gluten","fish","sesame"];
  var MENU = [
    { id:"jollof", name:"Jollof rice and chicken", price:3500, match:/jollof/ },
    { id:"fried-rice", name:"Fried rice and chicken", price:3500, match:/fried rice/ },
    { id:"amala", name:"Amala with ewedu", price:3000, match:/amala/ },
    { id:"egusi", name:"Swallow with egusi", price:3200, match:/egusi/ },
    { id:"efo", name:"Swallow with efo riro", price:3200, match:/efo/ },
    { id:"beans", name:"Beans porridge", price:2000, match:/beans/ },
    { id:"plantain", name:"Fried plantain", price:1200, match:/plantain|dodo/ },
    { id:"zobo", name:"Cold zobo", price:800, match:/zobo/ }
  ];
  var QTY = { one:1, two:2, three:3, four:4, five:5, six:6, "1":1, "2":2, "3":3, "4":4, "5":5, "6":6 };
  function detectAllergens(phrase) {
    var t = " " + String(phrase || "").toLowerCase() + " ";
    if (!/allerg|no fit chop|must not eat|avoid/.test(t)) return [];
    return ALLERGENS.filter(function (a) { return t.indexOf(a) > -1; });
  }
  function allergyRules(phrase) {
    var found = detectAllergens(phrase);
    if (!found.length) return { flagged:false, allergens:[], hardStop:false,
      action:"No allergy mention heard. Normal readback and Press 1 confirmation still apply.",
      kitchenFlag:"", substitution:"No substitution needed." };
    var list = found.join(", ");
    return { flagged:true, allergens:found, hardStop:true,
      readBack:"Allergy heard: " + list + ". I will read it back and flag the kitchen ticket. I cannot promise any dish is allergen free.",
      kitchenFlag:"KITCHEN FLAG, ALLERGY HARD STOP: " + list + ". Ticket held. Check every dish before cooking. No allergen free promise was made.",
      substitution:"Any substitution resets the yes. The new dish and new total are read back fresh and need a new Press 1 or Yes before the kitchen sees the ticket.",
      action:"Ticket held at the allergy hard stop until the caller confirms the flagged readback." };
  }
  function parseItems(phrase) {
    var t = String(phrase || "").toLowerCase(), items = [];
    MENU.forEach(function (m) {
      var idx = t.search(m.match); if (idx < 0) return;
      var before = t.slice(Math.max(0, idx - 18), idx);
      var qty = 1, words = before.split(/[^a-z0-9]+/).filter(Boolean);
      for (var i = words.length - 1; i >= 0; i--) { if (QTY[words[i]]) { qty = QTY[words[i]]; break; } }
      items.push({ id:m.id, name:m.name, qty:qty, price:m.price, lineTotal:qty * m.price });
    });
    return items;
  }
  function cycleFallback(phrase) {
    var allergy = allergyRules(phrase);
    var items = parseItems(phrase);
    var callerTotal = items.reduce(function (s, i) { return s + i.lineTotal; }, 0);
    var seeded = { name:"Seeded second slip, sample caller", total:3500 };
    var merged = callerTotal + seeded.total;
    return {
      source:"static-demo-fallback",
      allergy:allergy,
      items:items,
      group:{ kitchenTicket:"One merged kitchen ticket, held for one yes on the merged total" + (allergy.hardStop ? " and the allergy flag" : "") + ".",
        total:merged, shares:[callerTotal, seeded.total] },
      missed:{ waiting:2, valueAtRiskNaira:6300 },
      note:"Static demo fallback, API unreachable. Hard rules computed in your browser from the real menu prices. Seeded second slip and two seeded missed slips are sample data. Nothing was sent to a kitchen. Roadmap: live Twilio number."
    };
  }
  function formatCycle(d) {
    var a = d.allergy;
    var lines = [];
    if (a.flagged) lines.push(a.readBack, a.kitchenFlag, "Substitution rule: " + a.substitution);
    else lines.push(a.action);
    lines.push("Kitchen ticket: " + d.group.kitchenTicket);
    lines.push("Merged total: " + d.group.total + " naira. Shares: " + d.group.shares.join(", "));
    lines.push("Missed value waiting: " + d.missed.valueAtRiskNaira + " naira across " + d.missed.waiting + " callbacks.");
    lines.push(d.note);
    return lines.join("\n");
  }
  var api = { ALLERGENS:ALLERGENS, detectAllergens:detectAllergens, allergyRules:allergyRules,
    parseItems:parseItems, cycleFallback:cycleFallback, formatCycle:formatCycle };
  root.ShopAllergy = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;
  var btn = document.getElementById("cycle-shop-run");
  if (!btn) return;
  btn.addEventListener("click", function () {
    var out = document.getElementById("cycle-shop-out");
    var phrase = document.getElementById("cycle-shop-phrase").value;
    out.textContent = "Running the cycle demo...";
    var local = function () { out.textContent = formatCycle(cycleFallback(phrase)); };
    if (root.ShopVoiceApi && root.ShopVoiceApi.json) {
      root.ShopVoiceApi.json("/api/cycle", { method:"POST",
        headers:{ "content-type":"application/json" },
        body:JSON.stringify({ phrase:phrase }) })
        .then(function (d) {
          if (!d || !d.allergy || !d.group) throw new Error("bad cycle payload");
          out.textContent = formatCycle(d);
        })
        .catch(local);
    } else local();
  });
})(typeof window !== "undefined" ? window : globalThis);
