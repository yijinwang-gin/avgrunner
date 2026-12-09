import {json} from '../../../../lib/catalog';
import {database} from '../../../../lib/catalog-index';
import {bulkAction,CatalogWriteError,limitedJson} from '../../../../lib/catalog-write';
import {canWrite} from '../../../../lib/write-access';

export const dynamic='force-dynamic';

export async function POST(request:Request) {
  if(!canWrite(request))return json({error:'仅站点所有者可修改资料，请先登录后再试。'},403);
  const db=database();
  if(!db)return json({error:'分批导入存储尚未连接。'},503);
  try{return json(await bulkAction(db,await limitedJson(request)));}
  catch(error){
    if(error instanceof CatalogWriteError)return json({error:error.message},error.status);
    if(error instanceof SyntaxError)return json({error:'JSON 格式错误。'},400);
    if(error instanceof Error&&error.message.includes('产品'))return json({error:error.message},400);
    console.error('Catalog bulk import failed',error);
    return json({error:'无法处理当前导入批次。'},500);
  }
}
