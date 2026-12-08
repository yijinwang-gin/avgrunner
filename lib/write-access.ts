import {env} from 'cloudflare:workers';
// Sites dispatch supplies verified identity headers; public viewers have none.
export function canWrite(request:Request):boolean {
 const config=env as unknown as {ATLAS_OWNER_USER_ID?:string;ATLAS_OWNER_EMAIL?:string};
 const id=request.headers.get('oai-authenticated-user-id');
 const email=request.headers.get('oai-authenticated-user-email');
 return !!((config.ATLAS_OWNER_USER_ID&&id===config.ATLAS_OWNER_USER_ID)||(config.ATLAS_OWNER_EMAIL&&email?.toLowerCase()===config.ATLAS_OWNER_EMAIL.toLowerCase()));
}
