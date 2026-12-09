"""Validate observable interaction facts and derive structure, without claiming human review."""
FACT_KEYS=('in_scope','regular_choices','replacement_interaction','independent_gameplay')
STATUS=('yes','no','unknown')

def validate_facts(product,require=False,require_review=False):
    facts=product.get('interaction_facts')
    if facts is None and not require:return []
    if not isinstance(facts,dict):raise ValueError('Missing interaction facts')
    for key in FACT_KEYS:
        item=facts.get(key)
        if not isinstance(item,dict) or item.get('status') not in STATUS:raise ValueError('Invalid interaction fact: '+key)
        if not isinstance(item.get('basis'),str) or not item['basis'].strip():raise ValueError('Missing interaction fact basis: '+key)
    if require_review:
        review=product.get('quality_review')
        if not isinstance(review,dict) or review.get('decision') not in ('confirmed','corrected','insufficient'):raise ValueError('Missing independent quality review')
        if not isinstance(review.get('issues'),list) or any(not isinstance(x,str) for x in review['issues']):raise ValueError('Invalid quality review issues')
        if not isinstance(review.get('reason'),str) or not review['reason'].strip():raise ValueError('Missing quality review reason')
    expected=derive_primary(facts)
    issues=[]
    if product.get('primary')!=expected:issues.append('STRUCTURE_FACT_CONFLICT: classification does not follow interaction facts')
    regular=facts['regular_choices']['status'];replacement=facts['replacement_interaction']['status'];independent=facts['independent_gameplay']['status']
    for mechanism in product.get('mechanisms',[]):
        name=mechanism.get('name')
        if name=='剧情选择' and regular=='no':issues.append('CHOICE_MECHANISM_CONFLICT: dialogue progression is not proof of regular choices')
        relation=mechanism.get('structure_role')
        if require and relation not in ('regular_choice','replaces_choices','independent_loop','support','unknown'):raise ValueError('Missing mechanism structure role')
        if require and (not isinstance(mechanism.get('basis'),str) or not mechanism['basis'].strip()):raise ValueError('Missing mechanism factual basis')
        if relation=='replaces_choices' and replacement=='no':issues.append('REPLACEMENT_FACT_CONFLICT')
        if relation=='independent_loop' and independent=='no':issues.append('INDEPENDENT_LOOP_FACT_CONFLICT')
        if relation=='support' and mechanism.get('prominence')=='核心':issues.append('SUPPORT_CORE_CONFLICT')
    if require:
        core=[m for m in product.get('mechanisms',[]) if m.get('prominence')=='核心']
        if replacement=='yes' and not any(m.get('structure_role')=='replaces_choices' for m in core):issues.append('REPLACEMENT_CORE_MISSING')
        if independent=='yes' and not any(m.get('structure_role')=='independent_loop' for m in core):issues.append('INDEPENDENT_CORE_MISSING')
    # Unknown input evidence cannot be upgraded merely because two models agree.
    if expected=='待判断':issues.append('INTERACTION_FACTS_INSUFFICIENT')
    return list(dict.fromkeys(issues))

def derive_primary(facts):
    status=lambda key:facts[key]['status']
    if status('in_scope')=='no':return '范围外候选'
    if status('in_scope')=='unknown':return '待判断'
    regular=status('regular_choices');replacement=status('replacement_interaction');independent=status('independent_gameplay')
    if regular=='yes' and independent=='yes':return '复合玩法'
    if regular=='no' and replacement=='yes':return '替代玩法'
    if regular in ('yes','no') and independent=='no' and replacement=='no':return '基础玩法'
    return '待判断'

def apply_quality(product,issues,require_review=False):
    facts=product.get('interaction_facts')
    if not facts:return product
    expected=derive_primary(facts)
    review=product.get('quality_review') or {}
    unresolved=bool(issues) or bool(review.get('issues')) or review.get('decision')=='insufficient'
    if unresolved:
        # Contradictory evidence is not silently converted into a confident category.
        product['proposed_primary']=product.get('primary')
        product['primary']='待判断' if expected!='范围外候选' else expected
        product['uncertain']=True
    product['quality_checks']={'fact_derived_primary':expected,'consistency_issues':issues,'review_completed':require_review,'human_verified':False}
    return product
