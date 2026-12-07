import { Injectable, inject } from '@angular/core';
import { firstValueFrom, fromEvent, takeUntil } from 'rxjs';
import { ApiService } from '@app/core/http/api.service';
import { DirectUploadService } from '@app/core/http/direct-upload.service';
import { AppError } from '@app/core/http/app-error';
import { inspectImageQuality, ImageQuality, QUALITY_VERSION } from './image-quality';

export type ScreeningStatus = 'pending' | 'passed' | 'rejected' | 'inconclusive' | 'unavailable' | 'invalid' | 'quality_review';
export interface ScreeningResult {
  status: ScreeningStatus; digest: string; workOrderId: string; publicId?: string;
  version?: string; aiScore?: number | null; quality?: ImageQuality;
}
export interface ScreeningResponse {
  advisoryOnly: boolean;
  screening: { sha256: string; status: string; version: string; score: number | null; quality?: ImageQuality };
}
const validDigest=(v:string)=>/^[a-f0-9]{64}$/.test(v);
const validScore=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
export function interpretScreening(body: ScreeningResponse, current: ScreeningResult): ScreeningResult {
  const result=body?.screening;
  if(body?.advisoryOnly!==true||!result||result.sha256!==current.digest||typeof result.version!=='string'||!result.version.trim())return {...current,status:'unavailable'};
  const quality=result.quality;
  const qualityOk=quality?.version===QUALITY_VERSION&&quality.status==='PASS';
  const status:ScreeningStatus=result.status==='PASS'&&qualityOk&&validScore(result.score)?'passed':
    result.status==='INCONCLUSIVE'&&quality?.version===QUALITY_VERSION&&quality.status==='REVIEW'?'quality_review':
    result.status==='SUSPECTED_SYNTHETIC'?'rejected':result.status==='INCONCLUSIVE'?'inconclusive':'unavailable';
  return {...current,status,version:result.version,aiScore:validScore(result.score)?result.score:null,quality:quality??current.quality};
}
export function screeningPassed(r: ScreeningResult | undefined): boolean {
  return r?.status==='passed'&&validDigest(r.digest)&&!!r.publicId&&!!r.workOrderId&&!!r.version&&r.quality?.version===QUALITY_VERSION&&r.quality.status==='PASS'&&validScore(r.aiScore);
}
export function screeningReviewable(r: ScreeningResult | undefined): boolean {
  return !!r&&validDigest(r.digest)&&['quality_review','rejected','inconclusive','unavailable'].includes(r.status);
}
export function screeningLabel(r: ScreeningResult | undefined): string {
  switch(r?.status){
    case 'passed':return 'Screening passed';
    case 'quality_review':return 'Photo too dark or blurry — retake or review';
    case 'rejected':return 'Likely AI-generated';
    case 'invalid':return 'Invalid image';
    case 'inconclusive':return 'Inconclusive';
    case 'unavailable':return 'Verification unavailable — retry';
    default:return 'Awaiting verification';
  }
}
/** Authenticated SEEFIX API only. No provider URL, credentials, polling or protocol in the browser. */
@Injectable({providedIn:'root'})
export class CompletionImageScreeningService {
  private readonly api=inject(ApiService);
  private readonly uploads=inject(DirectUploadService);
  protected inspectQuality(file:File,signal:AbortSignal){return inspectImageQuality(file,signal);}
  async scan(workOrderId:string,file:File,signal:AbortSignal,previous?:ScreeningResult):Promise<ScreeningResult>{
    let current:ScreeningResult={status:'pending',digest:'',workOrderId};
    try{
      signal.throwIfAborted();
      const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      current.digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
      signal.throwIfAborted();
      try{current.quality=await this.inspectQuality(file,signal);}
      catch{signal.throwIfAborted();return {...current,status:'invalid'};}
      signal.throwIfAborted();
      if(current.quality.status!=='PASS')return {...current,status:'quality_review'};
      if(previous?.workOrderId===workOrderId&&previous.digest===current.digest&&previous.publicId){
        if(screeningPassed(previous))return previous;
        current.publicId=previous.publicId;
      }
      if(!current.publicId){
        const uploaded=await firstValueFrom(this.uploads.upload('completion-image',[file]).pipe(takeUntil(fromEvent(signal,'abort'))));
        signal.throwIfAborted();
        current.publicId=uploaded[0]?.publicId;
        if(!current.publicId||uploaded[0].resourceType!=='image')throw Error('Missing image reference');
      }
      const response=await firstValueFrom(this.api.post<ScreeningResponse>(
        `/api/work-orders/${encodeURIComponent(workOrderId)}/completion-screening`,
        {publicId:current.publicId,sha256:current.digest,approvedImageTransfer:true},
        {timeoutMs:55000}
      ).pipe(takeUntil(fromEvent(signal,'abort'))));
      return interpretScreening(response,current);
    }catch(e){
      if(e instanceof AppError){
        if(['UPLOAD_NOT_FOUND','UPLOAD_ALREADY_USED'].includes(e.code??''))delete current.publicId;
        if(['IMAGE_DIGEST_MISMATCH','INVALID_IMAGE_QUALITY','UNSUPPORTED_IMAGE_TYPE','FILE_TOO_LARGE'].includes(e.code??''))return {...current,status:'invalid'};
      }
      return {...current,status:'unavailable'};
    }
  }
}
