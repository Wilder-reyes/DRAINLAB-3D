import {runTrial,type Input} from './coupled-lab.mjs';
self.onmessage=(e:MessageEvent<Input>)=>{try{self.postMessage({ok:true,result:runTrial(e.data)});}catch(error){self.postMessage({ok:false,error:error instanceof Error?error.message:String(error)});}};
