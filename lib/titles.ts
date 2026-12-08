import stored from './titles-zh.json';
type TitleEntry={name:string;kind:string;source_url?:string};
const titles=stored as Record<string,TitleEntry>;
export function chineseTitle(p:any):TitleEntry|undefined {
 if(typeof p.name_zh==='string'&&/[\u4e00-\u9fff]/.test(p.name_zh))return {name:p.name_zh,kind:p.name_zh_source_url?'提供的中文名':'中文名（来源待补）',source_url:p.name_zh_source_url};
 return titles[String(p.appid)];
}
export const displayName=(p:any):string=>chineseTitle(p)?.name||p.name||'名称待补';
export const originalName=(p:any):string=>displayName(p)!==p.name?p.name||'':'';
