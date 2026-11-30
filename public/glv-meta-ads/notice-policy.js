(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MadNoticePolicy=api;})(globalThis,function(){
 'use strict';
 // Exact, audited methodology only. Never demote arbitrary reader warnings,
 // partial coverage, failed lookups, stale sources or mixed generations.
 const methodology=[
  'TUC/CZSK only; TGLV is not part of the Promo dataset',
  'Daily-derived totals from cached observations; period unique reach and frequency are unavailable. Missing days are not zero.',
  'Daily-derived totals from cached observations; period unique reach and frequency are unavailable.'
 ];
 function freshness(text,sources=[],now=Date.now()){
  let remaining=String(text||'');
  const notes=[...methodology,
   'Daily-derived totals from cached observations; period unique reach and frequency are unavailable for projected accounts. Missing days are not zero.',
   'Daily-derived totals from cached observations; period unique reach and frequency are unavailable. No missing days inferred as zero.'
  ];
  const valid=sources.filter(Boolean);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const previous=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  const fresh=t=>Number.isFinite(Date.parse(t))&&now-Date.parse(t)>=0&&now-Date.parse(t)<=25*3600000;
  const expected=s=>{
   if(s.date_policy!=='account-isolated'||!['All','TGLV'].includes(s.account_filter)||!fresh(s.generated_at)||s.omitted_accounts?.length)return false;
   const range=s.requested_range||s.range;
   if(!range||range.until!==today||s.range?.since!==range.since||s.range?.until!==range.until)return false;
   const coverage=s.account_coverage||[],la=coverage.find(c=>c.account_id==='1021777267558882');
   if(!la||!la.partial||la.missing||!fresh(la.generated_at)||la.range?.since!==range.since||![previous,today].includes(la.range?.until)||la.complete_through!==previous)return false;
   if(s.account_filter==='All'){
    const tuc=coverage.find(c=>c.account_id==='359758259164738');
    if(!tuc||tuc.partial||tuc.missing||!fresh(tuc.generated_at)||tuc.range?.since!==range.since||tuc.range?.until!==today||tuc.complete_through!==today)return false;
   }
   return true;
  };
  if(valid.length&&valid.every(expected)){
   const full=r=>`${r.since} → ${r.until}`,stamp=t=>new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC';
   for(const s of valid){const c=s.account_coverage.find(c=>c.account_id==='1021777267558882');
    notes.push(`TGLV: partial for ${full(s.range)}; available ${full(c.range)}, complete through ${c.complete_through}; source ${stamp(c.generated_at)}. Missing days are not zero.`,`Last refreshed ${stamp(s.generated_at)}; newer data pending.`);
   }
   notes.push('Some days in this range are not refreshed yet.','Account coverage is partial, missing or retained at its actual range; no missing days have been zero-filled.');
  }
  // Longest first: shorter methodology must not leave a false error suffix.
  for(const note of notes.sort((a,b)=>b.length-a.length))remaining=remaining.split(note).join('');
  return remaining.trim()?'critical':'info';
 }
 function naming(warnings){return warnings.every(text=>/^(TUC|TGLV): campaign prefix mismatch; retained under account \d+$/.test(text))?'info':'critical';}
 return {freshness,naming};
});
