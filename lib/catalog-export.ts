import {readCatalog} from './catalog';
import {catalogAnalysis} from './import-catalog';
import {catalogState, database, LIVE_ROWS} from './catalog-index';

export async function exportCatalog() {
  const db=database(),state=await catalogState(db);
  const headers={'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="atlas_payload.json"','Cache-Control':'private, no-store'};
  if(!db||!state)return new Response(JSON.stringify(await readCatalog()),{headers});
  const encoder=new TextEncoder();
  const analysis=catalogAnalysis(state.header.analysis);
  let started=false,after=0;
  const stream=new ReadableStream<Uint8Array>({
    async pull(controller){
      if(!started){started=true;controller.enqueue(encoder.encode('{"products":['));return;}
      const [page,revision]=await db.batch<Record<string,unknown>>([
        db.prepare(`WITH page AS (
  SELECT r.appid,r.detail,length(CAST(r.detail AS BLOB)) AS bytes FROM ${LIVE_ROWS} WHERE c.appid>? ORDER BY c.appid LIMIT 128
), bounded AS (
  SELECT appid,detail,SUM(bytes) OVER (ORDER BY appid) AS size FROM page
) SELECT appid,detail FROM bounded WHERE size<=2000000 ORDER BY appid`).bind(after),
        db.prepare('SELECT revision FROM atlas_state WHERE id=1'),
      ]);
      if(revision.results[0]?.revision!==state.revision){controller.error(new Error('目录在导出期间发生变化，请重新导出。'));return;}
      if(!page.results.length){
        const other=JSON.stringify({...state.header,analysis:analysis.snapshot()});
        controller.enqueue(encoder.encode('],'+other.slice(1)));
        controller.close();
        return;
      }
      const products=page.results.map(row=>String(row.detail));
      for(const product of products)analysis.add(JSON.parse(product));
      controller.enqueue(encoder.encode((after?',':'')+products.join(',')));
      after=Number(page.results.at(-1)?.appid);
    },
  });
  return new Response(stream,{headers});
}
