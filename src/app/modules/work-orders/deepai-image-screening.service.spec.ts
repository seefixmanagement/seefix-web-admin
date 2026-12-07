import { finalResult, screeningPassed, screeningReviewable, ScreeningResult } from './deepai-image-screening.service';
const initial: ScreeningResult={status:'pending',digest:'a'.repeat(64),detectionId:'fixture',aiScore:null,confidence:null};
describe('DeepAI completion screening parity',()=>{
  it('matches Mobile real/pending/synthetic/invalid/inconclusive semantics',()=>{
    const result=(label:string,details:Record<string,unknown>={})=>finalResult({status:'done',result:10,result_details:{is_valid:true,final_result:label,final_label_confidence:90,...details}},initial);
    expect(screeningPassed(result('Real')??undefined)).toBe(true);
    expect(result('AI-generated')?.status).toBe('rejected');
    expect(result('Real',{is_valid:false})?.status).toBe('invalid');
    expect(result('Real',{final_label_confidence:null})?.status).toBe('inconclusive');
    expect(result('Unknown')?.status).toBe('inconclusive');
    expect(finalResult({status:'pending'},initial)).toBeNull();
    expect(screeningPassed({...initial,status:'passed'})).toBe(false);
  });
});

 describe('human-only review',()=>{it('never treats unverified evidence as a pass',()=>{const r={...initial,status:'quality_review' as const};expect(screeningReviewable(r)).toBe(true);expect(screeningPassed(r)).toBe(false);expect(screeningReviewable({...initial,status:'invalid'})).toBe(false);});});
