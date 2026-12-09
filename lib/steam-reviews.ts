export function reviewSummaryURL(appid:number):string {
 if(!Number.isInteger(appid)||appid<=0)throw new Error('无效Steam AppID');
 const input={appid,languages:['all'],display_language:'english',filter:1,review_type:0,purchase_type:1,num_per_page:1,cursor:'*',filter_offtopic_activity:true};
 return 'https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?'+new URLSearchParams({input_json:JSON.stringify(input)}).toString();
}
type ReviewFields={review_summary?:{total_reviews?:number;total_positive?:number;total_negative?:number;scope?:string;fetched_at_utc?:string}|null;positive_pct?:number|null;review_status?:string;review_attempt?:{status?:string;fetched_at_utc?:string;error?:string}};
export function hasExactReviews(p:ReviewFields):boolean {
 const r=p.review_summary,n=r?.total_reviews,a=r?.total_positive,b=r?.total_negative;
 return r?.scope==='store_page_all_reviews'&&typeof n==='number'&&typeof a==='number'&&typeof b==='number'&&[n,a,b].every(v=>Number.isInteger(v)&&v>=0)&&a+b===n;
}
export function mergeReviews(old:ReviewFields,incoming:ReviewFields):ReviewFields {
 const fields:ReviewFields={review_summary:old.review_summary,positive_pct:old.positive_pct,review_status:old.review_status,review_attempt:old.review_attempt};
 const oldTime=Date.parse(old.review_summary?.fetched_at_utc||'')||0,newTime=Date.parse(incoming.review_summary?.fetched_at_utc||'')||0;
 const accept=hasExactReviews(incoming)?(!hasExactReviews(old)||newTime>=oldTime):(!hasExactReviews(old)&&!!incoming.review_summary&&newTime>=oldTime&&incoming.review_attempt?.status!=='failed');
 if(accept)for(const k of ['review_summary','positive_pct','review_status'] as const)if(incoming[k]!==undefined)Object.assign(fields,{[k]:incoming[k]});
 if(incoming.review_attempt&&(Date.parse(incoming.review_attempt.fetched_at_utc||'')||0)>=(Date.parse(old.review_attempt?.fetched_at_utc||'')||0))fields.review_attempt=incoming.review_attempt;
 return fields;
}
type QuerySummary={total_reviews?:number;total_positive?:number;total_negative?:number;review_score_desc?:string};
type SteamReviewResponse={success?:number;query_summary?:QuerySummary;response?:{query_summary?:QuerySummary}};
export function parseReviewSummary(payload:SteamReviewResponse,sourceURL:string) {
 const r=(payload?.response||payload)?.query_summary;
 if(!r||(payload?.success!==undefined&&payload.success!==1))throw new Error('Steam评价摘要读取失败');
 const {total_reviews,total_positive,total_negative}=r;
 if(typeof total_reviews!=='number'||typeof total_positive!=='number'||typeof total_negative!=='number')throw new Error('Steam评价数量缺失');
 if([total_reviews,total_positive,total_negative].some(n=>!Number.isInteger(n)||n<0)||total_positive+total_negative!==total_reviews)throw new Error('Steam评价数量缺失或不一致');
 return {
  review_summary:{total_reviews,total_positive,total_negative,review_score_desc:r.review_score_desc||'',scope:'store_page_all_reviews',language:'all',purchase_type:'all',review_type:'all',filter_offtopic_activity:1,api:'IUserReviewsService.GetAppReviews.v1',source_url:sourceURL,fetched_at_utc:new Date().toISOString()},
  positive_pct:total_reviews?Math.round(total_positive/total_reviews*1000)/10:null,
  review_status:total_reviews?'scored':'no_user_reviews',
 };
}
