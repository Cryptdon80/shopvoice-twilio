import { createVerify, X509Certificate } from "node:crypto";
// Existing Firebase project web config from env only. Public identifiers, no service account secret.
const pick=(...k)=>{for(const x of k){if(process.env[x])return process.env[x]}return ""};
export function firebaseWebConfig(){
 const projectId=pick("VITE_FIREBASE_PROJECT_ID","FIREBASE_PROJECT_ID");
 const apiKey=pick("VITE_FIREBASE_API_KEY","FIREBASE_API_KEY");
 const authDomain=pick("VITE_FIREBASE_AUTH_DOMAIN","FIREBASE_AUTH_DOMAIN")||(projectId?`${projectId}.firebaseapp.com`:"");
 if(!projectId||!apiKey||!authDomain)return null;
 return {apiKey,authDomain,projectId,appId:pick("VITE_FIREBASE_APP_ID","FIREBASE_APP_ID"),messagingSenderId:pick("VITE_FIREBASE_MESSAGING_SENDER_ID","FIREBASE_MESSAGING_SENDER_ID"),storageBucket:pick("VITE_FIREBASE_STORAGE_BUCKET","FIREBASE_STORAGE_BUCKET")||`${projectId}.appspot.com`};
}
export function firebaseConfigured(){return firebaseWebConfig()!==null}
const CERT_URL="https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let cache=null;
async function certs(){if(cache&&cache.expiresAt>Date.now())return cache.certs;const r=await fetch(CERT_URL);if(!r.ok)throw new Error("Could not verify Google sign in.");const c=await r.json();const m=/max-age=(\d+)/.exec(r.headers.get("cache-control")||"");cache={certs:c,expiresAt:Date.now()+Math.max(60000,(m?Number(m[1]):3600)*1000)};return c}
const json=p=>JSON.parse(Buffer.from(p,"base64url").toString("utf8"));
export function validateFirebaseClaims(payload,projectId,nowSec=Math.floor(Date.now()/1000)){
 const skew=300;
 if(payload.aud!==projectId||payload.iss!==`https://securetoken.google.com/${projectId}`)throw new Error("Google sign in was for a different Firebase project.");
 if(typeof payload.exp!=="number"||payload.exp<nowSec-skew)throw new Error("Google sign in expired. Try again.");
 if(typeof payload.iat!=="number"||payload.iat>nowSec+skew)throw new Error("Google sign in is not valid yet.");
 if(typeof payload.sub!=="string"||!payload.sub)throw new Error("Google sign in had no user id.");
 const email=typeof payload.email==="string"?payload.email.trim().toLowerCase():"";
 if(!email||payload.email_verified!==true)throw new Error("Google did not return a verified email.");
 if(payload.firebase?.sign_in_provider!=="google.com")throw new Error("Use Continue with Google for this sign in.");
 return {email,uid:payload.sub,name:typeof payload.name==="string"?payload.name:"",provider:"firebase-google"};
}
export async function verifyFirebaseIdToken(token){
 const config=firebaseWebConfig();if(!config)throw new Error("Google sign in is not switched on for this shop yet. WhatsApp code above is the main road, or try the demo shop.");
 const parts=String(token||"").split(".");if(parts.length!==3)throw new Error("Google sign in token was malformed.");
 let header,payload;try{header=json(parts[0]);payload=json(parts[1])}catch{throw new Error("Google sign in token was malformed.")}
 if(header.alg!=="RS256"||typeof header.kid!=="string")throw new Error("Google sign in token used an unexpected algorithm.");
 const pem=(await certs())[header.kid];if(!pem)throw new Error("Google sign in token was signed with an unknown key.");
 const v=createVerify("RSA-SHA256");v.update(`${parts[0]}.${parts[1]}`);v.end();
 if(!v.verify(new X509Certificate(pem).publicKey,Buffer.from(parts[2],"base64url")))throw new Error("Google sign in signature did not verify.");
 return validateFirebaseClaims(payload,config.projectId);
}
