import { Injectable } from '@angular/core';
import { inspectImageQuality, ImageQuality, QUALITY_VERSION } from './image-quality';

export const DEEPAI_UPLOAD = 'https://api.deepai.org/ai-image-detector-upload';
export const DEEPAI_QUERY = 'https://api.deepai.org/ai-image-detector-query';
export type ScreeningStatus = 'pending' | 'passed' | 'rejected' | 'inconclusive' | 'unavailable' | 'invalid' | 'quality_review';
export interface ScreeningResult { status: ScreeningStatus; digest: string; detectionId: string | null; aiScore: number | null; confidence: number | null; quality?: ImageQuality; }
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Json : {};
const percent = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
export function finalResult(body: unknown, current: ScreeningResult): ScreeningResult | null {
  const response = obj(body), details = obj(response['result_details']);
  const status = String(response['status'] ?? '').toLowerCase();
  if (details['is_valid'] === false) return { ...current, status: 'invalid' };
  if (['pending', 'analyzing', 'queued', 'processing', 'running'].includes(status)) return null;
  if (status !== 'done') return { ...current, status: 'unavailable' };
  const label = typeof details['final_result'] === 'string' ? details['final_result'].trim().toLowerCase().replace(/[_-]/g, ' ').replace(/\s+/g, ' ') : '';
  const aiScore = percent(response['result']), confidence = percent(details['final_label_confidence']);
  const valid = details['is_valid'] === true && !details['error_message'];
  const decision = valid && label === 'real' && aiScore !== null && confidence !== null ? 'passed' :
    valid && ['ai','ai generated','fake','synthetic','ai generated image'].includes(label) ? 'rejected' : 'inconclusive';
  return { ...current, status: decision, aiScore, confidence };
}
export function screeningPassed(r: ScreeningResult | undefined): boolean {
  return r?.status === 'passed' && /^[a-f0-9]{64}$/.test(r.digest) && !!r.detectionId && percent(r.aiScore) !== null && percent(r.confidence) !== null;
}
export function screeningReviewable(r: ScreeningResult | undefined): boolean {
  return !!r && /^[a-f0-9]{64}$/.test(r.digest) && ['quality_review','rejected','inconclusive','unavailable'].includes(r.status);
}
export function screeningLabel(r: ScreeningResult | undefined): string {
  switch (r?.status) {
    case 'passed': return 'Screening passed';
    case 'quality_review': return 'Photo too dark or blurry — retake or review';
    case 'rejected': return 'Likely AI-generated';
    case 'invalid': return 'Invalid image';
    case 'inconclusive': return 'Inconclusive';
    case 'unavailable': return 'Verification unavailable — retry';
    default: return 'Awaiting verification';
  }
}
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve,reject) => {
    if(signal.aborted){reject(new DOMException('Cancelled','AbortError'));return;}
    const abort=()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'));};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}
/** Same provider protocol as Mobile Reporter; browser feedback only, not trusted API evidence. */
@Injectable({providedIn:'root'})
export class DeepAIImageScreeningService {
  private retryAt=0;
  async scan(file: File, signal: AbortSignal, previous?: ScreeningResult): Promise<ScreeningResult> {
    const controller=new AbortController(), cancel=()=>controller.abort();
    signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
    const timer=setTimeout(cancel,30000),active=controller.signal;
    let current: ScreeningResult={status:'pending',digest:'',detectionId:null,aiScore:null,confidence:null};
    const request=async(url:string,body:FormData|string)=>{
      active.throwIfAborted();
      if(Date.now()<this.retryAt)throw Error('Rate limited');
      const res=await fetch(url,{method:'POST',body,signal:active,credentials:'omit',redirect:'error',headers:typeof body==='string'?{'Accept':'application/json','Content-Type':'application/json'}:{Accept:'application/json'}});
      if(res.status===429){
        const h=res.headers.get('Retry-After'),n=h===null||h===''?NaN:Number(h),t=Number.isFinite(n)?Date.now()+Math.max(n,0)*1000:Date.parse(h??'');
        this.retryAt=Math.max(Date.now()+1000,Number.isFinite(t)?t:Date.now()+30000);
      }
      if(!res.ok)throw Error('Verification unavailable');
      return obj(await res.json());
    };
    try{
      const bytes=await file.arrayBuffer();
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      current.digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
      active.throwIfAborted();
      try { current.quality=await inspectImageQuality(file,active); }
      catch { if(active.aborted)throw Error('Cancelled');return {...current,status:'invalid'}; }
      if(current.quality.status!=='PASS')return {...current,status:'quality_review'};
      if(previous?.digest===current.digest&&previous.quality?.version===QUALITY_VERSION&&previous.quality.status==='PASS'&&screeningPassed(previous))return previous;
      if(previous?.digest===current.digest&&['pending','unavailable'].includes(previous.status))current.detectionId=previous.detectionId;
      if(!current.detectionId){
        const form=new FormData();form.append('image',file,'completion-photo.'+(file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg'));
        for(const flag of ['generate_preview','generate_analysis_details','generate_heatmap'])form.append(flag,'false');
        const upload=await request(DEEPAI_UPLOAD,form),id=upload['id'];
        if(typeof id!=='string'||!id.trim()||id.length>256)throw Error('Missing detector ID');
        current.detectionId=id;
      }
      while(!active.aborted){
        const response=await request(DEEPAI_QUERY,JSON.stringify({id:current.detectionId}));
        if(response['id']!==current.detectionId)throw Error('Unexpected detector ID');
        const result=finalResult(response,current);
        if(result)return result;
        await wait(1000,active);
      }
    }catch{ /* failure is never a pass */ }
    finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
    return {...current,status:'unavailable'};
  }
}
