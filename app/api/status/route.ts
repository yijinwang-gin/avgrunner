import {readCatalog,bucket,json} from '../../../lib/catalog';
import {catalogState} from '../../../lib/catalog-index';
export const dynamic='force-dynamic';
export async function GET(){const state=await catalogState();const d=state?null:await readCatalog();const metadata=state?.header.metadata||d!.metadata;return json({products:state?metadata.products:d!.products.length,revision:state?.revision||null,storage:state||bucket()?'ready':'seed-only',updated_at:metadata.updated_at||null,metadata,hy:{mode:'company-local',connected:false,server_stores_key:false},last_refresh:metadata.last_refresh||null});}
