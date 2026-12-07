import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DirectUploadService } from '@app/core/http/direct-upload.service';
import { CompletionImageScreeningService, ScreeningResult, interpretScreening, screeningPassed, screeningReviewable } from './completion-image-screening.service';
import { ImageQuality } from './image-quality';
const quality:ImageQuality={version:'quality-v1',status:'PASS',brightness:140,sharpness:500,reasons:[]};
const initial:ScreeningResult={status:'pending',digest:'a'.repeat(64),workOrderId:'wo1',publicId:'owned/fixture',quality};
const body={advisoryOnly:true,screening:{sha256:initial.digest,status:'PASS',version:'server-adapter',score:0.1,quality}};
describe('SEEFIX completion screening contract',()=>{
  it('never passes mismatched or malformed responses and preserves review-only outcomes',()=>{
    expect(screeningPassed(interpretScreening(body,initial))).toBe(true);
    expect(screeningPassed(interpretScreening({...body,advisoryOnly:false},initial))).toBe(false);
    expect(screeningPassed(interpretScreening({...body,screening:{...body.screening,sha256:'b'.repeat(64)}},initial))).toBe(false);
    expect(screeningPassed(interpretScreening({...body,screening:{...body.screening,score:null}},initial))).toBe(false);
    const rejected=interpretScreening({...body,screening:{...body.screening,status:'SUSPECTED_SYNTHETIC'}},initial);
    expect(screeningPassed(rejected)).toBe(false);expect(screeningReviewable(rejected)).toBe(true);
    expect(screeningReviewable({...initial,status:'invalid'})).toBe(false);
  });
});
class TestScreening extends CompletionImageScreeningService {
  quality=quality;
  protected override async inspectQuality():Promise<ImageQuality>{return this.quality;}
}
describe('authenticated server screening request',()=>{
  it('uploads once, posts only a reference and digest to SEEFIX, and retries the same original',async()=>{
    const upload=vi.fn(()=>of([{publicId:'owned/fixture',resourceType:'image'}]));
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:DirectUploadService,useValue:{upload}},{provide:CompletionImageScreeningService,useClass:TestScreening}]});
    const service=TestBed.inject(CompletionImageScreeningService);
    const http=TestBed.inject(HttpTestingController);
    const file=new File(['original bytes'],'fixture.jpg',{type:'image/jpeg'});
    const signal=new AbortController().signal;
    const scan=service.scan('wo1',file,signal);
    let requests:ReturnType<typeof http.match>=[];
    await vi.waitFor(()=>{requests=http.match(r=>r.url.endsWith('/api/work-orders/wo1/completion-screening'));expect(requests).toHaveLength(1);});
    const req=requests[0];
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({publicId:'owned/fixture',approvedImageTransfer:true});
    const digest=req.request.body.sha256;expect(digest).toMatch(/^[a-f0-9]{64}$/);
    req.flush({screening:{...body.screening,sha256:digest,status:'UNAVAILABLE'},advisoryOnly:true});
    const failed=await scan;expect(failed.status).toBe('unavailable');
    const retry=service.scan('wo1',file,signal,failed);
    await vi.waitFor(()=>{requests=http.match(r=>r.url.endsWith('/api/work-orders/wo1/completion-screening'));expect(requests).toHaveLength(1);});
    requests[0].flush({screening:{...body.screening,sha256:digest},advisoryOnly:true});
    expect(screeningPassed(await retry)).toBe(true);expect(upload).toHaveBeenCalledTimes(1);http.verify();
  });
  it('does not upload locally poor-quality images',async()=>{
    const upload=vi.fn();
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:DirectUploadService,useValue:{upload}},{provide:CompletionImageScreeningService,useClass:TestScreening}]});
    const service=TestBed.inject(CompletionImageScreeningService) as TestScreening;
    service.quality={...quality,status:'REVIEW',reasons:['TOO_DARK']};
    const result=await service.scan('wo1',new File(['dark'],'dark.jpg',{type:'image/jpeg'}),new AbortController().signal);
    expect(result.status).toBe('quality_review');expect(upload).not.toHaveBeenCalled();TestBed.inject(HttpTestingController).verify();
  });
});
