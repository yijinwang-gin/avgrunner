import {rawFacetNames,semanticFacets} from './facets';
import {
  BASIC_INTERACTION, PLAY_DIRECTIONS, UNGROUPED_DIRECTION, directionCoverage, evidenceFor, hasSupportedMechanism, mechanismInDirection,
  isReleasedGame, labelsOf, matchesMechanism, mechanismsOf, positiveReviews, primaryClass,
  productInDirection,
} from './insights';
import {hasExactReviews} from './steam-reviews';
import {displayName} from './titles';

const directions = [...PLAY_DIRECTIONS.map(group => group.name), UNGROUPED_DIRECTION];
export const normalizeFacet = (value:string) => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function projectProduct(p:any) {
  const classification = p.classification || {};
  const mechanisms = mechanismsOf(p);
  const labels = labelsOf(p).filter(name => typeof name === 'string' && name.length > 0);
  const supportedMechanisms = labels.filter(name => hasSupportedMechanism(p,name));
  const name = displayName(p);
  const tags = (p.tags || []).map((tag:any) => [tag.name_en || tag.name, tag.name_zh || tag.name]).filter(([en]:string[]) => en);
  const pairs=(direction:string,names:string[])=>names.filter(name=>productInDirection(p,direction,name)).map(name=>JSON.stringify([direction,name]));
  const directionLabels=directions.flatMap(direction=>pairs(direction,labels));
  const represented=(direction:string,names:string[])=>pairs(direction,names).length>0||
    (direction==='阅读与选择'&&primaryClass(p)==='基础类')||
    (direction===UNGROUPED_DIRECTION&&productInDirection(p,direction));
  const representativeLabels=classification.uncertain?[]:directions.flatMap(direction=>{
    const names=mechanisms.filter(m=>mechanismInDirection(m,direction)&&evidenceFor(p,m).supported).map(m=>labels.find(name=>matchesMechanism(m,name))).filter((v):v is string=>Boolean(v));
    if(direction==='阅读与选择'&&primaryClass(p)==='基础类')names.push(BASIC_INTERACTION);
    return [...new Set(names)].map(name=>JSON.stringify([direction,name]));
  });
  const coverage=directionCoverage([p]);
  const filters = {
    themes: [...new Set([...semanticFacets(p,'themes'), ...rawFacetNames(p,'themes').map(normalizeFacet)])],
    settings: [...new Set([...semanticFacets(p,'settings'), ...rawFacetNames(p,'settings').map(normalizeFacet)])],
    themeOptions: semanticFacets(p,'themes'), settingOptions: semanticFacets(p,'settings'),
    tags, normalizedTags:[...new Set<string>(tags.map(([en]:string[])=>en.trim().toLowerCase()))],
    labels, supported:hasSupportedMechanism(p), supportedMechanisms,
    directions: directions.filter(direction=>productInDirection(p,direction)),
    directionLabels,
    insightDirectionsAll:directions.filter(direction=>represented(direction,labels)),
    insightDirectionsSupported:directions.filter(direction=>represented(direction,supportedMechanisms)),
    representativeLabels,
    representativeDirections:directions.filter(direction=>representativeLabels.some(pair=>JSON.parse(pair)[0]===direction)),
    issues:{ungrouped:coverage.ungrouped.length,noDirection:coverage.noDirection.length,unmappedCore:coverage.unmappedCore.length,auxiliaryOnly:coverage.auxiliaryOnly.length,uncertain:coverage.uncertain.length},
  };
  const card = {
    appid:p.appid, name:p.name, name_zh:p.name_zh, name_zh_source_url:p.name_zh_source_url,
    year:p.year, coming_soon:p.coming_soon, developers:p.developers, is_free:p.is_free,
    classification:{engine:classification.engine, primary:classification.primary, uncertain:classification.uncertain, mechanisms: mechanisms.map(m=>({name:m.name}))},
    classification_attempt:{status:p.classification_attempt?.status},
    themes:rawFacetNames(p,'themes'), settings:rawFacetNames(p,'settings'),
    review_summary:p.review_summary && {total_reviews:p.review_summary.total_reviews, total_positive:p.review_summary.total_positive, scope:p.review_summary.scope},
    positive_pct:p.positive_pct, review_status:p.review_status, review_count_unscored:p.review_count_unscored,
    supportedMechanisms,
  };
  const review = positiveReviews(p);
  const {input_context,...searchClassification} = classification;
  return {
    card, filters, name,
    search:JSON.stringify([name,p.name,p.short_description,searchClassification,rawFacetNames(p),p.tags]).toLocaleLowerCase().slice(0,48_000),
    year:Number.isInteger(p.year)&&p.year>0?p.year:null,
    released:Number(isReleasedGame(p)), primary:primaryClass(p), model:Number(classification.engine==='model'),
    failed:Number(p.classification_attempt?.status==='failed'), cover:Number(Boolean(p.images?.cover)),
    screenshots:p.images?.screenshots?.length||0,
    allPositive:review?.scope==='store_page_all_reviews'?review.count:null,
    englishPositive:review?.scope==='english_language'?review.count:null,
    exactReviews:Number(hasExactReviews(p)),
  };
}
