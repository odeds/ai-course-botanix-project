import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { LLMProvider, Generation } from './provider.js';
import type { ExtractionPrompt } from './prompt.js';

// Cache provider output before application validation, including rejected shapes.
const CachedSchema=z.strictObject({output:z.unknown(),promptVersion:z.string().optional(),model:z.string().min(1),usage:z.object({inputTokens:z.number().int().nonnegative(),outputTokens:z.number().int().nonnegative(),totalTokens:z.number().int().nonnegative()}).nullable()});
export function cacheKey(prompt:ExtractionPrompt, fingerprint:string, registryVersion:string, reviewsVersion:string) {
  return createHash('sha256').update(JSON.stringify(['extraction-cache-v1',fingerprint,registryVersion,reviewsVersion,prompt])).digest('hex');
}
export function cachedProvider(provider:LLMProvider, directory:string, fingerprint:string, registryVersion:string,reviewsVersion:string,refresh=false):LLMProvider {
  return {async generate(prompt):Promise<Generation>{
    const key=cacheKey(prompt,fingerprint,registryVersion,reviewsVersion);
    const path=join(directory,key+'.json');
    if(!refresh) {
      try {return CachedSchema.parse(JSON.parse(await readFile(path,'utf8')));}
      catch(error) {if((error as NodeJS.ErrnoException).code!=='ENOENT') throw new Error('Invalid extraction cache; use --refresh');}
    }
    const result=CachedSchema.parse(await provider.generate(prompt));
    await mkdir(directory,{recursive:true,mode:0o700});
    const tmp=path+'.'+randomUUID()+'.tmp';
    try {await writeFile(tmp,JSON.stringify(result),{mode:0o600,flag:'wx'});await rename(tmp,path);}
    finally {await rm(tmp,{force:true});}
    return result;
  }};
}
