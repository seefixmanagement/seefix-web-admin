import {measureQuality} from './image-quality';
describe('local quality metrics',()=>{
 function pixels(kind:'detail'|'dark'|'flat'){
  const a=new Uint8ClampedArray(96*96*4);for(let y=0;y<96;y++)for(let x=0;x<96;x++){const v=kind==='dark'?8:kind==='flat'?140:((Math.floor(x/4)+Math.floor(y/4))%2?210:90);a.set([v,v,v,255],(y*96+x)*4);}return a;
 }
 it('flags dark and flat images, but keeps detailed fixture',()=>{expect(measureQuality(pixels('detail'),96,96).status).toBe('PASS');expect(measureQuality(pixels('dark'),96,96).reasons).toContain('TOO_DARK');expect(measureQuality(pixels('flat'),96,96).reasons).toContain('TOO_BLURRY');});
});
