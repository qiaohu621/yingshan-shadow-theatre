// Port of td/combat_engine.py: a continuous, single-hand land duel.
const HOME = { lushu: .29, kui: .79 };
const FINGERS = ['index','middle','ring','pinky'];
const clamp = (v,a=0,b=1) => Math.max(a,Math.min(b,v));
const ease = v => { v=clamp(v); return v*v*(3-2*v); };
export class LandDuel {
  constructor(role,now=0) { this.select(role,now); }
  select(role,now=0) {
    if (!['lushu','kui'].includes(role)) throw new Error('Invalid land role');
    this.role=role;this.enemy=role==='lushu'?'kui':'lushu';
    this.phase='arrival';this.now=this.since=this.last=now/1000;
    this.x={...HOME};this.hp={lushu:5,kui:5};this.hurtUntil={lushu:-100,kui:-100};
    this.jumpAt=this.attackAt=-100;this.attackHit=false;this.ai='idle';this.aiSince=this.now;this.aiNext=this.now+5;
    this.aiFrom=this.aiTarget=HOME[this.enemy];this.aiHit=false;this.baseline=null;this.calibrateSince=null;this.neutralX=.5;
    this.lastInput=this.now;this.attackArmed=this.jumpArmed=false;this.filtered={x:.5,y:.5,index:0,middle:0,ring:0,pinky:0};
    this.attackCount=this.jumpCount=this.dodgeCount=this.hitCount=0;this.events=[];this.message='';this.messageUntil=-100;
    this.walkClock=0;this.speed=0;this.previousHeight=0;this.present=false;this.winner=null;
  }
  event(kind,actor) { this.events.push({kind,actor,at:this.now,x:this.x[actor]}); }
  say(key,duration=1.15) { this.message=key;this.messageUntil=this.now+duration; }
  attack() {
    if(this.phase!=='fight'||this.now-this.attackAt<.85||this.now<this.hurtUntil[this.role])return false;
    this.attackAt=this.now;this.attackHit=false;this.attackArmed=false;this.attackCount++;return true;
  }
  jump() {
    if(this.phase!=='fight'||this.now-this.jumpAt<1.18)return false;
    this.jumpAt=this.now;this.jumpArmed=false;this.jumpCount++;return true;
  }
  damage(actor) {
    if(this.phase!=='fight'||this.now<this.hurtUntil[actor])return false;
    this.hp[actor]=Math.max(0,this.hp[actor]-1);this.hurtUntil[actor]=this.now+.85;this.hitCount++;this.event('hit',actor);
    this.say(actor===this.role?'battleHurt':'battleHit');
    if(actor===this.enemy){this.ai='stunned';this.aiSince=this.now;this.aiFrom=this.x[this.enemy];}
    if(this.hp[actor]===0){this.phase='result';this.since=this.now;this.winner=actor===this.role?this.enemy:this.role;}
    return true;
  }
  jumpHeight() { const p=(this.now-this.jumpAt)/1.05;return p>0&&p<1?.18*4*p*(1-p):0; }
  updateAI(engaged) {
    const now=this.now;
    if(!engaged){
      if(['windup','charge'].includes(this.ai)){this.ai='return';this.aiSince=now;this.aiFrom=this.x[this.enemy];}
      this.aiNext=Math.max(this.aiNext,now+1.4);
    }
    const age=now-this.aiSince;
    if(this.ai==='idle'&&engaged&&now>=this.aiNext){
      this.ai='windup';this.aiSince=now;this.aiFrom=this.x[this.enemy];
      const toward=this.x[this.role]>this.aiFrom?1:-1;
      this.aiTarget=clamp(this.x[this.role]-toward*.19,.20,.83);this.aiHit=false;
    }else if(this.ai==='windup'&&age>=1.05){this.ai='charge';this.aiSince=now;}
    else if(this.ai==='charge'){
      this.x[this.enemy]=this.aiFrom+(this.aiTarget-this.aiFrom)*ease(age/.70);
      if(age>=.70){this.ai='recover';this.aiSince=now;this.event('water',this.enemy);}
    }else if(this.ai==='recover'&&age>=1.25){this.ai='return';this.aiSince=now;this.aiFrom=this.x[this.enemy];}
    else if(this.ai==='stunned'&&age>=.75){this.ai='return';this.aiSince=now;this.aiFrom=this.x[this.enemy];}
    else if(this.ai==='return'){
      this.x[this.enemy]=this.aiFrom+(HOME[this.enemy]-this.aiFrom)*ease(age/1.05);
      if(age>=1.05){this.ai='idle';this.aiSince=now;this.aiNext=now+1.3;}
    }
  }
  step(nowMs,hand=null) {
    const now=nowMs/1000,dt=clamp(now-this.last,0,.10);this.last=this.now=now;this.present=!!hand;
    this.events=this.events.filter(e=>now-e.at<1.35);
    if(hand){
      this.lastInput=now;
      const gain=1-Math.exp(-dt/.10);
      for(const k of Object.keys(this.filtered))this.filtered[k]+=(clamp(hand[k]??(k==='x'||k==='y'?.5:0))-this.filtered[k])*gain;
      if(this.calibrateSince===null){this.calibrateSince=now;this.baseline=this.filtered.y;this.neutralX=this.filtered.x;}
      if(now-this.calibrateSince<.65){this.baseline=this.filtered.y;this.neutralX=this.filtered.x;}
    }else{
      this.calibrateSince=this.baseline=null;this.attackArmed=this.jumpArmed=false;this.attackAt=-100;
      for(const k of FINGERS)this.filtered[k]*=Math.exp(-dt/.18);
    }
    if(this.phase==='arrival'&&now-this.since>=2.55){this.phase='ready';this.since=now;}
    if(this.phase==='ready'&&now-this.since>=.8&&hand){this.phase='fight';this.since=now;this.aiNext=now+1.8;}
    if(['ready','fight'].includes(this.phase)){
      const old=this.x[this.role],enemy=this.x[this.enemy];
      if(hand){const target=clamp(HOME[this.role]+(this.filtered.x-this.neutralX)*.9,.20,.83);this.x[this.role]+=(target-old)*(1-Math.exp(-dt/.12));}
      else this.x[this.role]+=(HOME[this.role]-old)*(1-Math.exp(-dt/.65));
      const moved=this.x[this.role];
      if(old<enemy&&moved>old)this.x[this.role]=Math.min(moved,Math.max(old,enemy-.30));
      else if(old>enemy&&moved<old)this.x[this.role]=Math.max(moved,Math.min(old,enemy+.30));
      this.speed=Math.abs(this.x[this.role]-old)/Math.max(dt,.001);this.walkClock+=dt*(7+25*Math.min(this.speed,.3));
      if(this.phase==='fight'){
        if(hand&&now-this.calibrateSince>=.8){
          const raised=this.baseline-this.filtered.y;
          if(raised<.030)this.jumpArmed=true;
          if(this.filtered.index<.28)this.attackArmed=true;
          if(this.jumpArmed&&raised>=.080)this.jump();
          if(this.attackArmed&&this.filtered.index>=.68)this.attack();
        }
        this.updateAI(!!hand);
        const height=this.jumpHeight();if(this.previousHeight>0&&height===0)this.event('water',this.role);this.previousHeight=height;
        const attackAge=now-this.attackAt;
        if(hand&&attackAge>=.17&&attackAge<=.39&&!this.attackHit){
          this.attackHit=true;
          if(Math.abs(this.x[this.role]-this.x[this.enemy])<=.34)this.damage(this.enemy);
          else this.say('battleNear');
        }
        if(this.role==='kui'&&attackAge>=.44&&attackAge<.58&&this.stompAt!==this.attackAt){this.stompAt=this.attackAt;this.event('water','kui');}
        if(this.phase==='fight'&&this.ai==='charge'&&Math.abs(this.x[this.role]-this.x[this.enemy])<=.25&&!this.aiHit){
          this.aiHit=true;
          if(height>.065){this.dodgeCount++;this.say('battleDodge');this.event('dodge',this.role);}
          else this.damage(this.role);
        }
      }
    }
    return this.state();
  }
  visual(actor) {
    const now=this.now,lead=actor===this.role,attackAge=now-this.attackAt,aiAge=now-this.aiSince;
    let x=this.x[actor],height=lead?this.jumpHeight():0,turn=0;
    const walking=actor==='lushu'?(lead?Math.min(.40,this.speed*1.3):this.ai==='charge'?.65:['return','stunned'].includes(this.ai)?.2:0):0;
    const bends=Object.fromEntries(FINGERS.map((f,i)=>[f,walking*(.5+.5*Math.sin(this.walkClock+(i%2?Math.PI:0)))]));
    if(lead&&this.present&&actor==='lushu')for(const f of FINGERS)bends[f]=Math.max(bends[f],this.filtered[f]*.55);
    if(actor==='kui'&&lead&&this.present)turn=this.filtered.index*15;
    if(lead&&attackAge>=0&&attackAge<.58){
      const pulse=Math.sin(Math.PI*attackAge/.58),toward=this.x[this.enemy]>x?1:-1;x+=toward*.042*pulse;
      if(actor==='lushu'){height+=.028*pulse;Object.assign(bends,{index:.96*pulse,middle:.72*pulse,ring:.44*pulse,pinky:.34*pulse});}
      else{const stomp=ease(attackAge/.21)*(1-ease((attackAge-.21)/.19));turn=40*stomp;height+=.058*stomp;}
    }
    if(!lead&&actor==='kui'){
      if(this.ai==='windup'){turn=25*ease(aiAge/.9);height=.025*ease(aiAge/.9);}
      if(this.ai==='charge')height=.045*Math.sin(Math.PI*clamp(aiAge/.70));
    }
    const hurt=this.hurtUntil[actor]-now;
    if(hurt>0){const away=this.x[actor]>=this.x[lead?this.enemy:this.role]?1:-1;x+=away*.026*Math.sin(Math.PI*clamp((.85-hurt)/.34));}
    const loser=this.phase==='result'&&actor!==this.winner,resultAge=now-this.since;
    return {x:x*1280,height:height*720,legAngle:-turn,...bends,
      face:actor==='lushu'?(this.x.lushu<=this.x.kui?1:-1):(this.x.kui>=this.x.lushu?1:-1),
      pitch:loser?18*ease(resultAge/.8):0,alpha:loser?1-.42*ease(resultAge/1.4):hurt>0?.72+.28*Math.cos(hurt*45):1,
      lower:loser?22*ease(resultAge/.8):0};
  }
  state() {
    const calibrated=this.present&&this.calibrateSince!==null&&this.now-this.calibrateSince>=.8;
    let instruction=!this.present?'raise':!calibrated?'battleSteady':
      ['windup','charge'].includes(this.ai)?'battleWarn':['recover','stunned'].includes(this.ai)?'battleCounter':
      Math.abs(this.x[this.role]-this.x[this.enemy])>.34?'battleApproach':this.attackArmed?'battleAttack':'open';
    if(this.phase==='fight'&&this.present&&this.now<this.messageUntil)instruction=this.message;
    const chapter=this.phase==='result'?'battleQuiet':this.phase!=='fight'?'battleArrival':
      Math.min(this.hp.lushu,this.hp.kui)<=2?'battleFinal':this.hitCount>=2?'battleClash':'battleProbe';
    return {phase:this.phase,role:this.role,enemy:this.enemy,ai:this.ai,hp:{...this.hp},x:{...this.x},instruction,chapter,
      windup:this.ai==='windup'?clamp((this.now-this.aiSince)/1.05):0,chargeTarget:this.aiTarget,events:this.events,
      attackCount:this.attackCount,jumpCount:this.jumpCount,dodgeCount:this.dodgeCount,hitCount:this.hitCount,
      winner:this.winner,resultAge:this.phase==='result'?this.now-this.since:0,calibrated};
  }
}
