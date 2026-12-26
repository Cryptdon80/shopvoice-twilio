const assert=require('assert'),fs=require('fs'),path=require('path');
const h=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
for(const s of ['Mama T is cooking.','The phone keeps ringing.','correction-reset','130 of 130','7,800'])assert.ok(h.includes(s),s);
assert.ok(!/suya|meat pie/i.test(h));assert.ok(!h.includes('\u2014'));console.log('shopvoice elite tests pass');
