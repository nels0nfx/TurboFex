require('./_setup');
const baileys = require('../core/baileys'); const store = require('../whatsapp/store'); const handler = require('../whatsapp/handler'); const i18n = require('../core/i18n');
baileys.setForTests({});
const fs=require('fs'),path=require('path');
const names=[];for(const f of fs.readdirSync('commands').filter(x=>x.endsWith('.js'))){const m=require('../commands/'+f);for(const c of (Array.isArray(m)?m:m.commands?m.commands:[m]))if(c&&c.name&&!/^(restart|update|leave|leaveall|kickall|broadcast|dmall|sessionclean|relink|resetsettings|autoupdate)$/.test(c.name))names.push(c.name);}
const OWNER='27800000001@s.whatsapp.net',BOT='27899999999@s.whatsapp.net',G='120363000000000174@g.us',M='27811111111@s.whatsapp.net';
const sock={user:{id:'27899999999:1@s.whatsapp.net'},sendMessage:async()=>({key:{id:'k'}}),groupMetadata:async(j)=>({id:j,subject:'G',participants:[{id:OWNER,admin:'admin'},{id:BOT,admin:'admin'},{id:M}]}),groupFetchAllParticipating:async()=>({}),sendPresenceUpdate:async()=>{},presenceSubscribe:async()=>{},readMessages:async()=>{},updateProfileStatus:async()=>{}};
const code=process.argv[2]||'fr';store.setAuto('language',code);store.setCmdReact('off');store.setMode('public');
let n=0;
(async()=>{for(const nm of names){for(const [j,p] of [[OWNER,null],[G,OWNER]]){const m={key:{remoteJid:j,id:'S'+(++n),fromMe:false,...(p?{participant:p}:{})},message:{conversation:'.'+nm},messageTimestamp:Math.floor(Date.now()/1000)};
 await Promise.race([handler.handleMessage(sock,m).then(()=>handler.idle()),new Promise(r=>setTimeout(r,800))]);}}
 const miss=i18n.missing(code);fs.writeFileSync('/tmp/miss-'+code+'.json',JSON.stringify(miss,null,0));console.log(code,miss.length);process.exit(0)})();
