import {readCatalog,bucket,json} from '../../../lib/catalog';
export const dynamic='force-dynamic';
export async function GET(){const d=await readCatalog();return json({products:d.products.length,storage:bucket()?'ready':'seed-only',updated_at:d.metadata.updated_at||null,metadata:d.metadata,hy:{mode:'company-local',connected:false,server_stores_key:false},last_refresh:d.metadata.last_refresh||null});}
